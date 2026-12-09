import { getEmbeddingProvider } from '../providers/provider.factory';
import * as chunkRepo from '../repositories/chunk.repository';

export interface SemanticSearchResult {
  query: string;
  embeddingModel: string;
  durationMs: number;
  matches: chunkRepo.SearchMatch[];
}

/**
 * Embeds a natural-language query and retrieves top-K similar chunks from a workspace.
 */
export async function searchWorkspaceChunks(params: {
  workspaceId: string;
  query: string;
  topK: number;
  minScore: number;
}): Promise<SemanticSearchResult> {
  const startedAt = Date.now();
  const provider = getEmbeddingProvider();
  const queryEmbedding = await provider.embedQuery(params.query);

  const matches = await chunkRepo.searchSimilarChunks({
    workspaceId: params.workspaceId,
    queryEmbedding,
    embeddingModel: provider.modelName,
    limit: params.topK,
    minScore: params.minScore,
  });

  return {
    query: params.query,
    embeddingModel: provider.modelName,
    durationMs: Date.now() - startedAt,
    matches,
  };
}
