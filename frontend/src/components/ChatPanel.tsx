import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import {
  deleteConversationRequest,
  fetchConversationDetail,
  fetchConversations,
  streamChatQuestion,
} from '../api/chat';
import type {
  ChatMessageItem,
  Citation,
  ConversationSummary,
} from '../types/chat';

interface ChatPanelProps {
  workspaceId: string;
  workspaceName: string;
}

export function ChatPanel({ workspaceId, workspaceName }: ChatPanelProps) {
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(
    null,
  );
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [loadingConversations, setLoadingConversations] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);

  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedCitationKey, setExpandedCitationKey] = useState<string | null>(
    null,
  );
  const [openSourcesByMsg, setOpenSourcesByMsg] = useState<
    Record<string, boolean>
  >({});

  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const loadConversations = useCallback(async () => {
    setLoadingConversations(true);
    try {
      const data = await fetchConversations(workspaceId);
      setConversations(data.conversations);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to load conversations',
      );
    } finally {
      setLoadingConversations(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    abortRef.current?.abort();
    setActiveConversationId(null);
    setMessages([]);
    setExpandedCitationKey(null);
    setOpenSourcesByMsg({});
    setError(null);
    void loadConversations();
  }, [workspaceId, loadConversations]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streaming]);

  async function handleSelectConversation(conversationId: string) {
    if (streaming) return;
    setActiveConversationId(conversationId);
    setExpandedCitationKey(null);
    setLoadingMessages(true);
    setError(null);

    try {
      const data = await fetchConversationDetail(workspaceId, conversationId);
      setMessages(data.messages);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load messages');
    } finally {
      setLoadingMessages(false);
    }
  }

  function handleNewChat() {
    if (streaming) return;
    setActiveConversationId(null);
    setMessages([]);
    setExpandedCitationKey(null);
    setError(null);
  }

  async function handleDeleteConversation(conversationId: string) {
    if (streaming) return;
    setError(null);
    try {
      await deleteConversationRequest(workspaceId, conversationId);
      setConversations((prev) => prev.filter((c) => c.id !== conversationId));
      if (activeConversationId === conversationId) {
        setActiveConversationId(null);
        setMessages([]);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to delete conversation',
      );
    }
  }

  async function sendQuestion() {
    const question = input.trim();
    if (!question || streaming) return;

    setInput('');
    setError(null);
    setStreaming(true);

    const tempUserId = `temp-user-${Date.now()}`;
    const tempAssistantId = `temp-assistant-${Date.now()}`;
    const convId = activeConversationId ?? undefined;

    const optimisticUser: ChatMessageItem = {
      id: tempUserId,
      conversationId: convId ?? '',
      workspaceId,
      role: 'user',
      content: question,
      citations: [],
      createdAt: new Date().toISOString(),
    };

    const optimisticAssistant: ChatMessageItem = {
      id: tempAssistantId,
      conversationId: convId ?? '',
      workspaceId,
      role: 'assistant',
      content: '',
      citations: [],
      createdAt: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, optimisticUser, optimisticAssistant]);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await streamChatQuestion(
        workspaceId,
        { question, conversationId: convId },
        {
          signal: controller.signal,
          onCitations: (citations: Citation[]) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAssistantId ? { ...m, citations } : m,
              ),
            );
          },
          onToken: (delta: string) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAssistantId
                  ? { ...m, content: m.content + delta }
                  : m,
              ),
            );
          },
          onDone: (result) => {
            setActiveConversationId(result.conversationId);
            setMessages((prev) =>
              prev.map((m) => {
                if (m.id === tempUserId) return result.userMessage;
                if (m.id === tempAssistantId) {
                  return {
                    ...result.assistantMessage,
                    usage: result.usage,
                    model: result.model,
                  };
                }
                return m;
              }),
            );

            if (!convId) {
              setConversations((prev) => [
                {
                  id: result.conversationId,
                  workspaceId,
                  userId: '',
                  title:
                    question.length <= 60
                      ? question
                      : `${question.slice(0, 57)}...`,
                  createdAt: result.userMessage.createdAt,
                },
                ...prev,
              ]);
            }
          },
        },
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === tempAssistantId && !m.content
              ? { ...m, content: '[Generation stopped]' }
              : m,
          ),
        );
      } else {
        const message =
          err instanceof Error ? err.message : 'Failed to get AI response';
        setError(message);
        setMessages((prev) =>
          prev.filter((m) => m.id !== tempUserId && m.id !== tempAssistantId),
        );
      }
    } finally {
      abortRef.current = null;
      setStreaming(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void sendQuestion();
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendQuestion();
    }
  }

  return (
    <div className="grid gap-6 md:grid-cols-4">
      {/* Conversation Sidebar */}
      <aside className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 flex flex-col max-h-[640px]">
        <button
          type="button"
          onClick={handleNewChat}
          disabled={streaming}
          className="w-full rounded-lg bg-indigo-600 py-2 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:opacity-50"
        >
          + New Chat
        </button>

        <p className="mt-4 mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
          History
        </p>

        <div className="flex-1 overflow-y-auto space-y-1 pr-1">
          {loadingConversations ? (
            <p className="text-xs text-slate-500 py-2">Loading chats...</p>
          ) : conversations.length === 0 ? (
            <p className="text-xs text-slate-500 py-2">
              No conversations yet.
            </p>
          ) : (
            conversations.map((conv) => (
              <div
                key={conv.id}
                className={`group flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs transition ${
                  activeConversationId === conv.id
                    ? 'bg-indigo-600/20 text-indigo-200 ring-1 ring-indigo-500/30'
                    : 'text-slate-300 hover:bg-slate-800/70'
                }`}
              >
                <button
                  type="button"
                  onClick={() => void handleSelectConversation(conv.id)}
                  className="flex-1 truncate text-left"
                  title={conv.title}
                >
                  {conv.title}
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteConversation(conv.id)}
                  className="opacity-0 group-hover:opacity-100 text-rose-400 hover:text-rose-300 transition"
                  title="Delete conversation"
                >
                  ✕
                </button>
              </div>
            ))
          )}
        </div>
      </aside>

      {/* Main Chat Panel */}
      <section className="md:col-span-3 rounded-2xl border border-slate-800 bg-slate-900/70 flex flex-col h-[640px]">
        <div className="border-b border-slate-800 px-6 py-4 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-white">
              Ask {workspaceName}
            </h2>
            <p className="text-xs text-slate-400">
              Answers are grounded in your uploaded workspace PDFs with source
              citations.
            </p>
          </div>
        </div>

        {error && (
          <div className="mx-6 mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300">
            {error}
          </div>
        )}

        {/* Messages */}
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
          {loadingMessages ? (
            <p className="text-sm text-slate-400">Loading conversation...</p>
          ) : messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto space-y-2">
              <p className="text-sm font-medium text-slate-200">
                Ask anything about your documents
              </p>
              <p className="text-xs text-slate-400">
                Upload PDFs in the Documents &amp; Search tab first, then ask
                questions here. Off-topic questions will be declined rather than
                guessed.
              </p>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.role === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-indigo-600 text-white'
                      : 'border border-slate-800 bg-slate-950/90 text-slate-200'
                  }`}
                >
                  {msg.content ? (
                    <p className="whitespace-pre-wrap">{msg.content}</p>
                  ) : (
                    <p className="text-xs text-slate-400 animate-pulse">
                      Searching documents &amp; generating answer...
                    </p>
                  )}

                  {/* Source Citations (hidden by default until user clicks) */}
                  {msg.role === 'assistant' &&
                    !msg.id.startsWith('temp-') &&
                    msg.citations.length > 0 && (
                      <div className="mt-3 border-t border-slate-800 pt-2">
                        <button
                          type="button"
                          onClick={() =>
                            setOpenSourcesByMsg((prev) => ({
                              ...prev,
                              [msg.id]: !prev[msg.id],
                            }))
                          }
                          className="inline-flex items-center gap-1.5 text-[11px] font-medium text-indigo-300 hover:text-indigo-200 transition"
                        >
                          <span>
                            {openSourcesByMsg[msg.id]
                              ? `Hide sources (${msg.citations.length}) ▾`
                              : `Show sources (${msg.citations.length}) ▸`}
                          </span>
                        </button>

                        {openSourcesByMsg[msg.id] && (
                          <div className="mt-2 space-y-2">
                            <div className="flex flex-wrap gap-1.5">
                              {msg.citations.map((c) => {
                                const key = `${msg.id}-${c.sourceNumber}`;
                                const isOpen = expandedCitationKey === key;
                                return (
                                  <button
                                    key={key}
                                    type="button"
                                    onClick={() =>
                                      setExpandedCitationKey(isOpen ? null : key)
                                    }
                                    className={`rounded-md px-2 py-1 text-[11px] font-medium transition ${
                                      isOpen
                                        ? 'bg-indigo-600/30 text-indigo-200 ring-1 ring-indigo-500/50'
                                        : 'bg-slate-900 text-indigo-300 hover:bg-slate-800'
                                    }`}
                                  >
                                    [{c.sourceNumber}] {c.filename}
                                    {c.pageNumber !== null
                                      ? ` • p.${c.pageNumber}`
                                      : ''}
                                    {' • '}
                                    {(c.similarity * 100).toFixed(0)}%
                                  </button>
                                );
                              })}
                            </div>

                            {msg.citations.map((c) => {
                              const key = `${msg.id}-${c.sourceNumber}`;
                              if (expandedCitationKey !== key) return null;
                              return (
                                <div
                                  key={`${key}-detail`}
                                  className="rounded-lg border border-slate-800 bg-slate-900/90 p-2.5 text-xs text-slate-300"
                                >
                                  <p className="font-medium text-indigo-300 mb-1">
                                    [{c.sourceNumber}] {c.filename}
                                    {c.pageNumber !== null
                                      ? ` (Page ${c.pageNumber})`
                                      : ''}
                                  </p>
                                  <p className="text-slate-400 leading-relaxed">
                                    &ldquo;{c.snippet}&rdquo;
                                  </p>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}

                  {msg.role === 'assistant' &&
                    msg.usage &&
                    msg.usage.totalTokens > 0 && (
                      <p className="mt-2 text-[10px] font-mono text-slate-500">
                        {msg.model ?? 'llm'} • {msg.usage.totalTokens} tokens
                      </p>
                    )}
                </div>
              </div>
            ))
          )}
          <div ref={bottomRef} />
        </div>

        {/* Input Composer */}
        <form
          onSubmit={handleSubmit}
          className="border-t border-slate-800 p-4 flex items-end gap-2"
        >
          <textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={streaming}
            placeholder="Ask a question about your uploaded PDFs... (Enter to send)"
            className="flex-1 resize-none rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none disabled:opacity-60"
          />

          {streaming ? (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-rose-500"
            >
              Stop
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim()}
              className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Send
            </button>
          )}
        </form>
      </section>
    </div>
  );
}
