-- Mark the user's signup workspace as protected default so it cannot be deleted
ALTER TABLE workspaces
  ADD COLUMN IF NOT EXISTS is_default BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE workspaces w
SET is_default = TRUE
FROM (
  SELECT DISTINCT ON (created_by) id
  FROM workspaces
  ORDER BY created_by, created_at ASC
) first_ws
WHERE w.id = first_ws.id
  AND NOT EXISTS (
    SELECT 1
    FROM workspaces w2
    WHERE w2.created_by = w.created_by
      AND w2.is_default = TRUE
  );
