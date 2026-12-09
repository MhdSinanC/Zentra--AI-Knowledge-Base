import { env } from '../config/env';
import { EmbeddingProvider } from './embedding.provider';
import { GeminiEmbeddingProvider } from './gemini.embedding';
import { GeminiLlmProvider } from './gemini.llm';
import { LlmProvider } from './llm.provider';
import { OllamaEmbeddingProvider } from './ollama.embedding';
import { OllamaLlmProvider } from './ollama.llm';

let cachedEmbeddingProvider: EmbeddingProvider | null = null;
let cachedLlmProvider: LlmProvider | null = null;

/**
 * Returns the configured embedding provider based on EMBEDDING_PROVIDER env setting.
 */
export function getEmbeddingProvider(): EmbeddingProvider {
  if (cachedEmbeddingProvider) {
    return cachedEmbeddingProvider;
  }

  if (env.EMBEDDING_PROVIDER === 'gemini') {
    cachedEmbeddingProvider = new GeminiEmbeddingProvider({
      apiKey: env.GEMINI_API_KEY!,
      model: env.GEMINI_EMBED_MODEL,
      expectedDimensions: env.EMBEDDING_DIMENSIONS,
    });
    return cachedEmbeddingProvider;
  }

  cachedEmbeddingProvider = new OllamaEmbeddingProvider({
    baseUrl: env.OLLAMA_BASE_URL,
    model: env.OLLAMA_EMBED_MODEL,
    expectedDimensions: env.EMBEDDING_DIMENSIONS,
  });
  return cachedEmbeddingProvider;
}

/**
 * Returns the configured chat LLM provider based on LLM_PROVIDER env setting.
 */
export function getLlmProvider(): LlmProvider {
  if (cachedLlmProvider) {
    return cachedLlmProvider;
  }

  if (env.LLM_PROVIDER === 'gemini') {
    cachedLlmProvider = new GeminiLlmProvider({
      apiKey: env.GEMINI_API_KEY!,
      model: env.GEMINI_CHAT_MODEL,
    });
    return cachedLlmProvider;
  }

  cachedLlmProvider = new OllamaLlmProvider({
    baseUrl: env.OLLAMA_BASE_URL,
    model: env.OLLAMA_CHAT_MODEL,
  });
  return cachedLlmProvider;
}
