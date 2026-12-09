import path from 'path';
import { pool } from '../db/pool';
import { AppError } from '../middleware/errorHandler';
import { getEmbeddingProvider } from '../providers/provider.factory';
import * as chunkRepo from '../repositories/chunk.repository';
import * as documentRepo from '../repositories/document.repository';
import { DocumentDetail, DocumentSummary } from '../types/document';
import { chunkPages } from '../utils/chunker';
import { computeFileHash, ExtractedPage, extractPdfPages } from '../utils/pdf';

/**
 * Lists documents belonging to a workspace.
 */
export async function listWorkspaceDocuments(
  workspaceId: string,
): Promise<DocumentSummary[]> {
  return documentRepo.listDocumentsByWorkspace(workspaceId);
}

/**
 * Returns full details and extracted pages for a workspace document.
 */
export async function getWorkspaceDocument(
  workspaceId: string,
  documentId: string,
): Promise<DocumentDetail> {
  const doc = await documentRepo.findDocumentById(workspaceId, documentId);
  if (!doc) {
    throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found');
  }
  return doc;
}

/**
 * Chunks extracted pages, generates embeddings, and stores vectors atomically.
 */
async function indexDocumentPages(params: {
  workspaceId: string;
  documentId: string;
  pages: ExtractedPage[];
}): Promise<DocumentSummary> {
  try {
    const chunks = chunkPages(params.pages);
    if (chunks.length === 0) {
      throw new AppError(
        422,
        'EMPTY_PDF_TEXT',
        'Document contains no indexable text chunks',
      );
    }

    const provider = getEmbeddingProvider();
    const embedResult = await provider.embedTexts(
      chunks.map((chunk) => chunk.content),
    );

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      await chunkRepo.replaceDocumentChunks(
        {
          workspaceId: params.workspaceId,
          documentId: params.documentId,
          embeddingModel: embedResult.model,
          chunks,
          embeddings: embedResult.embeddings,
        },
        client,
      );

      const updated = await documentRepo.updateDocumentStatus(
        {
          workspaceId: params.workspaceId,
          documentId: params.documentId,
          status: 'ready',
          errorMessage: null,
        },
        client,
      );

      await client.query('COMMIT');
      return updated!;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Document indexing failed';
    await documentRepo
      .updateDocumentStatus({
        workspaceId: params.workspaceId,
        documentId: params.documentId,
        status: 'failed',
        errorMessage: message,
      })
      .catch(() => undefined);
    throw err;
  }
}

/**
 * Validates, deduplicates, extracts text, chunks, embeds, and indexes a PDF.
 */
export async function uploadWorkspaceDocument(params: {
  workspaceId: string;
  userId: string;
  file?: Express.Multer.File;
}): Promise<DocumentSummary> {
  if (!params.file) {
    throw new AppError(400, 'FILE_REQUIRED', 'Please select a PDF file to upload');
  }

  const safeFilename = path.basename(params.file.originalname).trim() || 'document.pdf';
  const fileHash = computeFileHash(params.file.buffer);

  const existing = await documentRepo.findDocumentByHash(
    params.workspaceId,
    fileHash,
  );
  if (existing) {
    throw new AppError(
      409,
      'DUPLICATE_DOCUMENT',
      `"${existing.filename}" has already been uploaded to this workspace`,
    );
  }

  const extracted = await extractPdfPages(params.file.buffer);

  let created: DocumentSummary;
  try {
    created = await documentRepo.insertDocument({
      workspaceId: params.workspaceId,
      uploadedBy: params.userId,
      filename: safeFilename,
      fileHash,
      fileSizeBytes: params.file.size,
      pageCount: extracted.pageCount,
      status: 'processing',
      extractedPages: extracted.pages,
    });
  } catch (err) {
    if (
      typeof err === 'object' &&
      err !== null &&
      'code' in err &&
      (err as { code?: string }).code === '23505'
    ) {
      throw new AppError(
        409,
        'DUPLICATE_DOCUMENT',
        'This PDF has already been uploaded to this workspace',
      );
    }
    throw err;
  }

  return indexDocumentPages({
    workspaceId: params.workspaceId,
    documentId: created.id,
    pages: extracted.pages,
  });
}

/**
 * Re-runs chunking and embedding for an existing document (e.g., after a failed run).
 */
export async function reindexWorkspaceDocument(
  workspaceId: string,
  documentId: string,
): Promise<DocumentSummary> {
  const doc = await getWorkspaceDocument(workspaceId, documentId);

  await documentRepo.updateDocumentStatus({
    workspaceId,
    documentId: doc.id,
    status: 'processing',
    errorMessage: null,
  });

  return indexDocumentPages({
    workspaceId,
    documentId: doc.id,
    pages: doc.extractedPages,
  });
}

/**
 * Deletes a document from a workspace (cascading to all document_chunks).
 */
export async function deleteWorkspaceDocument(
  workspaceId: string,
  documentId: string,
): Promise<void> {
  const deleted = await documentRepo.deleteDocument(workspaceId, documentId);
  if (!deleted) {
    throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found');
  }
}
