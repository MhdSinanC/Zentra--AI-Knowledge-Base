# Zentra — Multi-Tenant AI Knowledge Base Platform (RAG)

Zentra is a production-oriented, multi-tenant **Retrieval-Augmented Generation (RAG)** platform where teams upload internal PDF documents, isolate data per workspace with role-based access control, and ask natural-language questions answered with grounded context and clickable page-level source citations.

> Built with **React + TypeScript + Tailwind CSS**, **Node.js + Express + Zod**, **PostgreSQL + pgvector**, and a **provider-agnostic AI layer** supporting **Ollama** (100% local, zero API cost) and **Google Gemini** (hosted free tier for public demos).

---

## Key Features

- **Multi-Tenant Workspaces & RBAC:**
  - Strict tenant isolation keyed by `workspace_id` across every document, chunk, vector query, and conversation.
  - Three roles (`owner`, `admin`, `member`) enforced server-side:
    - `owner`: manage workspace lifecycle (delete non-default workspaces), manage admins/members, manage documents, chat.
    - `admin`: manage non-admin members, upload/reindex/delete documents, chat.
    - `member`: read-only access to documents and AI chat.
  - Self-service account deletion (`DELETE /api/auth/me`) inside a PostgreSQL transaction that cleanly removes owned workspaces, memberships, documents, embeddings, and chat history.
  - Automatic frontend workspace sync on `403`/`401`, tab focus, and gentle visible-tab polling so membership additions/removals reflect without hard refreshes.
- **Resilient PDF Ingestion Pipeline:**
  - Server-side `%PDF-` magic-byte verification (beyond filename/MIME checks), 10 MB upload limit (`multer.memoryStorage()`), and `SHA-256` per-workspace deduplication.
  - Page-aware text extraction (`unpdf`) preserving page numbers for accurate citations.
  - Overlapping text chunking (`1100` chars / `180` overlap) and **resumable async background indexing** (`202 Accepted` + progress polling) with `429` retry-delay handling for API rate limits.
- **Vector Search & Grounded RAG Chat:**
  - 768-dimensional embeddings indexed with **pgvector HNSW** (`vector_cosine_ops`) and filtered by `workspace_id` and active `embedding_model`.
  - **Server-Sent Events (SSE)** token streaming in a responsive full-screen chat UI, expandable source citations (`filename`, page number, similarity score, excerpt), and strict system-prompt + threshold guards so off-topic/conversational messages don't hallucinate citations.
- **Security, Testing & AI Evaluation:**
  - `helmet`, parameterized SQL (`pg`), `bcryptjs` password hashing, JWT Bearer auth, Zod schema validation, tiered `express-rate-limit` (`apiLimiter`, `authLimiter`, `aiLimiter`).
  - Automated backend integration & unit tests (`node:test` + `supertest`) and a built-in **RAG evaluation harness** (`npm run eval`) measuring retrieval recall, factual grounding, and hallucination refusal.

---

## System Architecture

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                         React + Vite + Tailwind                         │
│   AuthForm (Login/Register) ──► WorkspaceDashboard                      │
│   ChatPanel (SSE stream)  │  DocumentManager (poll)  │  Team & Profile  │
└────────────────────────────────────┬────────────────────────────────────┘
                                     │ HTTPS / JSON + SSE (JWT Bearer)
                                     ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                      Express + TypeScript + Zod API                     │
│  Rate Limiters ──► requireAuth (JWT) ──► requireWorkspaceRole (RBAC)    │
│                                                                         │
│  ┌──────────────────────┐   ┌────────────────────────────────────────┐  │
│  │  Ingestion Pipeline  │   │             RAG Pipeline               │  │
│  │  Magic-byte + SHA256 │   │  Embed query ─► pgvector top-K search  │  │
│  │  unpdf page extract  │   │  Threshold filter ─► <source> prompt   │  │
│  │  Chunker + Embedder  │   │  Streamed LLM response + citations     │  │
│  └──────────┬───────────┘   └───────────────────┬────────────────────┘  │
└─────────────┼───────────────────────────────────┼───────────────────────┘
              │                                   │
              ▼                                   ▼
