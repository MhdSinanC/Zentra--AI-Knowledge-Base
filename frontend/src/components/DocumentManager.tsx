import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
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
  const [dragging, setDragging] = useState(false);
  const [reindexingId, setReindexingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canManageDocs = userRole === 'owner' || userRole === 'admin';
  const hasProcessingDocs = documents.some((d) => d.status === 'processing');

  const loadDocuments = useCallback(
    async (silent = false) => {
      if (!silent) {
        setLoading(true);
      }
      try {
        const data = await fetchWorkspaceDocuments(workspaceId);
        setDocuments(data.documents);
      } catch (err) {
        if (!silent) {
          setError(
            err instanceof Error ? err.message : 'Failed to load documents',
          );
        }
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [workspaceId],
  );

  useEffect(() => {
    setError(null);
    void loadDocuments();
  }, [loadDocuments]);

  // Poll gently while any document is indexing in the background
  useEffect(() => {
    if (!hasProcessingDocs) {
      return;
    }

    const interval = setInterval(() => {
      void loadDocuments(true);
    }, 2500);

    return () => clearInterval(interval);
  }, [hasProcessingDocs, loadDocuments]);

  async function processUpload(file: File) {
    setUploading(true);
    setError(null);
    try {
      const { document } = await uploadWorkspacePdf(workspaceId, file);
      setDocuments((prev) => [document, ...prev]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF upload failed');
      void loadDocuments(true);
    } finally {
      setUploading(false);
    }
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      void processUpload(file);
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    if (uploading) return;
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void processUpload(file);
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
      void loadDocuments(true);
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

  const totalReadyChunks = documents
    .filter((d) => d.status === 'ready')
    .reduce((sum, d) => sum + d.chunkCount, 0);

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-white">
            Knowledge Base Documents
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            {documents.length} document(s) • {totalReadyChunks} searchable vector
            chunk(s) in &ldquo;{workspaceName}&rdquo;
          </p>
        </div>

        {canManageDocs && (
          <>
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
              {uploading ? 'Uploading...' : 'Upload PDF'}
            </button>
          </>
        )}
      </div>

      {/* Drag & Drop Zone (owners and admins only) */}
      {canManageDocs ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          onClick={() => !uploading && fileInputRef.current?.click()}
          className={`cursor-pointer rounded-xl border border-dashed px-4 py-5 text-center transition ${
            dragging
              ? 'border-indigo-400 bg-indigo-500/10'
              : 'border-slate-700/80 bg-slate-950/50 hover:border-slate-600'
          }`}
        >
          <p className="text-xs font-medium text-slate-300">
            {uploading
              ? 'Extracting PDF text and starting background indexing...'
              : 'Drag & drop a PDF here, or click to browse (max 10 MB)'}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Large PDFs index in the background with live progress and automatic
            resume support.
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-800 bg-slate-950/50 px-4 py-3 text-xs text-slate-400">
          Read-only access &mdash; only workspace owners and admins can upload
          or manage documents. You can chat with all indexed documents in the AI
          Chat tab.
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300">
          {error}
        </div>
      )}

      <div className="divide-y divide-slate-800">
        {loading ? (
          <p className="py-4 text-sm text-slate-400">Loading documents...</p>
        ) : documents.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500">
            No PDF documents uploaded in this workspace yet.
          </p>
        ) : (
          documents.map((doc) => {
            const isProcessing = doc.status === 'processing';
            const total = doc.totalChunks > 0 ? doc.totalChunks : doc.chunkCount;
            const indexed = isProcessing
              ? doc.indexedChunks
              : doc.status === 'ready'
                ? doc.chunkCount
                : doc.indexedChunks;
            const percent =
              total > 0 ? Math.min(100, Math.round((indexed / total) * 100)) : 0;
            const remaining = Math.max(0, total - doc.chunkCount);

            const hasModelMismatch = Boolean(
              activeEmbeddingModel &&
                doc.embeddingModel &&
                doc.embeddingModel !== activeEmbeddingModel,
            );
            const needsIndexing =
              !isProcessing &&
              (doc.status === 'failed' ||
                (doc.status === 'ready' && doc.chunkCount === 0) ||
                hasModelMismatch);

            return (
              <div key={doc.id} className="py-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-white">
                      {doc.filename}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-400">
                      {formatFileSize(doc.fileSizeBytes)}
                      {doc.pageCount !== null ? ` • ${doc.pageCount} page(s)` : ''}
                      {isProcessing
                        ? ` • ${indexed} / ${total} chunks (${percent}%)`
                        : ` • ${doc.chunkCount} chunk(s) indexed`}
                      {doc.embeddingModel ? ` • ${doc.embeddingModel}` : ''}
                    </p>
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
                      {isProcessing
                        ? `indexing ${percent}%`
                        : hasModelMismatch
                          ? 'needs re-index'
                          : doc.status === 'ready' && doc.chunkCount === 0
                            ? 'unindexed'
                            : doc.status}
                    </span>

                    {canManageDocs && needsIndexing && (
                      <button
                        type="button"
                        onClick={() => void handleReindex(doc.id)}
                        disabled={reindexingId === doc.id}
                        className="text-xs font-medium text-amber-300 hover:text-amber-200 disabled:opacity-50"
                      >
                        {reindexingId === doc.id
                          ? 'Starting...'
                          : doc.status === 'failed' && doc.chunkCount > 0 && remaining > 0
                            ? `Resume (${remaining} left)`
                            : doc.status === 'failed'
                              ? 'Retry Index'
                              : hasModelMismatch
                                ? 'Re-index'
                                : 'Index Now'}
                      </button>
                    )}

                    {canManageDocs && (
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

                {isProcessing && (
                  <div className="space-y-1">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full rounded-full bg-indigo-500 transition-all duration-500"
                        style={{ width: `${Math.max(4, percent)}%` }}
                      />
                    </div>
                    {total > 100 && (
                      <p className="text-[11px] text-slate-500">
                        Large PDF detected ({total} chunks). On free-tier APIs,
                        batches may pause briefly between 100-chunk windows.
                      </p>
                    )}
                  </div>
                )}

                {doc.errorMessage && (
                  <p className="text-xs text-rose-400">{doc.errorMessage}</p>
                )}
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
