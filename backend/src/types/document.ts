import { ExtractedPage } from '../utils/pdf';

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

export interface DocumentDetail extends DocumentSummary {
  extractedPages: ExtractedPage[];
}
