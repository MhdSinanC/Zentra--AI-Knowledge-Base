import { useEffect, useState, type FormEvent } from 'react';
import { searchWorkspaceRequest } from '../api/documents';
import type { SemanticSearchResult } from '../types/document';

interface SemanticSearchPanelProps {
  workspaceId: string;
  workspaceName: string;
}

export function SemanticSearchPanel({
  workspaceId,
  workspaceName,
}: SemanticSearchPanelProps) {
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [result, setResult] = useState<SemanticSearchResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setResult(null);
    setError(null);
  }, [workspaceId]);

  async function handleSearch(e: FormEvent) {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;

    setSearching(true);
    setError(null);
    try {
      const data = await searchWorkspaceRequest(workspaceId, {
        query: trimmed,
        topK: 5,
      });
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Semantic search failed');
    } finally {
      setSearching(false);
    }
  }

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
      <div>
        <h2 className="text-base font-semibold text-white">
          Semantic Search (pgvector)
        </h2>
        <p className="mt-1 text-xs text-slate-400">
          Search indexed documents inside &ldquo;{workspaceName}&rdquo; by meaning
          using cosine similarity.
        </p>
      </div>

      <form onSubmit={handleSearch} className="mt-4 flex flex-wrap gap-2">
        <input
          type="text"
          required
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Ask a question or search a topic (e.g., paid time off policy)"
          className="flex-1 min-w-60 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={searching || !query.trim()}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {searching ? 'Searching...' : 'Search'}
        </button>
      </form>

      {error && (
        <div className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300">
          {error}
        </div>
      )}

      {result && (
        <div className="mt-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
            <span>
              Found <strong className="text-slate-200">{result.matches.length}</strong>{' '}
              matching chunk(s)
            </span>
            <span className="font-mono text-slate-500">
              {result.embeddingModel} • {result.durationMs} ms
            </span>
          </div>

          {result.matches.length === 0 ? (
            <p className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 text-sm text-slate-400">
              No indexed chunks found in this workspace yet. Upload a PDF first!
            </p>
          ) : (
            <div className="space-y-3">
              {result.matches.map((match) => (
                <article
                  key={match.chunkId}
                  className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-indigo-300">
                      {match.filename}
                      {match.pageNumber !== null ? ` • Page ${match.pageNumber}` : ''}
                      {` • Chunk #${match.chunkIndex}`}
                    </span>
                    <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-mono text-emerald-300">
                      {(match.similarity * 100).toFixed(1)}% match
                    </span>
                  </div>
                  <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-300">
                    {match.content}
                  </p>
                </article>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
