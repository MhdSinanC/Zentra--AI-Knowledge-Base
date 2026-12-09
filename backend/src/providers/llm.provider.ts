export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface LlmGenerateOptions {
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface LlmGenerateResult {
  content: string;
  model: string;
  usage: TokenUsage;
}

export interface LlmStreamChunk {
  delta: string;
  done: boolean;
  model?: string;
  usage?: TokenUsage;
}

/**
 * Common contract for any local or hosted chat LLM provider.
 */
export interface LlmProvider {
  readonly providerName: string;
  readonly modelName: string;
  generate(
    messages: ChatMessage[],
    options?: LlmGenerateOptions,
  ): Promise<LlmGenerateResult>;
  streamGenerate(
    messages: ChatMessage[],
    options?: LlmGenerateOptions,
  ): AsyncGenerator<LlmStreamChunk>;
}
