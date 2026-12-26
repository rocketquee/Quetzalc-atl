-- Quetzalcoatl v2: Cloud sync for execution runs and usage timeseries indexes

CREATE TABLE IF NOT EXISTS execution_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_run_id text NOT NULL,
  kind text NOT NULL DEFAULT 'terminal',
  title text NOT NULL,
  command_or_target text NOT NULL,
  status text NOT NULL DEFAULT 'success',
  duration_ms integer NOT NULL DEFAULT 0,
  exit_code integer,
  output_summary text NOT NULL DEFAULT '',
  started_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS execution_runs_ws_client_run_idx
  ON execution_runs (workspace_id, client_run_id);

CREATE INDEX IF NOT EXISTS execution_runs_ws_started_idx
  ON execution_runs (workspace_id, started_at DESC);

CREATE INDEX IF NOT EXISTS usage_ledger_ws_created_idx
  ON usage_ledger (workspace_id, created_at DESC);
