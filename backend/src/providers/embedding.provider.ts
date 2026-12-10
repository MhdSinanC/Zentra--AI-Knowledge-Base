export interface EmbeddingResult {
  embeddings: number[][];
  model: string;
  dimensions: number;
  promptTokens?: number;
}

export interface EmbedTextsOptions {
  onBatchComplete?: (
    batchEmbeddings: number[][],
    startIndex: number,
  ) => Promise<void> | void;
}

/**
 * Common contract for any local or hosted text-embedding model provider.
 */
export interface EmbeddingProvider {
  readonly providerName: string;
  readonly modelName: string;
  readonly expectedDimensions: number;
  embedTexts(
    texts: string[],
    options?: EmbedTextsOptions,
  ): Promise<EmbeddingResult>;
  embedQuery(text: string): Promise<number[]>;
}
