import { AppError } from '../middleware/errorHandler';
import { postGeminiJson } from './gemini.client';
import {
  ChatMessage,
  LlmGenerateOptions,
  LlmGenerateResult,
  LlmProvider,
  LlmStreamChunk,
  TokenUsage,
} from './llm.provider';

interface GeminiPart {
  text?: string;
  thought?: boolean;
}

interface GeminiGenerateResponse {
  candidates?: Array<{
    content?: {
      parts?: GeminiPart[];
    };
  }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
  };
}

const REQUEST_TIMEOUT_MS = 90_000;

export function extractCandidateText(data: GeminiGenerateResponse): string {
  const parts = data.candidates?.[0]?.content?.parts ?? [];
  return parts
    .filter((p) => !p.thought)
    .map((p) => p.text ?? '')
    .join('');
}

function extractUsage(data: GeminiGenerateResponse): TokenUsage {
  const meta = data.usageMetadata;
  const promptTokens = meta?.promptTokenCount ?? 0;
  const completionTokens = meta?.candidatesTokenCount ?? 0;
  return {
    promptTokens,
    completionTokens,
    totalTokens: meta?.totalTokenCount ?? promptTokens + completionTokens,
  };
}

/**
 * Converts OpenAI/Ollama-style ChatMessage[] into Gemini systemInstruction + contents.
 */
export function buildGeminiRequestPayload(
  messages: ChatMessage[],
  options?: LlmGenerateOptions,
) {
  const systemParts: string[] = [];
  const contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> =
    [];

  for (const msg of messages) {
    if (msg.role === 'system') {
      systemParts.push(msg.content);
    } else {
      contents.push({
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: msg.content }],
      });
    }
  }

  return {
    ...(systemParts.length > 0
      ? {
          systemInstruction: {
            parts: [{ text: systemParts.join('\n\n') }],
          },
        }
      : {}),
    contents,
    generationConfig: {
      temperature: options?.temperature ?? 0.2,
      ...(options?.maxTokens ? { maxOutputTokens: options.maxTokens } : {}),
    },
  };
}

/**
 * Hosted Google Gemini chat LLM provider using generateContent & streamGenerateContent.
 */
export class GeminiLlmProvider implements LlmProvider {
  public readonly providerName = 'gemini';
  public readonly modelName: string;
  private readonly apiKey: string;

  constructor(config: { apiKey: string; model: string }) {
    this.apiKey = config.apiKey;
    this.modelName = config.model;
  }

  public async generate(
    messages: ChatMessage[],
    options?: LlmGenerateOptions,
  ): Promise<LlmGenerateResult> {
    const response = await postGeminiJson({
      path: `models/${this.modelName}:generateContent`,
      apiKey: this.apiKey,
      body: buildGeminiRequestPayload(messages, options),
      timeoutMs: REQUEST_TIMEOUT_MS,
      signal: options?.signal,
    });

    const data = (await response.json()) as GeminiGenerateResponse;
    const content = extractCandidateText(data).trim();

    if (!content) {
      throw new AppError(
        502,
        'AI_PROVIDER_ERROR',
        'Gemini returned an empty response',
      );
    }

    return {
      content,
      model: this.modelName,
      usage: extractUsage(data),
    };
  }

  public async *streamGenerate(
    messages: ChatMessage[],
    options?: LlmGenerateOptions,
  ): AsyncGenerator<LlmStreamChunk> {
    const response = await postGeminiJson({
      path: `models/${this.modelName}:streamGenerateContent?alt=sse`,
      apiKey: this.apiKey,
      body: buildGeminiRequestPayload(messages, options),
      timeoutMs: REQUEST_TIMEOUT_MS,
      signal: options?.signal,
    });

    if (!response.body) {
      throw new AppError(502, 'AI_PROVIDER_ERROR', 'Gemini stream body missing');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let latestUsage: TokenUsage = {
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
    };

    const parseSseBlock = (block: string): LlmStreamChunk | null => {
      const dataLines: string[] = [];
      for (const line of block.split('\n')) {
        if (line.startsWith('data:')) {
          dataLines.push(line.slice('data:'.length).trim());
        }
      }
      if (dataLines.length === 0) return null;

      const parsed = JSON.parse(dataLines.join('\n')) as GeminiGenerateResponse;
      if (parsed.usageMetadata) {
        latestUsage = extractUsage(parsed);
      }
      const delta = extractCandidateText(parsed);
      return delta
        ? { delta, done: false, model: this.modelName }
        : null;
    };

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
        const blocks = buffer.split('\n\n');
        buffer = blocks.pop() ?? '';

        for (const block of blocks) {
          if (!block.trim()) continue;
          const chunk = parseSseBlock(block);
          if (chunk) yield chunk;
        }
      }

      if (buffer.trim()) {
        const chunk = parseSseBlock(buffer);
        if (chunk) yield chunk;
      }

      yield {
        delta: '',
        done: true,
        model: this.modelName,
        usage: latestUsage,
      };
    } finally {
      reader.releaseLock();
    }
  }
}
