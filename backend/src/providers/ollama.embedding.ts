import { AppError } from '../middleware/errorHandler';
import {
  EmbeddingProvider,
  EmbeddingResult,
  EmbedTextsOptions,
} from './embedding.provider';

interface OllamaEmbedResponse {
  model: string;
  embeddings: number[][];
  prompt_eval_count?: number;
}

const EMBED_BATCH_SIZE = 32;
const REQUEST_TIMEOUT_MS = 60_000;

/**
 * Local Ollama embedding provider using /api/embed (supports batched inputs).
 */
export class OllamaEmbeddingProvider implements EmbeddingProvider {
  public readonly providerName = 'ollama';
  public readonly modelName: string;
  public readonly expectedDimensions: number;
  private readonly baseUrl: string;

  constructor(config: {
    baseUrl: string;
    model: string;
    expectedDimensions: number;
  }) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
    this.modelName = config.model;
    this.expectedDimensions = config.expectedDimensions;
  }

  public async embedQuery(text: string): Promise<number[]> {
    const result = await this.embedTexts([text]);
    return result.embeddings[0];
  }

  public async embedTexts(
    texts: string[],
    options?: EmbedTextsOptions,
  ): Promise<EmbeddingResult> {
    if (texts.length === 0) {
      return {
        embeddings: [],
        model: this.modelName,
        dimensions: this.expectedDimensions,
        promptTokens: 0,
      };
    }

    const allEmbeddings: number[][] = [];
    let totalPromptTokens = 0;

    for (let i = 0; i < texts.length; i += EMBED_BATCH_SIZE) {
      const batch = texts.slice(i, i + EMBED_BATCH_SIZE);
      const batchResult = await this.embedBatch(batch);
      allEmbeddings.push(...batchResult.embeddings);
      totalPromptTokens += batchResult.promptTokens ?? 0;
      await options?.onBatchComplete?.(batchResult.embeddings, i);
    }

    return {
      embeddings: allEmbeddings,
      model: this.modelName,
      dimensions: this.expectedDimensions,
      promptTokens: totalPromptTokens,
    };
  }

  private async embedBatch(batch: string[]): Promise<EmbeddingResult> {
    let response: Response;

    try {
      response = await fetch(`${this.baseUrl}/api/embed`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: this.modelName,
          input: batch,
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      throw new AppError(
        503,
        'AI_PROVIDER_UNAVAILABLE',
        `Could not reach Ollama at ${this.baseUrl}. Make sure Ollama is running locally.`,
        err instanceof Error ? err.message : undefined,
      );
    }

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      throw new AppError(
        502,
        'AI_PROVIDER_ERROR',
        `Ollama embedding failed (${response.status}): ${errorText || response.statusText}`,
      );
    }

    const data = (await response.json()) as OllamaEmbedResponse;

    if (!Array.isArray(data.embeddings) || data.embeddings.length !== batch.length) {
      throw new AppError(
        502,
        'AI_PROVIDER_ERROR',
        'Ollama returned an unexpected number of embeddings',
      );
    }

    for (const vec of data.embeddings) {
      if (!Array.isArray(vec) || vec.length !== this.expectedDimensions) {
        throw new AppError(
          500,
          'EMBEDDING_DIMENSION_MISMATCH',
          `Expected ${this.expectedDimensions}-dim embedding from "${this.modelName}", got ${Array.isArray(vec) ? vec.length : 'invalid'}`,
        );
      }
    }

    return {
      embeddings: data.embeddings,
      model: this.modelName,
      dimensions: this.expectedDimensions,
      promptTokens: data.prompt_eval_count,
    };
  }
}
