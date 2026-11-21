-- Client apps (platform) and Core sessions (identity). Neither holds personal data:
-- a session belongs to an account, not to a profile, so there is no profile RLS here.

CREATE TABLE client_app (
  key                 text        PRIMARY KEY,
  name                text        NOT NULL,
  firebase_project_id text        NOT NULL,
  scopes              text[]      NOT NULL DEFAULT '{}',
  -- on_first_sign_in: the first exchange creates the account (makhdoum app).
  -- provisioned: only accounts synced from Church Admin may sign in.
  account_creation    text        NOT NULL CHECK (account_creation IN ('on_first_sign_in', 'provisioned')),
  created_at          timestamptz NOT NULL DEFAULT now()
);

-- The two apps of the design. Firebase project ids are the emulator's "demo-" projects;
-- each server sets its real ids (see README, "Client apps").
INSERT INTO client_app (key, name, firebase_project_id, scopes, account_creation) VALUES
  ('makhdoum-app', 'Makhdoum app', 'demo-makhdoum', '{profiles,notebook}', 'on_first_sign_in'),
  ('church-admin', 'Church Admin', 'demo-church-admin', '{profiles,notebook,supervision}', 'provisioned');

CREATE TABLE session (
  id                uuid        PRIMARY KEY DEFAULT uuidv7(),
  account_id        uuid        NOT NULL REFERENCES account (id) ON DELETE CASCADE,
  client_app_key    text        NOT NULL REFERENCES client_app (key),
  created_at        timestamptz NOT NULL DEFAULT now(),
  last_refreshed_at timestamptz NOT NULL DEFAULT now(),
  revoked_at        timestamptz,
  revoked_reason    text
);
CREATE INDEX session_account_id_idx ON session (account_id);

-- Only the SHA-256 of a refresh token is stored. Each one is used once.
CREATE TABLE refresh_token (
  id         uuid        PRIMARY KEY DEFAULT uuidv7(),
  session_id uuid        NOT NULL REFERENCES session (id) ON DELETE CASCADE,
  token_hash text        NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT refresh_token_token_hash_key UNIQUE (token_hash)
);
CREATE INDEX refresh_token_session_id_idx ON refresh_token (session_id);
