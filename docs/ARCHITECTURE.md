# Zentra — System Architecture & Engineering Design

This document outlines the technical architecture, data isolation model, RAG ingestion/retrieval pipeline, and security boundaries of **Zentra**.

---

## 1. High-Level Component Architecture

Zentra is structured as a separated full-stack TypeScript application sharing one PostgreSQL + `pgvector` database:

- **`frontend/` (React 19, Vite, Tailwind CSS v4):**
  - Token-authenticated SPA managing session state (`AuthContext`), workspace switching (`WorkspaceDashboard`), SSE streaming chat (`ChatPanel`), and PDF upload/progress monitoring (`DocumentManager`).
  - Automatic session/workspace synchronization on `401`/`403` responses, tab focus, and throttled visible-tab polling so RBAC membership updates propagate without manual page refreshes.
- **`backend/` (Node.js, Express 4, Zod, `pg`):**
  - Stateless REST + SSE API validated at the boundary with Zod schemas (`validateBody`, `validateParams`).
  - Layered architecture: `routes -> middleware (rate-limit / auth / RBAC) -> controllers -> services -> repositories -> PostgreSQL`.
  - Independent provider abstractions for **chat completion (LLM)** and **text embeddings**.
- **PostgreSQL 16 + `pgvector`:**
  - Stores multi-tenant relational entities alongside `vector(768)` embeddings indexed with HNSW (`vector_cosine_ops`).

---

## 2. Database Schema & Multi-Tenant Isolation

All tenant data is partitioned by `workspace_id` with foreign-key enforcement and cascade rules (`backend/src/db/migrations/`):

| Table | Key Columns | Tenant / Lifecycle Behavior |
| :--- | :--- | :--- |
| `users` | `id`, `email` (unique), `password_hash`, `name` | Self-service account deletion runs in an ACID transaction deleting owned workspaces first, then the user row. |
| `workspaces` | `id`, `name`, `slug` (unique), `created_by`, `is_default` | Signup creates a protected `is_default = TRUE` workspace. Additional workspaces can be deleted by their `owner`, cascading all workspace data. |
| `workspace_members` | `(workspace_id, user_id)` PK, `role` (`owner` \| `admin` \| `member`) | Checked server-side on every workspace route via `requireWorkspaceRole`. Deleting a workspace cascades memberships out automatically. |
| `documents` | `id`, `workspace_id`, `file_hash`, `status`, `total_chunks`, `indexed_chunks` | Unique `(workspace_id, file_hash)` prevents duplicate embeddings inside the same workspace while allowing separate workspaces to store independent copies. |
| `document_chunks` | `id`, `workspace_id`, `document_id`, `chunk_index`, `page_number`, `embedding_model`, `embedding vector(768)` | Indexed by `(workspace_id, document_id)` and HNSW cosine index `idx_document_chunks_embedding_hnsw`. |
| `conversations` | `id`, `workspace_id`, `user_id`, `title` | Scoped per workspace and user; cascades to `messages`. |
| `messages` | `id`, `conversation_id`, `workspace_id`, `role`, `content`, `citations` (JSONB) | Persists grounded assistant responses alongside clickable source metadata. |

### Why PostgreSQL + `pgvector` Over a Separate Vector Store?
Keeping vectors and relational tenant tables in the same PostgreSQL database enables:
- **Zero cross-database sync drift** when documents, workspaces, or users are deleted (`ON DELETE CASCADE`).
- **Single-query filtered similarity search** enforcing `workspace_id`, `status = 'ready'`, and `embedding_model` parity inside one ACID transaction boundary.

---

## 3. Document Ingestion Pipeline

1. **Upload & Validation (`uploadPdfMiddleware` + `document.service`):**
   - Accepts multipart PDF uploads into memory (`10 MB` max via `multer.memoryStorage()`).
   - Verifies `%PDF-` magic bytes on the raw buffer rather than trusting file extensions or client MIME headers.
   - Computes deterministic `SHA-256` hash (`file_hash`) to detect duplicate uploads per workspace before parsing.
2. **Page-Preserving Extraction:**
   - Extracts text page-by-page using `unpdf` so downstream chunks retain `page_number` metadata for citations.