┌───────────────────────────┐       ┌─────────────────────────────────────┐
│   PostgreSQL + pgvector   │       │   Swappable AI Provider Layer       │
│  users, workspaces,       │       │  LLM_PROVIDER / EMBEDDING_PROVIDER  │
│  workspace_members,       │       │                                     │
│  documents,               │       │  Local:  Ollama (qwen2.5:3b +       │
│  document_chunks (HNSW),  │       │          nomic-embed-text)          │
│  conversations, messages  │       │  Cloud:  Google Gemini API          │
└───────────────────────────┘       └─────────────────────────────────────┘
```

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | React 19, TypeScript, Vite, Tailwind CSS v4 |
| **Backend** | Node.js 20+, Express 4, TypeScript, Zod |
| **Database & Vectors** | PostgreSQL 16 + `pgvector` (`vector(768)` + HNSW cosine index) |
| **PDF Parsing** | `unpdf`, `multer` (in-memory buffer validation) |
| **Local AI (Offline/Free)** | Ollama (`qwen2.5:3b` chat + `nomic-embed-text` embeddings) |
| **Hosted AI (Public Demo)** | Google Gemini API (`gemini-3.5-flash-lite` + `gemini-embedding-001`) |
| **Testing & Evals** | `node:test`, `supertest`, custom RAG evaluation runner (`src/eval/runEval.ts`) |
| **Containers & Deploy** | Docker Compose (local Postgres), Dockerfiles, Neon + Render + Vercel |

---

## Run Locally on Your Machine (100% Free with Ollama)

Follow these steps to clone and run Zentra completely locally on your PC—no paid API keys or cloud accounts required.

### 1. Prerequisites

Install these tools first:
- **Node.js 20+** and `npm`
- **Git**
- **Docker Desktop** *(for PostgreSQL + `pgvector`)* — alternatively, a local PostgreSQL 16 installation with the `pgvector` extension enabled
- **Ollama** — download from [ollama.com](https://ollama.com)

### 2. Clone the Repository & Pull Local AI Models

```bash
git clone <your-github-repo-url>
cd "Zentra — Multi-Tenant RAG Knowledge Base Agent"
```

Pull the local chat and embedding models in Ollama:

```bash
ollama pull nomic-embed-text
ollama pull qwen2.5:3b
```

Verify Ollama is running locally (default port `11434`):

```bash
ollama list
```

### 3. Configure Environment Variables

Copy the root `.env.example` to `.env`:

```bash
cp .env.example .env
```

*(On Windows PowerShell: `Copy-Item .env.example .env`)*

The defaults in `.env.example` are already configured for local Ollama development:

```env
DATABASE_URL=postgresql://zentra:zentra_dev_password@localhost:5432/zentra
PORT=4000
NODE_ENV=development
CORS_ORIGIN=http://localhost:5173
JWT_SECRET=change_me_to_a_long_random_secret_at_least_32_chars

