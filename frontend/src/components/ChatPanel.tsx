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
import type { WorkspaceSummary } from '../types/auth';
import type {
  ChatMessageItem,
  Citation,
  ConversationSummary,
} from '../types/chat';
import { ZentraLogo } from './ZentraLogo';

interface ChatPanelProps {
  workspaceId: string;
  workspaceName: string;
  workspaces: WorkspaceSummary[];
  onSelectWorkspace: (workspaceId: string) => void;
  activeModelLabel?: string;
  sidebarOpen: boolean;
  onCloseSidebar: () => void;
}

const STARTER_PROMPTS = [
  'Summarize the key points across our uploaded documents.',
  'What important policies, limits, or deadlines are mentioned?',
  'List the main topics covered in this knowledge base.',
];

export function ChatPanel({
  workspaceId,
  workspaceName,
  workspaces,
  onSelectWorkspace,
  activeModelLabel,
  sidebarOpen,
  onCloseSidebar,
}: ChatPanelProps) {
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
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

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

  // Keep single-line input exactly 36px (aligned with Send button) and auto-grow up to 5 lines
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = '36px';
    if (el.scrollHeight > 36) {
      el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
    }
  }, [input]);

  async function handleSelectConversation(conversationId: string) {
    if (streaming) return;
    setActiveConversationId(conversationId);
    setExpandedCitationKey(null);
    setLoadingMessages(true);
    setError(null);
    onCloseSidebar();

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
    onCloseSidebar();
    textareaRef.current?.focus();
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

  async function handleCopy(msgId: string, content: string) {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedMsgId(msgId);
      setTimeout(() => {
        setCopiedMsgId((prev) => (prev === msgId ? null : prev));
      }, 1500);
    } catch {
      // Ignore clipboard permission errors
    }
  }

  async function sendQuestion(overrideQuestion?: string) {
    const question = (overrideQuestion ?? input).trim();
    if (!question || streaming) return;

    if (!overrideQuestion) {
      setInput('');
    }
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

  const activeTitle =
    conversations.find((c) => c.id === activeConversationId)?.title ??
    'New conversation';

  return (
    <div className="relative flex-1 min-h-0 flex overflow-hidden">
      {/* Mobile Drawer Backdrop */}
      {sidebarOpen && (
        <div
          onClick={onCloseSidebar}
          className="fixed inset-0 z-30 bg-black/60 backdrop-blur-xs md:hidden"
        />
      )}

      {/* Left Sidebar (Desktop permanent + Mobile slide-over with Workspace Switcher) */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-72 flex flex-col border-r border-slate-800/80 bg-slate-900/95 md:bg-slate-900/50 backdrop-blur-xl transition-transform duration-200 md:static md:translate-x-0 md:shrink-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="p-3 border-b border-slate-800/80 space-y-2.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleNewChat}
              disabled={streaming}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700/80 bg-slate-800/80 px-3 py-2 text-xs sm:text-sm font-medium text-white transition hover:bg-slate-800 disabled:opacity-50"
            >
              <span>+</span>
              <span>New Chat</span>
            </button>

            <button
              type="button"
              onClick={onCloseSidebar}
              aria-label="Close sidebar"
              className="md:hidden rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              ✕
            </button>
          </div>

          {/* Mobile Workspace Switcher */}
          <div className="md:hidden">
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
              Workspace
            </label>
            <select
              aria-label="Switch workspace"
              value={workspaceId}
              onChange={(e) => {
                onSelectWorkspace(e.target.value);
                onCloseSidebar();
              }}
              className="w-full rounded-xl border border-slate-700/80 bg-slate-950 px-2.5 py-2 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
            >
              {workspaces.map((ws) => (
                <option key={ws.id} value={ws.id}>
                  {ws.name} ({ws.role})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="px-3 pt-3 pb-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Conversations
          </p>
        </div>

        <div className="flex-1 overflow-y-auto px-2 pb-3 space-y-1">
          {loadingConversations ? (
            <p className="px-2 py-3 text-xs text-slate-500">Loading chats...</p>
          ) : conversations.length === 0 ? (
            <p className="px-2 py-3 text-xs text-slate-500">
              No conversations yet. Start asking below!
            </p>
          ) : (
            conversations.map((conv) => (
              <div
                key={conv.id}
                className={`group flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-xs transition ${
                  activeConversationId === conv.id
                    ? 'bg-indigo-600/20 text-indigo-100 ring-1 ring-indigo-500/40'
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
                  className="md:opacity-0 md:group-hover:opacity-100 px-1 text-slate-400 hover:text-rose-400 transition"
                  title="Delete conversation"
                  aria-label="Delete conversation"
                >
                  ✕
                </button>
              </div>
            ))
          )}
        </div>

        <div className="border-t border-slate-800/80 px-3 py-2.5 text-[11px] text-slate-400 flex items-center justify-between gap-2">
          <span className="truncate">{workspaceName}</span>
          {activeModelLabel && (
            <span className="shrink-0 font-mono text-[10px] text-indigo-300">
              {activeModelLabel}
            </span>
          )}
        </div>
      </aside>

      {/* Main Full-Height Chat Area */}
      <section className="flex-1 min-w-0 flex flex-col bg-slate-950">
        {/* Subtle Chat Sub-header */}
        <div className="shrink-0 border-b border-slate-900 px-4 sm:px-6 py-2 flex items-center justify-between gap-3">
          <p className="truncate text-xs font-medium text-slate-400">
            {activeTitle}
          </p>
          <span className="shrink-0 text-[11px] text-slate-500">
            Grounded in workspace PDFs
          </span>
        </div>

        {error && (
          <div className="mx-auto mt-3 w-full max-w-3xl px-4">
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300">
              {error}
            </div>
          </div>
        )}

        {/* Scrollable Message Thread */}
        <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-6">
          <div className="mx-auto max-w-3xl space-y-6">
            {loadingMessages ? (
              <p className="text-center text-sm text-slate-400 py-12">
                Loading conversation...
              </p>
            ) : messages.length === 0 ? (
              <div className="pt-10 sm:pt-16 pb-6 flex flex-col items-center text-center">
                <ZentraLogo size={46} />
                <h1 className="mt-4 text-xl sm:text-2xl font-semibold tracking-tight text-white">
                  Ask {workspaceName} anything
                </h1>
                <p className="mt-2 max-w-md text-xs sm:text-sm text-slate-400">
                  Answers are retrieved strictly from your indexed PDFs. Sources
                  are tucked cleanly under each reply.
                </p>

                <div className="mt-7 grid w-full gap-2.5 sm:grid-cols-3 text-left">
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      disabled={streaming}
                      onClick={() => void sendQuestion(prompt)}
                      className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 text-xs leading-relaxed text-slate-300 transition hover:border-indigo-500/50 hover:bg-slate-900 hover:text-white"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => {
                const isTemp = msg.id.startsWith('temp-');

                if (msg.role === 'user') {
                  return (
                    <div key={msg.id} className="flex justify-end">
                      <div className="max-w-[88%] sm:max-w-[75%] rounded-2xl rounded-br-sm bg-indigo-600/90 px-4 py-2.5 text-sm leading-relaxed text-white shadow-sm">
                        <p className="whitespace-pre-wrap">{msg.content}</p>
                      </div>
                    </div>
                  );
                }

                return (
                  <div key={msg.id} className="flex items-start gap-3 sm:gap-4">
                    <ZentraLogo size={28} />

                    <div className="min-w-0 flex-1 space-y-2.5">
                      {msg.content ? (
                        <div className="text-sm sm:text-[15px] leading-relaxed text-slate-200 whitespace-pre-wrap">
                          {msg.content}
                          {isTemp && streaming && (
                            <span className="ml-1 inline-block h-4 w-1.5 animate-pulse bg-indigo-400 align-middle" />
                          )}
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 text-xs text-slate-400 py-1">
                          <span className="h-2 w-2 rounded-full bg-indigo-400 animate-ping" />
                          <span>Searching workspace documents...</span>
                        </div>
                      )}

                      {/* Completed Message Actions & Hidden-by-Default Sources */}
                      {!isTemp && msg.content && (
                        <div className="space-y-2 pt-0.5">
                          <div className="flex flex-wrap items-center gap-3 text-[11px]">
                            <button
                              type="button"
                              onClick={() =>
                                void handleCopy(msg.id, msg.content)
                              }
                              className="text-slate-500 hover:text-slate-300 transition"
                            >
                              {copiedMsgId === msg.id ? 'Copied!' : 'Copy'}
                            </button>

                            {msg.citations.length > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setOpenSourcesByMsg((prev) => ({
                                    ...prev,
                                    [msg.id]: !prev[msg.id],
                                  }))
                                }
                                className="inline-flex items-center gap-1 rounded-md border border-slate-800 bg-slate-900/80 px-2 py-0.5 font-medium text-indigo-300 hover:border-indigo-500/40 hover:text-indigo-200 transition"
                              >
                                {openSourcesByMsg[msg.id]
                                  ? `Hide sources (${msg.citations.length}) ▾`
                                  : `Show sources (${msg.citations.length}) ▸`}
                              </button>
                            )}

                            {msg.usage && msg.usage.totalTokens > 0 && (
                              <span className="font-mono text-[10px] text-slate-600">
                                {msg.model ?? 'llm'} • {msg.usage.totalTokens}{' '}
                                tokens
                              </span>
                            )}
                          </div>

                          {openSourcesByMsg[msg.id] &&
                            msg.citations.length > 0 && (
                              <div className="space-y-2 rounded-xl border border-slate-800/80 bg-slate-900/50 p-3">
                                <div className="flex flex-wrap gap-1.5">
                                  {msg.citations.map((c) => {
                                    const key = `${msg.id}-${c.sourceNumber}`;
                                    const isOpen = expandedCitationKey === key;
                                    return (
                                      <button
                                        key={key}
                                        type="button"
                                        onClick={() =>
                                          setExpandedCitationKey(
                                            isOpen ? null : key,
                                          )
                                        }
                                        className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                                          isOpen
                                            ? 'bg-indigo-600/30 text-indigo-200 ring-1 ring-indigo-500/50'
                                            : 'bg-slate-950 text-indigo-300 hover:bg-slate-800'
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
                                      className="rounded-lg border border-slate-800 bg-slate-950/90 p-2.5 text-xs text-slate-300"
                                    >
                                      <p className="font-medium text-indigo-300 mb-1">
                                        {c.filename}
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
                    </div>
                  </div>
                );
              })
            )}
            <div ref={bottomRef} />
          </div>
        </div>

        {/* Bottom Anchored Floating Composer */}
        <div className="shrink-0 bg-gradient-to-t from-slate-950 via-slate-950 to-transparent px-3 sm:px-6 pb-3 sm:pb-5 pt-2">
          <form
            onSubmit={handleSubmit}
            className="mx-auto max-w-3xl rounded-2xl border border-slate-800 bg-slate-900/90 px-3.5 py-2 shadow-xl focus-within:border-indigo-500/70 transition"
          >
            <div className="flex items-end gap-2">
              <textarea
                ref={textareaRef}
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                disabled={streaming}
                placeholder={`Ask ${workspaceName} anything...`}
                className="flex-1 min-h-9 max-h-36 resize-none bg-transparent py-2 text-sm leading-5 text-white placeholder-slate-500 focus:outline-none disabled:opacity-60"
              />

              {streaming ? (
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  aria-label="Stop generation"
                  className="shrink-0 inline-flex h-9 w-9 items-center justify-center rounded-xl bg-rose-600 text-white transition hover:bg-rose-500"
                  title="Stop generating"
                >
                  <span className="h-3 w-3 rounded-[2px] bg-white" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim()}
                  aria-label="Send message"
                  className="shrink-0 inline-flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
                  title="Send (Enter)"
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    className="h-4 w-4"
                    aria-hidden="true"
                  >
                    <path
                      d="M5 12h14m-6-6 6 6-6 6"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>
              )}
            </div>
          </form>

          <p className="mt-2 hidden sm:block text-center text-[11px] text-slate-600">
            Zentra answers strictly from indexed workspace documents. Verify
            important details with &ldquo;Show sources&rdquo;.
          </p>
        </div>
      </section>
    </div>
  );
}
