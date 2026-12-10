export type DocumentStatus = 'pending' | 'processing' | 'ready' | 'failed';

export interface DocumentSummary {
  id: string;
  workspaceId: string;
  uploadedBy: string | null;
  filename: string;
  fileSizeBytes: number;
  pageCount: number | null;
  chunkCount: number;
  totalChunks: number;
  indexedChunks: number;
  embeddingModel: string | null;
  status: DocumentStatus;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SearchMatch {
  chunkId: string;
  documentId: string;
  filename: string;
  chunkIndex: number;
  pageNumber: number | null;
  content: string;
  similarity: number;
}

export interface SemanticSearchResult {
  query: string;
  embeddingModel: string;
  durationMs: number;
  matches: SearchMatch[];
}
