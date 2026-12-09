-- Store extracted per-page text JSONB so Milestone 6 chunking works without relying on ephemeral local disk
ALTER TABLE documents
  ADD COLUMN IF NOT EXISTS extracted_pages JSONB NOT NULL DEFAULT '[]'::jsonb;