LLM_PROVIDER=ollama
EMBEDDING_PROVIDER=ollama
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_CHAT_MODEL=qwen2.5:3b
OLLAMA_EMBED_MODEL=nomic-embed-text
EMBEDDING_DIMENSIONS=768
```

*(Recommended: replace `JWT_SECRET` with any random string of at least 32 characters.)*

Make sure `frontend/.env.example` stays empty for `VITE_API_URL` locally (or do not create `frontend/.env` locally), because Vite's dev proxy forwards `/api/*` requests directly to `http://localhost:4000`.

### 4. Start PostgreSQL + pgvector with Docker

Make sure **Docker Desktop** is open and running, then start the database container:

```bash
docker compose up -d
```

This starts `zentra-postgres` (`pgvector/pgvector:pg16`) on port `5432` with persistent volume `zentra_pgdata`.

### 5. Install Dependencies & Run Database Migrations

```bash
# Backend dependencies + migrations
cd backend
npm install
npm run db:migrate

# Frontend dependencies
cd ../frontend
npm install
```

*(Note on Windows PowerShell: if `npm` fails with an ExecutionPolicy script error, use `npm.cmd` instead of `npm`.)*

### 6. Start the Backend and Frontend

Open **two terminals**:

**Terminal 1 — Backend API (`http://localhost:4000`):**
```bash
cd backend
npm run dev
```

**Terminal 2 — Frontend UI (`http://localhost:5173`):**
```bash
cd frontend
npm run dev
```

Open **[http://localhost:5173](http://localhost:5173)** in your browser:
1. Register a new account (this automatically creates your protected default workspace).
2. Go to **Documents** and upload any text-based PDF (up to 10 MB).
3. Wait a few seconds while chunks embed locally via Ollama.
4. Go to **Chat**, ask questions about your PDF, and expand **Sources** under an answer to inspect the cited page and excerpt!

---

## Swapping AI Providers (Ollama vs. Gemini)

`LLM_PROVIDER` and `EMBEDDING_PROVIDER` are configured independently in `.env`:

- **Local Mode (`ollama`):** Runs offline on your machine via `OLLAMA_BASE_URL`.
- **Hosted / Public Demo Mode (`gemini`):** Uses Google Gemini API server-side (`GEMINI_API_KEY`, never exposed to React).

To try **Gemini** locally:
1. Set `LLM_PROVIDER=gemini`, `EMBEDDING_PROVIDER=gemini`, and add a valid `GEMINI_API_KEY` in `.env`.
2. Restart the backend server.
3. **Important — Vector Compatibility:** Embeddings from `nomic-embed-text` and `gemini-embedding-001` are **not** in the same mathematical vector space, even when both have 768 dimensions. Zentra enforces an `embedding_model` parity filter during retrieval and exposes a **Re-index** button on each document in the UI whenever the active embedding model changes.

---

## Public Deployment Architecture (Free-Tier Stack)

Ollama requires local CPU/GPU inference and cannot run on typical free web hosting tiers. For a live public portfolio demo, Zentra uses:

1. **Database — [Neon](https://neon.tech) (PostgreSQL + `pgvector`):**
   - Run `CREATE EXTENSION IF NOT EXISTS vector;` once, then run backend migrations (`npm run db:migrate`) against your Neon `DATABASE_URL`.
2. **Backend API — [Render](https://render.com) (Node Web Service, Root Directory: `backend`):**
   - Build Command: `npm install && npm run build`
   - Start Command: `npm start`
   - Env vars: `NODE_ENV=production`, `DATABASE_URL`, strong random `JWT_SECRET` (cannot start with `change_me_` or `dev_only_`), `CORS_ORIGIN=https://<your-vercel-domain>`, `LLM_PROVIDER=gemini`, `EMBEDDING_PROVIDER=gemini`, `GEMINI_API_KEY`, `GEMINI_CHAT_MODEL=gemini-3.5-flash-lite`, `GEMINI_EMBED_MODEL=gemini-embedding-001`, `EMBEDDING_DIMENSIONS=768`.
3. **Frontend — [Vercel](https://vercel.com) (Root Directory: `frontend`):**
   - Env var: `VITE_API_URL=https://<your-render-service>.onrender.com`

*(Alternative: containerize locally or on any Docker host using [`backend/Dockerfile`](backend/Dockerfile) and [`frontend/Dockerfile`](frontend/Dockerfile).)*

---

## Testing & AI Evaluation

### 1. Backend Integration, Security & Unit Tests

```bash
cd backend
npm test
```

Runs 24 automated tests (`tsx --test src/tests/*.test.ts`) covering health checks, JWT validation, malformed payload handling, multi-tenant isolation (`403 FORBIDDEN`), RBAC guards (`member` upload restrictions, self-removal prevention, admin boundaries, workspace/account deletion), chunking bounds, PDF magic-byte verification, Gemini helper normalization/retry parsing, and prompt `<source>` citation construction.

### 2. RAG Pipeline Evaluation

Requires PostgreSQL + `pgvector` running and migrated, plus your configured AI provider (Ollama or Gemini):

```bash
cd backend
npm run eval
```

[`backend/src/eval/runEval.ts`](backend/src/eval/runEval.ts) ingests synthetic PDFs into an isolated temporary workspace, runs retrieval + generation test cases across factual recall, multi-document attribution, and out-of-scope refusal, and cleans up all evaluation data afterward.

---

## API Endpoint Overview

| Group | Endpoints | Notes |
| :--- | :--- | :--- |
| **Health** | `GET /api/health` | Checks Postgres + `pgvector` + active provider names |
| **Auth** | `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout`, `DELETE /api/auth/me` | JWT auth + atomic account & owned-workspace deletion |
| **Workspaces** | `GET /api/workspaces`, `POST /api/workspaces`, `DELETE /api/workspaces/:workspaceId` | Signup default workspace is protected from deletion |
| **Members** | `GET / POST /api/workspaces/:workspaceId/members`, `DELETE /api/workspaces/:workspaceId/members/:userId` | Role-enforced RBAC (`owner` > `admin` > `member`) |
| **Documents** | `GET / POST /api/workspaces/:workspaceId/documents`, `GET / DELETE /:documentId`, `POST /:documentId/reindex` | `202` async background chunk embedding + progress tracking |
| **Search & Chat** | `POST /api/workspaces/:workspaceId/search`, `POST /chat`, `POST /chat/stream`, `GET / DELETE /chat/conversations...` | Cosine similarity search + SSE streaming RAG chat |

---

## Engineering Decisions & Known Limitations

- **Why PostgreSQL + `pgvector` instead of a dedicated vector DB?** Keeps relational multi-tenant tables (`workspaces`, `workspace_members`, `documents`) and vector embeddings (`document_chunks`) in the same ACID database so every vector query enforces `WHERE workspace_id = $1` with zero cross-system sync lag.
- **Why validate PDFs by `%PDF-` magic bytes + SHA-256?** File extensions and browser MIME types are user-spoofable. Magic-byte checking ensures real PDF headers before parsing, and SHA-256 prevents duplicate re-embedding of identical files within the same workspace.
- **Current Production Limitations (Next Improvements):**
  - Background document indexing currently runs inside the Node.js process (`setImmediate` / resumable loop) rather than a separate durable worker queue (e.g., BullMQ + Redis), so a server restart interrupts an active indexing job (recoverable via **Re-index**).
  - PDF extraction handles digital text PDFs; scanned image-only PDFs would require an OCR preprocessing stage.
  - Retrieval uses dense cosine similarity (`pgvector` HNSW); adding hybrid BM25 + dense search and a cross-encoder reranker would further boost precision on exact IDs/acronyms.

---

## Further Reading

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — System design, database schema, RAG ingestion/retrieval pipeline, and security model.
