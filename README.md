# Zentra — Multi-Tenant AI Knowledge Base Platform (RAG)

A production-oriented, multi-tenant Retrieval-Augmented Generation (RAG) platform where organizations can upload internal PDF documents, ask questions in natural language, and receive grounded answers with source citations.

## Architecture Overview

- **Frontend (`frontend/`):** React, TypeScript, Vite, Tailwind CSS
- **Backend (`backend/`):** Node.js, Express, TypeScript, Zod
- **Database:** PostgreSQL with `pgvector` (relational multi-tenant data + vector similarity search)
- **AI Providers (Swappable via environment config):**
  - **Local Development:** Ollama (`qwen2.5:3b` for chat + `nomic-embed-text` for embeddings)
  - **Public Demo:** Google Gemini API free tier (`gemini-2.5-flash` + `gemini-embedding-001`)

## Local Prerequisites

- Node.js (v20+)
- Git
- Docker Desktop (for local PostgreSQL + `pgvector`)
- Ollama (for local LLM & embedding inference)

## Local Setup (Milestone 1)

1. Copy `.env.example` to `.env` (once backend setup begins).
2. Start PostgreSQL + `pgvector`:
   ```bash
   docker compose up -d
   ```
3. Pull local Ollama models:
   ```bash
   ollama pull nomic-embed-text
   ollama pull qwen2.5:3b
   ```

> **Note on Public Demo Mode:** When using a free-tier hosted AI API for a public portfolio demo, do not upload confidential or sensitive documents, as free-tier providers may log requests for service improvement.
