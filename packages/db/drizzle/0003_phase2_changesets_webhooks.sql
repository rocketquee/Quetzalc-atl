-- Quetzalcoatl Phase 2: ChangeSets metadata, GitHub App webhooks idempotency, and audit indexes
ALTER TABLE changesets
  ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS repo_full_name text,
  ADD COLUMN IF NOT EXISTS installation_id text,
  ADD COLUMN IF NOT EXISTS pr_url text,
  ADD COLUMN IF NOT EXISTS files_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS diff_content text NOT NULL DEFAULT '';

ALTER TABLE changesets
  ALTER COLUMN status SET DEFAULT 'DRAFT';

CREATE TABLE IF NOT EXISTS webhook_deliveries (
  delivery_id text PRIMARY KEY,
  event text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS changesets_workspace_status_idx
  ON changesets (workspace_id, status);

CREATE INDEX IF NOT EXISTS changesets_repo_pr_idx
  ON changesets (repo_full_name, pr_number);

CREATE INDEX IF NOT EXISTS audit_reports_changeset_created_idx
  ON audit_reports (changeset_id, created_at);

CREATE INDEX IF NOT EXISTS approval_events_changeset_created_idx
  ON approval_events (changeset_id, created_at);
