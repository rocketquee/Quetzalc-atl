-- Quetzalcoatl: Incremental OAuth and external token integrations (AES-256-GCM envelopes)

CREATE TABLE IF NOT EXISTS user_integrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('google_workspace', 'github', 'notion', 'slack')),
  status text NOT NULL DEFAULT 'connected' CHECK (status IN ('connected', 'revoked', 'error')),
  scopes text[] NOT NULL DEFAULT ARRAY[]::text[],
  encrypted_access_token jsonb,
  encrypted_refresh_token jsonb,
  token_expires_at timestamptz,
  account_label text,
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS user_integrations_ws_user_provider_idx
  ON user_integrations (workspace_id, user_id, provider);