3. **Overlapping Chunking:**
   - Splits each page into overlapping windows (`1100` characters, `180`-character overlap) to preserve sentence context across chunk boundaries.
4. **Asynchronous Resumable Embedding (`202 Accepted`):**
   - Returns immediately after creating the document record so large PDFs do not time out HTTP requests.
   - Tracks `indexed_chunks / total_chunks` in PostgreSQL and parses provider `429` retry-delay hints so intermittent rate limits pause and resume cleanly instead of discarding already-embedded chunks.

---

## 4. Retrieval & Grounded Generation Pipeline (RAG)

1. **Query Embedding:** Embeds the user's question using the configured `EMBEDDING_PROVIDER`.
2. **Vector Similarity Search:** Queries `document_chunks` filtered strictly by:
   - `workspace_id = $1` (tenant isolation)
   - `documents.status = 'ready'`
   - `embedding_model = <active_embed_model>` (prevents comparing incompatible vector spaces across providers)
   - Ranked by cosine similarity (`1 - (embedding <=> $query::vector)`), returning top-`K` results above `minScore`.
3. **Grounded Context Construction:**
   - If no chunks satisfy the threshold (for example, greetings or out-of-scope questions), no misleading `<source>` blocks or citations are attached.
   - Relevant chunks are wrapped in numbered `<source>` tags containing `filename` and `page_number`.
4. **Streaming & Citations (SSE):**
   - `POST /api/workspaces/:workspaceId/chat/stream` emits `citations`, incremental `token` deltas, and a final `done` event containing persisted message/conversation IDs.

---

## 5. Model Provider Abstraction & Vector Compatibility

`LLM_PROVIDER` (`ollama` | `gemini`) and `EMBEDDING_PROVIDER` (`ollama` | `gemini`) are configured independently in `backend/src/config/env.ts`:

- **Local Development (`ollama`):** Runs completely offline against `OLLAMA_BASE_URL` (`qwen2.5:3b` for chat, `nomic-embed-text` for embeddings).
- **Public Demo (`gemini`):** Runs server-side using `GEMINI_API_KEY` (`gemini-3.5-flash-lite` + `gemini-embedding-001` at 768 dimensions).

Because different embedding models produce incompatible geometric spaces even at identical `768` dimensions, `document_chunks.embedding_model` records which model generated each vector, and `POST /api/workspaces/:workspaceId/documents/:documentId/reindex` lets workspace admins/owners re-embed existing documents cleanly when switching embedding providers.

---

## 6. Security Controls

- **Authentication & Passwords:** `bcryptjs` hashing + HMAC-signed JWTs (`jsonwebtoken`), validated on startup (`env.ts` blocks placeholder `JWT_SECRET` prefixes in `production`).
- **RBAC Enforcement:**
  - `owner` can manage admins/members, upload/reindex/delete documents, and delete non-default workspaces.
  - `admin` can invite/remove `member` users (cannot remove self or other admins/owners) and manage documents.
  - `member` can view documents and query RAG chat only.
- **Abuse Protection:** `helmet` HTTP security headers, strict `CORS_ORIGIN` allowlisting, `1mb` JSON payload limit, parameterized SQL queries everywhere, and tiered `express-rate-limit` policies (`apiLimiter`: `300 / 15m`, `authLimiter`: `20 / 15m`, `aiLimiter`: `25 / 1m`).

---

## 7. Automated Testing & RAG Evaluation

- **API Integration & Unit Suite (`backend/npm test`):** Uses `node:test` + `supertest` across 24 tests verifying health degradation (`503`), malformed payloads (`400`), JWT gating (`401`), tenant isolation (`403`), RBAC hierarchy rules, default-workspace protection, transactional account deletion, PDF validation, chunker bounds, Gemini helper behavior, and `<source>` prompt assembly.
- **RAG Evaluation Harness (`backend/src/eval/runEval.ts`):** Provisions an isolated temporary workspace, ingests synthetic evaluation PDFs, validates factual recall, multi-document attribution, and out-of-scope refusal, and removes all synthetic evaluation data upon completion.
