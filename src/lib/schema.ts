export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  email_lower text NOT NULL UNIQUE,
  name text,
  image text,
  github_login text,
  is_owner boolean NOT NULL DEFAULT false,
  killed boolean NOT NULL DEFAULT false,
  killed_at timestamptz,
  resend_key_ct text,
  resend_key_iv text,
  resend_key_tag text,
  resend_key_last4 text,
  resend_key_scope text,
  resend_key_added_at timestamptz,
  sender_from text NOT NULL DEFAULT 'Postbox <onboarding@resend.dev>',
  obsidian_url text,
  obsidian_enabled boolean NOT NULL DEFAULT false,
  obsidian_tool text,
  obsidian_path_param text,
  obsidian_content_param text,
  obsidian_path text NOT NULL DEFAULT '10 Meta/Postbox Outbox.md',
  created_at timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz
);

CREATE TABLE IF NOT EXISTS oauth_accounts (
  provider text NOT NULL,
  provider_account_id text NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, provider_account_id)
);

CREATE TABLE IF NOT EXISTS allowlist (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, email)
);

CREATE TABLE IF NOT EXISTS api_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  prefix text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
CREATE INDEX IF NOT EXISTS api_tokens_user_idx ON api_tokens (user_id);

CREATE TABLE IF NOT EXISTS outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient text NOT NULL,
  subject text NOT NULL,
  body text NOT NULL DEFAULT '',
  html text,
  body_chars integer NOT NULL DEFAULT 0,
  status text NOT NULL CHECK (status IN ('pending', 'sent', 'failed', 'draft')),
  error text,
  resend_id text,
  idempotency_key text NOT NULL,
  provider_key text NOT NULL,
  client_name text NOT NULL,
  token_id uuid REFERENCES api_tokens(id) ON DELETE SET NULL,
  source text NOT NULL DEFAULT 'mcp',
  stamp_day text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  obsidian_status text,
  UNIQUE (user_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS outbox_user_created_idx ON outbox (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS outbox_user_stamp_idx ON outbox (user_id, stamp_day, status);

-- Existing databases: add stored bodies and allow draft rows.
ALTER TABLE outbox ADD COLUMN IF NOT EXISTS body text NOT NULL DEFAULT '';
ALTER TABLE outbox ADD COLUMN IF NOT EXISTS html text;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'outbox_status_check'
      AND conrelid = 'outbox'::regclass
      AND pg_get_constraintdef(oid) LIKE '%draft%'
  ) THEN
    ALTER TABLE outbox DROP CONSTRAINT IF EXISTS outbox_status_check;
    ALTER TABLE outbox ADD CONSTRAINT outbox_status_check CHECK (status IN ('pending', 'sent', 'failed', 'draft'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS mcp_activity (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_id uuid,
  client_name text NOT NULL DEFAULT '',
  tool text NOT NULL,
  result text NOT NULL CHECK (result IN ('ok', 'rejected', 'failed')),
  detail text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mcp_activity_user_idx ON mcp_activity (user_id, id DESC);

CREATE TABLE IF NOT EXISTS audit_log (
  id bigserial PRIMARY KEY,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  actor_type text NOT NULL,
  actor_id text,
  action text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip_hash text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_log_user_idx ON audit_log (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_log_action_idx ON audit_log (action, created_at DESC);

CREATE TABLE IF NOT EXISTS rate_limits (
  key text PRIMARY KEY,
  window_start timestamptz NOT NULL,
  count integer NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS rate_limits_expires_idx ON rate_limits (expires_at);
`;
