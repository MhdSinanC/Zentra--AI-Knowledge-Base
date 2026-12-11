import type { ApiErrorResponse } from '../types/api';
import type {
  AskRagResponse,
  ChatMessageItem,
  Citation,
  ConversationSummary,
} from '../types/chat';
import { apiUrl } from './baseUrl';
import {
  ApiClientError,
  apiFetch,
  getStoredToken,
  notifyApiAuthFailure,
} from './client';

export function fetchConversations(
  workspaceId: string,
): Promise<{ conversations: ConversationSummary[] }> {
  return apiFetch(`/api/workspaces/${workspaceId}/chat/conversations`);
}

export function fetchConversationDetail(
  workspaceId: string,
  conversationId: string,
): Promise<{
  conversation: ConversationSummary;
  messages: ChatMessageItem[];
}> {
  return apiFetch(
    `/api/workspaces/${workspaceId}/chat/conversations/${conversationId}`,
  );
}

export function deleteConversationRequest(
  workspaceId: string,
  conversationId: string,
): Promise<void> {
  return apiFetch(
    `/api/workspaces/${workspaceId}/chat/conversations/${conversationId}`,
    { method: 'DELETE' },
  );
}

export interface StreamChatCallbacks {
  signal?: AbortSignal;
  onCitations?: (citations: Citation[]) => void;
  onToken?: (delta: string) => void;
  onDone?: (result: AskRagResponse) => void;
}

/**
 * Sends a question to /chat/stream and parses SSE events incrementally.
 */
export async function streamChatQuestion(
  workspaceId: string,
  input: { question: string; conversationId?: string },
  callbacks: StreamChatCallbacks,
): Promise<void> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(
    apiUrl(`/api/workspaces/${workspaceId}/chat/stream`),
    {
      method: 'POST',
      headers,
      body: JSON.stringify(input),
      signal: callbacks.signal,
    },
  );

  if (!response.ok) {
    let errCode = 'HTTP_ERROR';
    let errMessage = `Request failed with status ${response.status}`;
    try {
      const body = (await response.json()) as ApiErrorResponse;
      if (body?.error) {
        errCode = body.error.code;
        errMessage = body.error.message;
      }
    } catch {
      // Ignore parse errors
    }
    const streamPath = `/api/workspaces/${workspaceId}/chat/stream`;
    notifyApiAuthFailure(response.status, errCode, streamPath);
    throw new ApiClientError(response.status, errCode, errMessage);
  }

  if (!response.body) {
    throw new Error('Streaming response body is unavailable');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const dispatchEventBlock = (rawBlock: string) => {
    const lines = rawBlock.split('\n');
    let eventName = 'message';
    const dataLines: string[] = [];

    for (const line of lines) {
      if (line.startsWith('event:')) {
        eventName = line.slice('event:'.length).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice('data:'.length).trim());
      }
    }

    if (dataLines.length === 0) return;
    const payload = JSON.parse(dataLines.join('\n')) as Record<string, unknown>;

    if (eventName === 'citations') {
      callbacks.onCitations?.((payload.citations as Citation[]) ?? []);
    } else if (eventName === 'token') {
      callbacks.onToken?.(String(payload.delta ?? ''));
    } else if (eventName === 'done') {
      callbacks.onDone?.(payload as unknown as AskRagResponse);
    } else if (eventName === 'error') {
      throw new ApiClientError(
        500,
        String(payload.code ?? 'STREAM_ERROR'),
        String(payload.message ?? 'Streaming failed'),
      );
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      const blocks = buffer.split('\n\n');
      buffer = blocks.pop() ?? '';

      for (const block of blocks) {
        if (block.trim()) {
          dispatchEventBlock(block);
        }
      }
    }

    if (buffer.trim()) {
      dispatchEventBlock(buffer);
    }
  } finally {
    reader.releaseLock();
  }
}
