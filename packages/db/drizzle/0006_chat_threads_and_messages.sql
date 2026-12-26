-- Quetzalcoatl: Persistent Master (workspace-shared) and Personal (user-private) AI chats

CREATE TABLE IF NOT EXISTS chat_threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  scope text NOT NULL DEFAULT 'personal' CHECK (scope IN ('master', 'personal')),
  owner_user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  title text NOT NULL,
  provider text NOT NULL DEFAULT 'openrouter',
  model text NOT NULL DEFAULT 'openai/gpt-4o-mini',
  system_prompt text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS chat_threads_ws_master_unique_idx
  ON chat_threads (workspace_id)
  WHERE scope = 'master';

CREATE INDEX IF NOT EXISTS chat_threads_ws_scope_owner_idx
  ON chat_threads (workspace_id, scope, owner_user_id);

CREATE TABLE IF NOT EXISTS chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id uuid NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
  author_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  role text NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  content text NOT NULL,
  provider text,
  model text,
  tokens_in integer NOT NULL DEFAULT 0,
  tokens_out integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS chat_messages_thread_created_idx
  ON chat_messages (thread_id, created_at);
