import { PoolClient } from 'pg';
import { pool } from '../db/pool';
import { TextChunk } from '../utils/chunker';

export interface SearchMatch {
  chunkId: string;
  documentId: string;
  filename: string;
  chunkIndex: number;
  pageNumber: number | null;
  content: string;
  similarity: number;
}

interface SearchRow {
  chunk_id: string;
  document_id: string;
  filename: string;
  chunk_index: number;
  page_number: number | null;
  content: string;
  similarity: number;
}

/**
 * Formats a numeric vector into PostgreSQL pgvector literal syntax: [0.1,0.2,...]
 */
export function toPgVectorLiteral(vector: number[]): string {
  for (let i = 0; i < vector.length; i += 1) {
    if (!Number.isFinite(vector[i])) {
      throw new Error(`Invalid non-finite vector value at index ${i}`);
    }
  }
  return `[${vector.join(',')}]`;
}

const INSERT_BATCH_SIZE = 100;

/**
 * Replaces all chunks and embeddings for a document inside an active transaction.
 */
export async function replaceDocumentChunks(
  params: {
    workspaceId: string;
    documentId: string;
    embeddingModel: string;
    chunks: TextChunk[];
    embeddings: number[][];
  },
  client: PoolClient,
): Promise<void> {
  if (params.chunks.length !== params.embeddings.length) {
    throw new Error('Chunks count does not match embeddings count');
  }

  await client.query('DELETE FROM document_chunks WHERE document_id = $1', [
    params.documentId,
  ]);

  for (let offset = 0; offset < params.chunks.length; offset += INSERT_BATCH_SIZE) {
    const batchChunks = params.chunks.slice(offset, offset + INSERT_BATCH_SIZE);
    const values: unknown[] = [];
    const placeholders: string[] = [];

    for (let i = 0; i < batchChunks.length; i += 1) {
      const chunk = batchChunks[i];
      const vector = params.embeddings[offset + i];
      const base = i * 8;

      placeholders.push(
        `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}::vector)`,
      );

      values.push(
        params.workspaceId,
        params.documentId,
        chunk.chunkIndex,
        chunk.pageNumber,
        chunk.content,
        chunk.tokenCount,
        params.embeddingModel,
        toPgVectorLiteral(vector),
      );
    }

    await client.query(
      `INSERT INTO document_chunks (
         workspace_id, document_id, chunk_index, page_number,
         content, token_count, embedding_model, embedding
       )
       VALUES ${placeholders.join(', ')}`,
      values,
    );
  }
}

/**
 * Finds the top-K most semantically similar chunks strictly inside one workspace
 * using pgvector cosine distance (<=>).
 */
export async function searchSimilarChunks(params: {
  workspaceId: string;
  queryEmbedding: number[];
  embeddingModel: string;
  limit: number;
  minScore?: number;
}): Promise<SearchMatch[]> {
  const vectorLiteral = toPgVectorLiteral(params.queryEmbedding);
  const minScore = params.minScore ?? 0;

  const result = await pool.query<SearchRow>(
    `SELECT
       dc.id AS chunk_id,
       dc.document_id,
       d.filename,
       dc.chunk_index,
       dc.page_number,
       dc.content,
       (1 - (dc.embedding <=> $1::vector))::float8 AS similarity
     FROM document_chunks dc
     INNER JOIN documents d ON d.id = dc.document_id
     WHERE dc.workspace_id = $2
       AND d.status = 'ready'
       AND dc.embedding IS NOT NULL
       AND dc.embedding_model = $5
       AND (1 - (dc.embedding <=> $1::vector)) >= $4
     ORDER BY dc.embedding <=> $1::vector ASC
     LIMIT $3`,
    [
      vectorLiteral,
      params.workspaceId,
      params.limit,
      minScore,
      params.embeddingModel,
    ],
  );

  return result.rows.map((row) => ({
    chunkId: row.chunk_id,
    documentId: row.document_id,
    filename: row.filename,
    chunkIndex: row.chunk_index,
    pageNumber: row.page_number,
    content: row.content,
    similarity: Number(row.similarity),
  }));
}
