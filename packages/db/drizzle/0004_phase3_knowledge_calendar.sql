-- Quetzalcoatl Phase 3: pgvector context indexes, collaborative research metadata, and optional Google Calendar skill
ALTER TABLE research_entries
  ADD COLUMN IF NOT EXISTS linked_changeset_ref text,
  ADD COLUMN IF NOT EXISTS linked_decision_code text,
  ADD COLUMN IF NOT EXISTS tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS research_entries_workspace_kind_idx
  ON research_entries (workspace_id, kind);

CREATE INDEX IF NOT EXISTS context_chunks_workspace_idx
  ON context_chunks (workspace_id);

CREATE INDEX IF NOT EXISTS context_chunks_workspace_source_idx
  ON context_chunks (workspace_id, source_path);

CREATE TABLE IF NOT EXISTS calendar_integrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  calendar_id text NOT NULL DEFAULT 'primary',
  scope text NOT NULL DEFAULT 'https://www.googleapis.com/auth/calendar.events',
  encrypted_token_json jsonb,
  last_synced_at timestamptz,
  last_sync_status text NOT NULL DEFAULT 'idle',
  last_sync_error text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS calendar_integrations_ws_user_idx
  ON calendar_integrations (workspace_id, user_id);
