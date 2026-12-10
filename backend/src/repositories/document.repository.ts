import { PoolClient } from 'pg';
import { pool } from '../db/pool';
import { DocumentDetail, DocumentStatus, DocumentSummary } from '../types/document';
import { ExtractedPage } from '../utils/pdf';

interface DocumentRow {
  id: string;
  workspace_id: string;
  uploaded_by: string | null;
  filename: string;
  file_size_bytes: number;
  page_count: number | null;
  chunk_count: string | number;
  total_chunks: number;
  indexed_chunks: number;
  embedding_model: string | null;
  status: DocumentStatus;
  error_message: string | null;
  created_at: Date;
  updated_at: Date;
}

interface DocumentDetailRow extends DocumentRow {
  extracted_pages: ExtractedPage[];
}

function mapSummary(row: DocumentRow): DocumentSummary {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    uploadedBy: row.uploaded_by,
    filename: row.filename,
    fileSizeBytes: row.file_size_bytes,
    pageCount: row.page_count,
    chunkCount: Number(row.chunk_count ?? 0),
    totalChunks: Number(row.total_chunks ?? 0),
    indexedChunks: Number(row.indexed_chunks ?? 0),
    embeddingModel: row.embedding_model ?? null,
    status: row.status,
    errorMessage: row.error_message,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

/**
 * Lists all documents inside a workspace with their indexed chunk counts and progress.
 */
export async function listDocumentsByWorkspace(
  workspaceId: string,
): Promise<DocumentSummary[]> {
  const result = await pool.query<DocumentRow>(
    `SELECT d.id, d.workspace_id, d.uploaded_by, d.filename, d.file_size_bytes,
            d.page_count, d.total_chunks, d.indexed_chunks,
            d.status, d.error_message, d.created_at, d.updated_at,
            COUNT(dc.id)::int AS chunk_count,
            MAX(dc.embedding_model) AS embedding_model
     FROM documents d
     LEFT JOIN document_chunks dc ON dc.document_id = d.id
     WHERE d.workspace_id = $1
     GROUP BY d.id
     ORDER BY d.created_at DESC`,
    [workspaceId],
  );

  return result.rows.map(mapSummary);
}

/**
 * Checks whether a file with the same SHA-256 hash already exists in a workspace.
 */
export async function findDocumentByHash(
  workspaceId: string,
  fileHash: string,
): Promise<{ id: string; filename: string } | null> {
  const result = await pool.query<{ id: string; filename: string }>(
    `SELECT id, filename
     FROM documents
     WHERE workspace_id = $1 AND file_hash = $2`,
    [workspaceId, fileHash],
  );
  return result.rows[0] ?? null;
}

/**
 * Fetches a single document including its extracted per-page text, scoped to a workspace.
 */
export async function findDocumentById(
  workspaceId: string,
  documentId: string,
): Promise<DocumentDetail | null> {
  const result = await pool.query<DocumentDetailRow>(
    `SELECT d.id, d.workspace_id, d.uploaded_by, d.filename, d.file_size_bytes,
            d.page_count, d.total_chunks, d.indexed_chunks,
            d.status, d.error_message, d.extracted_pages,
            d.created_at, d.updated_at,
            COUNT(dc.id)::int AS chunk_count,
            MAX(dc.embedding_model) AS embedding_model
     FROM documents d
     LEFT JOIN document_chunks dc ON dc.document_id = d.id
     WHERE d.id = $1 AND d.workspace_id = $2
     GROUP BY d.id`,
    [documentId, workspaceId],
  );

  const row = result.rows[0];
  if (!row) {
    return null;
  }

  return {
    ...mapSummary(row),
    extractedPages: Array.isArray(row.extracted_pages) ? row.extracted_pages : [],
  };
}

/**
 * Checks whether a document still exists (used by background jobs if user deletes mid-index).
 */
export async function documentExists(documentId: string): Promise<boolean> {
  const result = await pool.query<{ id: string }>(
    'SELECT id FROM documents WHERE id = $1',
    [documentId],
  );
  return result.rows.length > 0;
}

/**
 * Inserts a newly uploaded document record into PostgreSQL.
 */
export async function insertDocument(params: {
  workspaceId: string;
  uploadedBy: string;
  filename: string;
  fileHash: string;
  fileSizeBytes: number;
  pageCount: number;
  totalChunks: number;
  status: DocumentStatus;
  extractedPages: ExtractedPage[];
}): Promise<DocumentSummary> {
  const result = await pool.query<DocumentRow>(
    `INSERT INTO documents (
       workspace_id, uploaded_by, filename, file_hash,
       file_size_bytes, page_count, total_chunks, indexed_chunks,
       status, extracted_pages
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, 0, $8, $9::jsonb)
     RETURNING id, workspace_id, uploaded_by, filename, file_size_bytes,
               page_count, total_chunks, indexed_chunks,
               0::int AS chunk_count, NULL::text AS embedding_model,
               status, error_message, created_at, updated_at`,
    [
      params.workspaceId,
      params.uploadedBy,
      params.filename,
      params.fileHash,
      params.fileSizeBytes,
      params.pageCount,
      params.totalChunks,
      params.status,
      JSON.stringify(params.extractedPages),
    ],
  );

  return mapSummary(result.rows[0]);
}

/**
 * Updates chunk indexing progress for a processing document.
 */
export async function updateDocumentProgress(params: {
  workspaceId: string;
  documentId: string;
  totalChunks: number;
  indexedChunks: number;
}): Promise<void> {
  await pool.query(
    `UPDATE documents
     SET total_chunks = $3,
         indexed_chunks = $4,
         updated_at = NOW()
     WHERE id = $1 AND workspace_id = $2`,
    [params.documentId, params.workspaceId, params.totalChunks, params.indexedChunks],
  );
}

/**
 * Updates a document's processing status and optional error message.
 */
export async function updateDocumentStatus(
  params: {
    workspaceId: string;
    documentId: string;
    status: DocumentStatus;
    errorMessage?: string | null;
    totalChunks?: number;
    indexedChunks?: number;
  },
  client?: PoolClient,
): Promise<DocumentSummary | null> {
  const db = client ?? pool;
  const result = await db.query<DocumentRow>(
    `UPDATE documents d
     SET status = $3,
         error_message = $4,
         total_chunks = COALESCE($5, d.total_chunks),
         indexed_chunks = COALESCE($6, d.indexed_chunks),
         updated_at = NOW()
     WHERE d.id = $1 AND d.workspace_id = $2
     RETURNING d.id, d.workspace_id, d.uploaded_by, d.filename, d.file_size_bytes,
               d.page_count, d.total_chunks, d.indexed_chunks,
               (SELECT COUNT(*)::int FROM document_chunks dc WHERE dc.document_id = d.id) AS chunk_count,
               (SELECT MAX(dc.embedding_model) FROM document_chunks dc WHERE dc.document_id = d.id) AS embedding_model,
               d.status, d.error_message, d.created_at, d.updated_at`,
    [
      params.documentId,
      params.workspaceId,
      params.status,
      params.errorMessage ?? null,
      params.totalChunks ?? null,
      params.indexedChunks ?? null,
    ],
  );

  const row = result.rows[0];
  return row ? mapSummary(row) : null;
}

/**
 * Deletes a document strictly within its workspace. Returns true if a row was deleted.
 */
export async function deleteDocument(
  workspaceId: string,
  documentId: string,
): Promise<boolean> {
  const result = await pool.query<{ id: string }>(
    `DELETE FROM documents
     WHERE id = $1 AND workspace_id = $2
     RETURNING id`,
    [documentId, workspaceId],
  );
  return result.rows.length > 0;
}
