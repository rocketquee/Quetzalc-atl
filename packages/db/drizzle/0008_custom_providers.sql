-- Migration 0008: Custom BYOK Providers (OpenAI-compatible / Gemini / Anthropic / Ollama)
-- Stores encrypted API keys via EnvelopeCipher (AES-256-GCM), capabilities metadata,
-- routing priority, sanitized extra headers, and cached discovered models.

CREATE TABLE IF NOT EXISTS custom_providers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  owner_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  scope text NOT NULL DEFAULT 'personal',
  provider_id text NOT NULL,
  name text NOT NULL,
  protocol text NOT NULL DEFAULT 'openai-compatible',
  base_url text NOT NULL,
  default_model text NOT NULL,
  requires_api_key boolean NOT NULL DEFAULT true,
  masked_preview text,
  envelope_json jsonb,
  extra_headers_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  capabilities_json jsonb NOT NULL DEFAULT '{"supportsStreaming":true,"supportsVision":false,"supportsTools":true,"supportsReasoning":false}'::jsonb,
  priority integer NOT NULL DEFAULT 100,
  cached_models_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS custom_providers_ws_provider_id_idx
  ON custom_providers (workspace_id, provider_id);

CREATE INDEX IF NOT EXISTS custom_providers_ws_idx
  ON custom_providers (workspace_id);

ALTER TABLE workspaces
  ALTER COLUMN allowed_providers
  SET DEFAULT '["openai","nvidia","gemini","anthropic","groq","openrouter","deepseek","xai","mistral","perplexity","ollama","lmstudio"]'::jsonb;
