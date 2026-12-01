-- S-106: the dashboard's own users (owner, 1 December 2026: "the system's admin, not Church
-- Admin's; users on the server with a password"). A system admin is an account with an email and
-- a password; he sees every church. The first owner is invited by a command on the server, and
-- only an owner invites or disables admins. Additive only.

-- How a client app's users sign in: a Firebase token (the apps) or a password (the dashboard).
ALTER TABLE client_app ADD COLUMN sign_in text NOT NULL DEFAULT 'firebase'
  CHECK (sign_in IN ('firebase', 'password'));
UPDATE client_app SET sign_in = 'password' WHERE key = 'core-admin';

-- Staff of the platform, not members of a church: no church, no profile (like account).
CREATE TABLE system_admin (
  account_id      uuid        PRIMARY KEY REFERENCES account (id) ON DELETE CASCADE,
  email           text        NOT NULL UNIQUE CHECK (email = lower(email)),
  password_hash   text        NOT NULL,
  role            text        NOT NULL DEFAULT 'admin' CHECK (role IN ('owner', 'admin')),
  invited_by      uuid        REFERENCES account (id) ON DELETE SET NULL,
  failed_attempts integer     NOT NULL DEFAULT 0,
  locked_until    timestamptz,
  last_sign_in_at timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

-- An invite holds the SHA-256 of its token only; it works once, before it expires.
CREATE TABLE system_admin_invite (
  id          uuid        PRIMARY KEY DEFAULT uuidv7(),
  email       text        NOT NULL CHECK (email = lower(email)),
  role        text        NOT NULL DEFAULT 'admin' CHECK (role IN ('owner', 'admin')),
  token_hash  text        NOT NULL UNIQUE,
  op_id       uuid,
  created_by  uuid        REFERENCES account (id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  revoked_at  timestamptz,
  CONSTRAINT system_admin_invite_op_key UNIQUE (created_by, op_id)
);

-- A system admin reads people without a profile of his own (the dashboard's users list).
ALTER TABLE access_log ALTER COLUMN reader_profile_id DROP NOT NULL;
