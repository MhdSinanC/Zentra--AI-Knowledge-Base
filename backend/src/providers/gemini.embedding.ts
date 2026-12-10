import { AppError } from '../middleware/errorHandler';
import {
  EmbeddingProvider,
  EmbeddingResult,
  EmbedTextsOptions,
} from './embedding.provider';
import { postGeminiJson } from './gemini.client';

interface GeminiBatchEmbedResponse {
  embeddings?: Array<{
    values?: number[];
  }>;
}

const EMBED_BATCH_SIZE = 20;
const INTER_BATCH_DELAY_MS = 250;
const REQUEST_TIMEOUT_MS = 60_000;

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * L2-normalizes vectors truncated via Matryoshka Representation Learning (e.g., 768 dims).
 */
export function normalizeUnitVector(vec: number[]): number[] {
  let sumSquares = 0;
  for (let i = 0; i < vec.length; i += 1) {
    sumSquares += vec[i] * vec[i];
  }
  const norm = Math.sqrt(sumSquares);
  if (norm === 0) {
    return vec;
  }
  return vec.map((v) => v / norm);
}

/**
 * Hosted Google Gemini embedding provider using batchEmbedContents.
 */
export class GeminiEmbeddingProvider implements EmbeddingProvider {
  public readonly providerName = 'gemini';
  public readonly modelName: string;
  public readonly expectedDimensions: number;
  private readonly apiKey: string;

  constructor(config: {
    apiKey: string;
    model: string;
    expectedDimensions: number;
  }) {
    this.apiKey = config.apiKey;
    this.modelName = config.model;
    this.expectedDimensions = config.expectedDimensions;
  }

  public async embedQuery(text: string): Promise<number[]> {
    const result = await this.embedWithTaskType([text], 'RETRIEVAL_QUERY');
    return result.embeddings[0];
  }

  public async embedTexts(
    texts: string[],
    options?: EmbedTextsOptions,
  ): Promise<EmbeddingResult> {
    return this.embedWithTaskType(texts, 'RETRIEVAL_DOCUMENT', options);
  }

  private async embedWithTaskType(
    texts: string[],
    taskType: 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY',
    options?: EmbedTextsOptions,
  ): Promise<EmbeddingResult> {
    if (texts.length === 0) {
      return {
        embeddings: [],
        model: this.modelName,
        dimensions: this.expectedDimensions,
      };
    }

    const allEmbeddings: number[][] = [];

    for (let i = 0; i < texts.length; i += EMBED_BATCH_SIZE) {
      if (i > 0) {
        await pause(INTER_BATCH_DELAY_MS);
      }
      const batch = texts.slice(i, i + EMBED_BATCH_SIZE);
      const response = await postGeminiJson({
        path: `models/${this.modelName}:batchEmbedContents`,
        apiKey: this.apiKey,
        timeoutMs: REQUEST_TIMEOUT_MS,
        body: {
          requests: batch.map((text) => ({
            model: `models/${this.modelName}`,
            content: { parts: [{ text }] },
            taskType,
            outputDimensionality: this.expectedDimensions,
          })),
        },
      });

      const data = (await response.json()) as GeminiBatchEmbedResponse;

      if (
        !Array.isArray(data.embeddings) ||
        data.embeddings.length !== batch.length
      ) {
        throw new AppError(
          502,
          'AI_PROVIDER_ERROR',
          'Gemini returned an unexpected number of embeddings',
        );
      }

      const batchVectors: number[][] = [];
      for (const item of data.embeddings) {
        const values = item.values;
        if (
          !Array.isArray(values) ||
          values.length !== this.expectedDimensions
        ) {
          throw new AppError(
            500,
            'EMBEDDING_DIMENSION_MISMATCH',
            `Expected ${this.expectedDimensions}-dim embedding from "${this.modelName}", got ${Array.isArray(values) ? values.length : 'invalid'}`,
          );
        }
        const normalized = normalizeUnitVector(values);
        batchVectors.push(normalized);
        allEmbeddings.push(normalized);
      }

      await options?.onBatchComplete?.(batchVectors, i);
    }

    return {
      embeddings: allEmbeddings,
      model: this.modelName,
      dimensions: this.expectedDimensions,
    };
  }
}
