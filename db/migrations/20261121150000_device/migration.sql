-- Devices of the makhdoum app: where pushes go. A device belongs to an account (no personal
-- data); a notification for a profile reaches the devices of every account linked to it.

CREATE TABLE device (
  id         uuid        PRIMARY KEY DEFAULT uuidv7(),
  account_id uuid        NOT NULL REFERENCES account (id) ON DELETE CASCADE,
  push_token text        NOT NULL,
  platform   text        NOT NULL CHECK (platform IN ('android', 'ios')),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT device_push_token_key UNIQUE (push_token)
);
CREATE INDEX device_account_id_idx ON device (account_id);

-- Only the makhdoum app registers devices: Church Admin pushes go through coreEvents.
UPDATE client_app SET scopes = array_append(scopes, 'devices')
 WHERE key = 'makhdoum-app' AND NOT ('devices' = ANY (scopes));
