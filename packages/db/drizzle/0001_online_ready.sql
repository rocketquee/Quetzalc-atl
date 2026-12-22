-- Quetzalcoatl online-ready schema additions and production indexes
CREATE TABLE IF NOT EXISTS oauth_pkce_states (
  state text PRIMARY KEY,
  provider text NOT NULL,
  code_challenge text,
  redirect_uri text NOT NULL,
  email text,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS oauth_pkce_states_expires_at_idx
  ON oauth_pkce_states (expires_at);

CREATE INDEX IF NOT EXISTS sessions_user_id_idx
  ON sessions (user_id);

CREATE INDEX IF NOT EXISTS provider_keys_workspace_provider_idx
  ON provider_keys (workspace_id, provider);

CREATE INDEX IF NOT EXISTS kanban_tasks_workspace_column_idx
  ON kanban_tasks (workspace_id, "column");

CREATE INDEX IF NOT EXISTS invitation_codes_workspace_id_idx
  ON invitation_codes (workspace_id);

CREATE INDEX IF NOT EXISTS context_versions_workspace_active_idx
  ON context_versions (workspace_id, is_active);
