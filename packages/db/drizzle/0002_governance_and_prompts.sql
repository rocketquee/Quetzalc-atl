-- Quetzalcoatl governance warnings, ADRs (decisions), and Prompt Studio history
CREATE TABLE IF NOT EXISTS warnings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  severity text NOT NULL DEFAULT 'warning',
  category text NOT NULL DEFAULT 'protected_path',
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'open',
  affected_files jsonb NOT NULL DEFAULT '[]'::jsonb,
  changeset_id text,
  reviewed_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS warnings_workspace_status_idx
  ON warnings (workspace_id, status);

CREATE INDEX IF NOT EXISTS warnings_workspace_created_idx
  ON warnings (workspace_id, created_at);

CREATE TABLE IF NOT EXISTS decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  code text NOT NULL,
  title text NOT NULL,
  summary text NOT NULL,
  impact text NOT NULL DEFAULT 'medium',
  status text NOT NULL DEFAULT 'proposed',
  affected_files jsonb NOT NULL DEFAULT '[]'::jsonb,
  changeset_id text,
  pr_url text,
  author_user_id uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS decisions_workspace_code_idx
  ON decisions (workspace_id, code);

CREATE INDEX IF NOT EXISTS decisions_workspace_created_idx
  ON decisions (workspace_id, created_at);

CREATE TABLE IF NOT EXISTS prompt_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  brief text NOT NULL,
  task_type text NOT NULL,
  target_ai text NOT NULL,
  context_version_id text NOT NULL,
  attachments jsonb NOT NULL DEFAULT '[]'::jsonb,
  generated_prompt text NOT NULL,
  engine text NOT NULL DEFAULT 'deterministic_template',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS prompt_history_workspace_user_created_idx
  ON prompt_history (workspace_id, user_id, created_at);
