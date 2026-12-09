import { AppError } from '../middleware/errorHandler';
import { ChatMessage, TokenUsage } from '../providers/llm.provider';
import { getEmbeddingProvider, getLlmProvider } from '../providers/provider.factory';
import * as chatRepo from '../repositories/chat.repository';
import * as chunkRepo from '../repositories/chunk.repository';
import { buildRagPrompt, Citation } from '../utils/ragPrompt';

const DEFAULT_TOP_K = 5;
const DEFAULT_MIN_SIMILARITY = 0.48;
const HISTORY_MESSAGE_LIMIT = 6;
const NO_CONTEXT_ANSWER =
  "I couldn't find enough relevant information in your workspace documents to answer that question.";
const SMALL_TALK_ANSWER =
  "Hello! I'm Zentra, your workspace assistant. Ask me any question about your uploaded documents and I'll find the answer for you.";

const SMALL_TALK_PATTERN =
  /^(hi|hello|hey|good\s+(morning|afternoon|evening)|how\s+are\s+you(\s+doing)?|what'?s\s+up|thanks|thank\s+you|bye|goodbye)[!?. ]*$/i;

const NO_INFO_PATTERN =
  /\b(couldn['’]?t find|could not find|don['’]?t have enough|do not have enough|not enough information|no relevant information|not mentioned in|does not contain|don['’]?t have personal|do not have personal|as an ai)\b/i;

function isSmallTalk(question: string): boolean {
  return SMALL_TALK_PATTERN.test(question.trim());
}

function cleanAnswerText(answer: string): string {
  return answer
    .replace(/\s*\[(?:Source\s*)?\d+\]/gi, '')
    .replace(/\s+([.,!?;:])/g, '$1')
    .trim();
}

function resolveFinalCitations(answer: string, candidates: Citation[]): Citation[] {
  if (candidates.length === 0) {
    return [];
  }
  if (NO_INFO_PATTERN.test(answer)) {
    return [];
  }
  return candidates;
}

function makeConversationTitle(question: string): string {
  const cleaned = question.replace(/\s+/g, ' ').trim();
  return cleaned.length <= 60 ? cleaned : `${cleaned.slice(0, 57)}...`;
}

export interface AskRagResult {
  conversationId: string;
  userMessage: chatRepo.StoredMessage;
  assistantMessage: chatRepo.StoredMessage;
  citations: Citation[];
  model: string | null;
  usage: TokenUsage;
}

interface PreparedRagTurn {
  smallTalk: boolean;
  matchesFound: number;
  messages: ChatMessage[];
  citations: Citation[];
}

async function prepareRagTurn(params: {
  workspaceId: string;
  userId: string;
  question: string;
  conversationId?: string;
  topK?: number;
  minScore?: number;
}): Promise<PreparedRagTurn> {
  let history: Array<{ role: 'user' | 'assistant'; content: string }> = [];

  if (params.conversationId) {
    const existing = await chatRepo.findConversationById(
      params.workspaceId,
      params.userId,
      params.conversationId,
    );
    if (!existing) {
      throw new AppError(404, 'CONVERSATION_NOT_FOUND', 'Conversation not found');
    }
    history = await chatRepo.getRecentHistory(
      params.workspaceId,
      params.conversationId,
      HISTORY_MESSAGE_LIMIT,
    );
  }

  if (isSmallTalk(params.question)) {
    return {
      smallTalk: true,
      matchesFound: 0,
      messages: [],
      citations: [],
    };
  }

  const embeddingProvider = getEmbeddingProvider();
  const queryEmbedding = await embeddingProvider.embedQuery(params.question);

  const matches = await chunkRepo.searchSimilarChunks({
    workspaceId: params.workspaceId,
    queryEmbedding,
    embeddingModel: embeddingProvider.modelName,
    limit: params.topK ?? DEFAULT_TOP_K,
    minScore: params.minScore ?? DEFAULT_MIN_SIMILARITY,
  });

  if (matches.length === 0) {
    return {
      smallTalk: false,
      matchesFound: 0,
      messages: [],
      citations: [],
    };
  }

  const { messages, citations } = buildRagPrompt({
    question: params.question,
    matches,
    history,
  });

  return {
    smallTalk: false,
    matchesFound: matches.length,
    messages,
    citations,
  };
}

export async function listUserConversations(
  workspaceId: string,
  userId: string,
): Promise<chatRepo.ConversationSummary[]> {
  return chatRepo.listConversations(workspaceId, userId);
}

export async function getConversationDetail(
  workspaceId: string,
  userId: string,
  conversationId: string,
): Promise<{
  conversation: chatRepo.ConversationSummary;
  messages: chatRepo.StoredMessage[];
}> {
  const conversation = await chatRepo.findConversationById(
    workspaceId,
    userId,
    conversationId,
  );
  if (!conversation) {
    throw new AppError(404, 'CONVERSATION_NOT_FOUND', 'Conversation not found');
  }

  const messages = await chatRepo.listConversationMessages(
    workspaceId,
    conversationId,
  );
  return { conversation, messages };
}

export async function deleteUserConversation(
  workspaceId: string,
  userId: string,
  conversationId: string,
): Promise<void> {
  const deleted = await chatRepo.deleteConversation(
    workspaceId,
    userId,
    conversationId,
  );
  if (!deleted) {
    throw new AppError(404, 'CONVERSATION_NOT_FOUND', 'Conversation not found');
  }
}

/**
 * Runs the full RAG pipeline synchronously and persists the turn with citations.
 */
export async function askWorkspaceQuestion(params: {
  workspaceId: string;
  userId: string;
  question: string;
  conversationId?: string;
  topK?: number;
  minScore?: number;
}): Promise<AskRagResult> {
  const prepared = await prepareRagTurn(params);

  let answer = prepared.smallTalk ? SMALL_TALK_ANSWER : NO_CONTEXT_ANSWER;
  let model: string | null = null;
  let usage: TokenUsage = {
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
  };

  if (prepared.matchesFound > 0) {
    const llm = getLlmProvider();
    const generated = await llm.generate(prepared.messages, { temperature: 0.2 });
    answer = cleanAnswerText(generated.content) || NO_CONTEXT_ANSWER;
    model = generated.model;
    usage = generated.usage;
  }

  const finalCitations = resolveFinalCitations(answer, prepared.citations);

  const saved = await chatRepo.saveChatTurn({
    workspaceId: params.workspaceId,
    userId: params.userId,
    conversationId: params.conversationId,
    title: makeConversationTitle(params.question),
    userContent: params.question,
    assistantContent: answer,
    citations: finalCitations,
  });

  return {
    conversationId: saved.conversationId,
    userMessage: saved.userMessage,
    assistantMessage: saved.assistantMessage,
    citations: finalCitations,
    model,
    usage,
  };
}

/**
 * Streams a RAG answer token-by-token via callbacks and persists the final turn.
 */
export async function streamWorkspaceQuestion(params: {
  workspaceId: string;
  userId: string;
  question: string;
  conversationId?: string;
  topK?: number;
  minScore?: number;
  signal?: AbortSignal;
  onCitations: (citations: Citation[]) => void;
  onToken: (delta: string) => void;
}): Promise<AskRagResult> {
  const prepared = await prepareRagTurn(params);
  params.onCitations(prepared.citations);

  let answer = '';
  let model: string | null = null;
  let usage: TokenUsage = {
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
  };

  if (prepared.smallTalk) {
    answer = SMALL_TALK_ANSWER;
    params.onToken(answer);
  } else if (prepared.matchesFound === 0) {
    answer = NO_CONTEXT_ANSWER;
    params.onToken(answer);
  } else {
    const llm = getLlmProvider();
    for await (const chunk of llm.streamGenerate(prepared.messages, {
      temperature: 0.2,
      signal: params.signal,
    })) {
      if (chunk.delta) {
        answer += chunk.delta;
        params.onToken(chunk.delta);
      }
      if (chunk.done) {
        model = chunk.model ?? llm.modelName;
        if (chunk.usage) {
          usage = chunk.usage;
        }
      }
    }

    answer = cleanAnswerText(answer) || NO_CONTEXT_ANSWER;
  }

  const finalCitations = resolveFinalCitations(answer, prepared.citations);

  const saved = await chatRepo.saveChatTurn({
    workspaceId: params.workspaceId,
    userId: params.userId,
    conversationId: params.conversationId,
    title: makeConversationTitle(params.question),
    userContent: params.question,
    assistantContent: answer,
    citations: finalCitations,
  });

  return {
    conversationId: saved.conversationId,
    userMessage: saved.userMessage,
    assistantMessage: saved.assistantMessage,
    citations: finalCitations,
    model,
    usage,
  };
}
