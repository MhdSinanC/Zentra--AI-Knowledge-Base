export interface EmbeddingResult {
  embeddings: number[][];
  model: string;
  dimensions: number;
  promptTokens?: number;
}

/**
 * Common contract for any local or hosted text-embedding model provider.
 */
export interface EmbeddingProvider {
  readonly providerName: string;
  readonly modelName: string;
  readonly expectedDimensions: number;
  embedTexts(texts: string[]): Promise<EmbeddingResult>;
  embedQuery(text: string): Promise<number[]>;
}
