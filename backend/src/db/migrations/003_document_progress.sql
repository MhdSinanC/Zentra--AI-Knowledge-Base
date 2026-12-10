-- Track total and indexed chunk counts for async background indexing progress
ALTER TABLE documents
  ADD COLUMN IF NOT EXISTS total_chunks INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS indexed_chunks INTEGER NOT NULL DEFAULT 0;
