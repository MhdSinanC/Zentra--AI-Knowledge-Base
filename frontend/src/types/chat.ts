export interface Citation {
  sourceNumber: number;
  chunkId: string;
  documentId: string;
  filename: string;
  pageNumber: number | null;
  similarity: number;
  snippet: string;
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface ChatMessageItem {
  id: string;
  conversationId: string;
  workspaceId: string;
  role: 'user' | 'assistant';
  content: string;
  citations: Citation[];
  createdAt: string;
  usage?: TokenUsage;
  model?: string | null;
}

export interface ConversationSummary {
  id: string;
  workspaceId: string;
  userId: string;
  title: string;
  createdAt: string;
}

export interface AskRagResponse {
  conversationId: string;
  userMessage: ChatMessageItem;
  assistantMessage: ChatMessageItem;
  citations: Citation[];
  model: string | null;
  usage: TokenUsage;
}
