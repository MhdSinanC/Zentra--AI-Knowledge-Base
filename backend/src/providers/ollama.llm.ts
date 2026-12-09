import { AppError } from '../middleware/errorHandler';
import {
  ChatMessage,
  LlmGenerateOptions,
  LlmGenerateResult,
  LlmProvider,
  LlmStreamChunk,
  TokenUsage,
} from './llm.provider';

interface OllamaChatResponse {
  model: string;
  message?: {
    role: string;
    content: string;
  };
  done: boolean;
  prompt_eval_count?: number;
  eval_count?: number;
}

const REQUEST_TIMEOUT_MS = 120_000;

function extractUsage(data: OllamaChatResponse): TokenUsage {
  const promptTokens = data.prompt_eval_count ?? 0;
  const completionTokens = data.eval_count ?? 0;
  return {
    promptTokens,
    completionTokens,
    totalTokens: promptTokens + completionTokens,
  };
}

/**
 * Local Ollama chat LLM provider using /api/chat (supports sync & NDJSON streaming).
 */
export class OllamaLlmProvider implements LlmProvider {
  public readonly providerName = 'ollama';
  public readonly modelName: string;
  private readonly baseUrl: string;

  constructor(config: { baseUrl: string; model: string }) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
    this.modelName = config.model;
  }

  private buildSignal(externalSignal?: AbortSignal): AbortSignal {
    const timeoutSignal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    return externalSignal
      ? AbortSignal.any([externalSignal, timeoutSignal])
      : timeoutSignal;
  }

  private async callChatApi(
    messages: ChatMessage[],
    stream: boolean,
    options?: LlmGenerateOptions,
  ): Promise<Response> {
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: this.modelName,
          messages,
          stream,
          options: {
            temperature: options?.temperature ?? 0.2,
            ...(options?.maxTokens ? { num_predict: options.maxTokens } : {}),
          },
        }),
        signal: this.buildSignal(options?.signal),
      });
    } catch (err) {
      if (options?.signal?.aborted) {
        throw err;
      }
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
        `Ollama chat failed (${response.status}): ${errorText || response.statusText}`,
      );
    }

    return response;
  }

  public async generate(
    messages: ChatMessage[],
    options?: LlmGenerateOptions,
  ): Promise<LlmGenerateResult> {
    const response = await this.callChatApi(messages, false, options);
    const data = (await response.json()) as OllamaChatResponse;

    const content = data.message?.content?.trim();
    if (!content) {
      throw new AppError(
        502,
        'AI_PROVIDER_ERROR',
        'Ollama returned an empty response',
      );
    }

    return {
      content,
      model: data.model || this.modelName,
      usage: extractUsage(data),
    };
  }

  public async *streamGenerate(
    messages: ChatMessage[],
    options?: LlmGenerateOptions,
  ): AsyncGenerator<LlmStreamChunk> {
    const response = await this.callChatApi(messages, true, options);
    if (!response.body) {
      throw new AppError(502, 'AI_PROVIDER_ERROR', 'Ollama stream body missing');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;

          const parsed = JSON.parse(trimmed) as OllamaChatResponse;
          yield {
            delta: parsed.message?.content ?? '',
            done: Boolean(parsed.done),
            model: parsed.model || this.modelName,
            usage: parsed.done ? extractUsage(parsed) : undefined,
          };
        }
      }

      if (buffer.trim()) {
        const parsed = JSON.parse(buffer.trim()) as OllamaChatResponse;
        yield {
          delta: parsed.message?.content ?? '',
          done: Boolean(parsed.done),
          model: parsed.model || this.modelName,
          usage: parsed.done ? extractUsage(parsed) : undefined,
        };
      }
    } finally {
      reader.releaseLock();
    }
  }
}
