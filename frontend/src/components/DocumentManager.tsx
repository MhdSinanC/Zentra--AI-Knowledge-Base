import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  deleteWorkspaceDocument,
  fetchWorkspaceDocuments,
  reindexWorkspaceDocument,
  uploadWorkspacePdf,
} from '../api/documents';
import type { WorkspaceRole } from '../types/auth';
import type { DocumentSummary } from '../types/document';

interface DocumentManagerProps {
  workspaceId: string;
  workspaceName: string;
  userRole: WorkspaceRole;
  activeEmbeddingModel?: string;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function DocumentManager({
  workspaceId,
  workspaceName,
  userRole,
  activeEmbeddingModel,
}: DocumentManagerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [reindexingId, setReindexingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canDelete = userRole === 'owner' || userRole === 'admin';

  const loadDocuments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchWorkspaceDocuments(workspaceId);
      setDocuments(data.documents);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load documents');
    } finally {
      setLoading(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    void loadDocuments();
  }, [loadDocuments]);

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploading(true);
    setError(null);
    try {
      const { document } = await uploadWorkspacePdf(workspaceId, file);
      setDocuments((prev) => [document, ...prev]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF upload failed');
      // Refresh list so any failed document status saved on the server is visible
      void loadDocuments();
    } finally {
      setUploading(false);
    }
  }

  async function handleReindex(docId: string) {
    setReindexingId(docId);
    setError(null);
    try {
      const { document } = await reindexWorkspaceDocument(workspaceId, docId);
      setDocuments((prev) =>
        prev.map((d) => (d.id === document.id ? document : d)),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Re-indexing failed');
      void loadDocuments();
    } finally {
      setReindexingId(null);
    }
  }

  async function handleDelete(docId: string) {
    setError(null);
    try {
      await deleteWorkspaceDocument(workspaceId, docId);
      setDocuments((prev) => prev.filter((d) => d.id !== docId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete document');
    }
  }

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-white">
            Knowledge Base Documents
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Upload PDFs to &ldquo;{workspaceName}&rdquo; (max 10 MB). Text extraction,
            chunking, and vector indexing run automatically.
          </p>
        </div>

        <div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,application/pdf"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {uploading ? 'Indexing PDF...' : 'Upload PDF'}
          </button>
        </div>
      </div>

      {error && (
        <div className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300">
          {error}
        </div>
      )}

      <div className="mt-4 divide-y divide-slate-800">
        {loading ? (
          <p className="py-4 text-sm text-slate-400">Loading documents...</p>
        ) : documents.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500">
            No PDF documents uploaded in this workspace yet.
          </p>
        ) : (
          documents.map((doc) => {
            const hasModelMismatch = Boolean(
              activeEmbeddingModel &&
                doc.embeddingModel &&
                doc.embeddingModel !== activeEmbeddingModel,
            );
            const needsIndexing =
              doc.status === 'failed' ||
              (doc.status === 'ready' && doc.chunkCount === 0) ||
              hasModelMismatch;

            return (
              <div
                key={doc.id}
                className="flex flex-wrap items-center justify-between gap-4 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-white">
                    {doc.filename}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-400">
                    {formatFileSize(doc.fileSizeBytes)}
                    {doc.pageCount !== null ? ` • ${doc.pageCount} page(s)` : ''}
                    {` • ${doc.chunkCount} chunk(s) indexed`}
                    {doc.embeddingModel ? ` • ${doc.embeddingModel}` : ''}
                  </p>
                  {doc.errorMessage && (
                    <p className="mt-1 text-xs text-rose-400">{doc.errorMessage}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                      doc.status === 'ready' &&
                      doc.chunkCount > 0 &&
                      !hasModelMismatch
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : doc.status === 'failed'
                          ? 'bg-rose-500/15 text-rose-300'
                          : 'bg-amber-500/15 text-amber-300'
                    }`}
                  >
                    {hasModelMismatch
                      ? 'needs re-index'
                      : doc.status === 'ready' && doc.chunkCount === 0
                        ? 'unindexed'
                        : doc.status}
                  </span>

                  {needsIndexing && (
                    <button
                      type="button"
                      onClick={() => void handleReindex(doc.id)}
                      disabled={reindexingId === doc.id}
                      className="text-xs font-medium text-amber-300 hover:text-amber-200 disabled:opacity-50"
                    >
                      {reindexingId === doc.id
                        ? 'Indexing...'
                        : doc.status === 'failed'
                          ? 'Retry Index'
                          : hasModelMismatch
                            ? 'Re-index'
                            : 'Index Now'}
                    </button>
                  )}

                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => void handleDelete(doc.id)}
                      className="text-xs font-medium text-rose-400 hover:text-rose-300"
                    >
                      Delete
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
