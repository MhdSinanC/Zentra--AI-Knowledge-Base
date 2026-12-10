import path from 'path';
import { AppError } from '../middleware/errorHandler';
import { getEmbeddingProvider } from '../providers/provider.factory';
import * as chunkRepo from '../repositories/chunk.repository';
import * as documentRepo from '../repositories/document.repository';
import { DocumentDetail, DocumentSummary } from '../types/document';
import { chunkPages } from '../utils/chunker';
import { computeFileHash, ExtractedPage, extractPdfPages } from '../utils/pdf';

const activeIndexingDocs = new Set<string>();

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
 * Incrementally embeds and persists document chunks, resuming from any already-saved chunks.
 */
export async function indexDocumentPages(params: {
  workspaceId: string;
  documentId: string;
  pages: ExtractedPage[];
}): Promise<DocumentSummary> {
  if (activeIndexingDocs.has(params.documentId)) {
    const existing = await getWorkspaceDocument(params.workspaceId, params.documentId);
    return existing;
  }

  activeIndexingDocs.add(params.documentId);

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

    await chunkRepo.deleteChunksNotMatchingModel(
      params.documentId,
      provider.modelName,
    );

    const alreadyIndexed = await chunkRepo.getIndexedChunkIndexes(
      params.documentId,
      provider.modelName,
    );

    const pendingChunks = chunks.filter(
      (chunk) => !alreadyIndexed.has(chunk.chunkIndex),
    );
    const totalChunks = chunks.length;
    let indexedCount = totalChunks - pendingChunks.length;

    await documentRepo.updateDocumentProgress({
      workspaceId: params.workspaceId,
      documentId: params.documentId,
      totalChunks,
      indexedChunks: indexedCount,
    });

    if (pendingChunks.length > 0) {
      await provider.embedTexts(
        pendingChunks.map((chunk) => chunk.content),
        {
          onBatchComplete: async (batchVectors, startIndex) => {
            const stillExists = await documentRepo.documentExists(
              params.documentId,
            );
            if (!stillExists) {
              throw new AppError(
                404,
                'DOCUMENT_DELETED',
                'Document was deleted during indexing',
              );
            }

            const batchChunks = pendingChunks.slice(
              startIndex,
              startIndex + batchVectors.length,
            );

            await chunkRepo.upsertChunkBatch({
              workspaceId: params.workspaceId,
              documentId: params.documentId,
              embeddingModel: provider.modelName,
              chunks: batchChunks,
              embeddings: batchVectors,
            });

            indexedCount += batchChunks.length;
            await documentRepo.updateDocumentProgress({
              workspaceId: params.workspaceId,
              documentId: params.documentId,
              totalChunks,
              indexedChunks: indexedCount,
            });
          },
        },
      );
    }

    const updated = await documentRepo.updateDocumentStatus({
      workspaceId: params.workspaceId,
      documentId: params.documentId,
      status: 'ready',
      errorMessage: null,
      totalChunks,
      indexedChunks: totalChunks,
    });

    if (!updated) {
      throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found');
    }

    return updated;
  } catch (err) {
    if (err instanceof AppError && err.code === 'DOCUMENT_DELETED') {
      throw err;
    }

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
  } finally {
    activeIndexingDocs.delete(params.documentId);
  }
}

async function prepareUploadRecord(params: {
  workspaceId: string;
  userId: string;
  file?: Express.Multer.File;
}): Promise<{ created: DocumentSummary; pages: ExtractedPage[] }> {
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
  const chunks = chunkPages(extracted.pages);
  if (chunks.length === 0) {
    throw new AppError(
      422,
      'EMPTY_PDF_TEXT',
      'Document contains no indexable text chunks',
    );
  }

  let created: DocumentSummary;
  try {
    created = await documentRepo.insertDocument({
      workspaceId: params.workspaceId,
      uploadedBy: params.userId,
      filename: safeFilename,
      fileHash,
      fileSizeBytes: params.file.size,
      pageCount: extracted.pageCount,
      totalChunks: chunks.length,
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

  return { created, pages: extracted.pages };
}

function scheduleBackgroundIndexing(params: {
  workspaceId: string;
  documentId: string;
  pages: ExtractedPage[];
}): void {
  setImmediate(() => {
    indexDocumentPages(params).catch((err) => {
      console.error(
        `[documents] Background indexing failed for ${params.documentId}:`,
        err instanceof Error ? err.message : err,
      );
    });
  });
}

/**
 * Starts PDF upload & asynchronous background indexing (returns immediately for HTTP 202).
 */
export async function enqueueUploadWorkspaceDocument(params: {
  workspaceId: string;
  userId: string;
  file?: Express.Multer.File;
}): Promise<DocumentSummary> {
  const { created, pages } = await prepareUploadRecord(params);
  scheduleBackgroundIndexing({
    workspaceId: params.workspaceId,
    documentId: created.id,
    pages,
  });
  return created;
}

/**
 * Synchronous upload + indexing helper (used by evaluation and automated scripts).
 */
export async function uploadWorkspaceDocument(params: {
  workspaceId: string;
  userId: string;
  file?: Express.Multer.File;
}): Promise<DocumentSummary> {
  const { created, pages } = await prepareUploadRecord(params);
  return indexDocumentPages({
    workspaceId: params.workspaceId,
    documentId: created.id,
    pages,
  });
}

/**
 * Resumes or re-runs background indexing for an existing document (returns immediately for HTTP 202).
 */
export async function enqueueReindexWorkspaceDocument(
  workspaceId: string,
  documentId: string,
): Promise<DocumentSummary> {
  const doc = await getWorkspaceDocument(workspaceId, documentId);
  const chunks = chunkPages(doc.extractedPages);

  const updated = await documentRepo.updateDocumentStatus({
    workspaceId,
    documentId: doc.id,
    status: 'processing',
    errorMessage: null,
    totalChunks: chunks.length,
  });

  scheduleBackgroundIndexing({
    workspaceId,
    documentId: doc.id,
    pages: doc.extractedPages,
  });

  return updated ?? doc;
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
