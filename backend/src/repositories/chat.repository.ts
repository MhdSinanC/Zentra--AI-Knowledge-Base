import { pool } from '../db/pool';
import { Citation } from '../utils/ragPrompt';

export interface ConversationSummary {
  id: string;
  workspaceId: string;
  userId: string;
  title: string;
  createdAt: string;
}

export interface StoredMessage {
  id: string;
  conversationId: string;
  workspaceId: string;
  role: 'user' | 'assistant';
  content: string;
  citations: Citation[];
  createdAt: string;
}

interface ConversationRow {
  id: string;
  workspace_id: string;
  user_id: string;
  title: string;
  created_at: Date;
}

interface MessageRow {
  id: string;
  conversation_id: string;
  workspace_id: string;
  role: 'user' | 'assistant';
  content: string;
  citations: Citation[];
  created_at: Date;
}

function mapConversation(row: ConversationRow): ConversationSummary {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    userId: row.user_id,
    title: row.title,
    createdAt: row.created_at.toISOString(),
  };
}

function mapMessage(row: MessageRow): StoredMessage {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    workspaceId: row.workspace_id,
    role: row.role,
    content: row.content,
    citations: Array.isArray(row.citations) ? row.citations : [],
    createdAt: row.created_at.toISOString(),
  };
}

/**
 * Lists conversations owned by a user within a specific workspace.
 */
export async function listConversations(
  workspaceId: string,
  userId: string,
): Promise<ConversationSummary[]> {
  const result = await pool.query<ConversationRow>(
    `SELECT id, workspace_id, user_id, title, created_at
     FROM conversations
     WHERE workspace_id = $1 AND user_id = $2
     ORDER BY created_at DESC`,
    [workspaceId, userId],
  );
  return result.rows.map(mapConversation);
}

/**
 * Verifies a conversation exists and belongs to the user and workspace.
 */
export async function findConversationById(
  workspaceId: string,
  userId: string,
  conversationId: string,
): Promise<ConversationSummary | null> {
  const result = await pool.query<ConversationRow>(
    `SELECT id, workspace_id, user_id, title, created_at
     FROM conversations
     WHERE id = $1 AND workspace_id = $2 AND user_id = $3`,
    [conversationId, workspaceId, userId],
  );
  const row = result.rows[0];
  return row ? mapConversation(row) : null;
}

/**
 * Lists all messages in a conversation in chronological order.
 */
export async function listConversationMessages(
  workspaceId: string,
  conversationId: string,
): Promise<StoredMessage[]> {
  const result = await pool.query<MessageRow>(
    `SELECT id, conversation_id, workspace_id, role, content, citations, created_at
     FROM messages
     WHERE conversation_id = $1 AND workspace_id = $2
     ORDER BY created_at ASC`,
    [conversationId, workspaceId],
  );
  return result.rows.map(mapMessage);
}

/**
 * Fetches the last N messages in chronological order for prompt history.
 */
export async function getRecentHistory(
  workspaceId: string,
  conversationId: string,
  limit: number,
): Promise<Array<{ role: 'user' | 'assistant'; content: string }>> {
  const result = await pool.query<{
    role: 'user' | 'assistant';
    content: string;
  }>(
    `SELECT role, content
     FROM (
       SELECT role, content, created_at
       FROM messages
       WHERE conversation_id = $1 AND workspace_id = $2
       ORDER BY created_at DESC
       LIMIT $3
     ) recent
     ORDER BY created_at ASC`,
    [conversationId, workspaceId, limit],
  );
  return result.rows;
}

/**
 * Persists a user question and assistant answer (creating a conversation if needed).
 */
export async function saveChatTurn(params: {
  workspaceId: string;
  userId: string;
  conversationId?: string;
  title: string;
  userContent: string;
  assistantContent: string;
  citations: Citation[];
}): Promise<{
  conversationId: string;
  userMessage: StoredMessage;
  assistantMessage: StoredMessage;
}> {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    let conversationId = params.conversationId;
    if (!conversationId) {
      const convResult = await client.query<{ id: string }>(
        `INSERT INTO conversations (workspace_id, user_id, title)
         VALUES ($1, $2, $3)
         RETURNING id`,
        [params.workspaceId, params.userId, params.title],
      );
      conversationId = convResult.rows[0].id;
    }

    const userMsgResult = await client.query<MessageRow>(
      `INSERT INTO messages (conversation_id, workspace_id, role, content, citations)
       VALUES ($1, $2, 'user', $3, '[]'::jsonb)
       RETURNING id, conversation_id, workspace_id, role, content, citations, created_at`,
      [conversationId, params.workspaceId, params.userContent],
    );

    const assistantMsgResult = await client.query<MessageRow>(
      `INSERT INTO messages (conversation_id, workspace_id, role, content, citations)
       VALUES ($1, $2, 'assistant', $3, $4::jsonb)
       RETURNING id, conversation_id, workspace_id, role, content, citations, created_at`,
      [
        conversationId,
        params.workspaceId,
        params.assistantContent,
        JSON.stringify(params.citations),
      ],
    );

    await client.query('COMMIT');

    return {
      conversationId,
      userMessage: mapMessage(userMsgResult.rows[0]),
      assistantMessage: mapMessage(assistantMsgResult.rows[0]),
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Deletes a conversation owned by a user inside a workspace.
 */
export async function deleteConversation(
  workspaceId: string,
  userId: string,
  conversationId: string,
): Promise<boolean> {
  const result = await pool.query<{ id: string }>(
    `DELETE FROM conversations
     WHERE id = $1 AND workspace_id = $2 AND user_id = $3
     RETURNING id`,
    [conversationId, workspaceId, userId],
  );
  return result.rows.length > 0;
}
