import type { DocumentSummary, SemanticSearchResult } from '../types/document';
import { apiFetch } from './client';

export function fetchWorkspaceDocuments(
  workspaceId: string,
): Promise<{ documents: DocumentSummary[] }> {
  return apiFetch(`/api/workspaces/${workspaceId}/documents`);
}

export function uploadWorkspacePdf(
  workspaceId: string,
  file: File,
): Promise<{ document: DocumentSummary }> {
  const formData = new FormData();
  formData.append('file', file);

  return apiFetch(`/api/workspaces/${workspaceId}/documents`, {
    method: 'POST',
    body: formData,
  });
}

export function reindexWorkspaceDocument(
  workspaceId: string,
  documentId: string,
): Promise<{ document: DocumentSummary }> {
  return apiFetch(
    `/api/workspaces/${workspaceId}/documents/${documentId}/reindex`,
    { method: 'POST' },
  );
}

export function deleteWorkspaceDocument(
  workspaceId: string,
  documentId: string,
): Promise<void> {
  return apiFetch(`/api/workspaces/${workspaceId}/documents/${documentId}`, {
    method: 'DELETE',
  });
}

export function searchWorkspaceRequest(
  workspaceId: string,
  input: { query: string; topK?: number },
): Promise<SemanticSearchResult> {
  return apiFetch(`/api/workspaces/${workspaceId}/search`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}
