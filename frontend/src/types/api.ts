export interface HealthResponse {
  status: 'ok' | 'degraded';
  service: string;
  environment: 'development' | 'production' | 'test';
  database: 'connected' | 'disconnected';
  pgvector: boolean;
  providers: {
    llm: 'ollama' | 'gemini';
    llmModel?: string;
    embedding: 'ollama' | 'gemini';
    embeddingModel?: string;
  };
  timestamp: string;
}

export interface ApiErrorResponse {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}
