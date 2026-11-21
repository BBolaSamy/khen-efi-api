-- S-036: a servant opens his own notebook from the makhdoum app with a short code made in
-- Church Admin. Like session and refresh_token, this is a credential table: only the code's
-- HMAC is kept, and it is looked up before any church or profile is known, so it has no
-- profile RLS (it holds no spiritual or personal data).

CREATE TABLE claim_code (
  id          uuid        PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid        NOT NULL REFERENCES tenant (id),
  profile_id  uuid        NOT NULL,
  code_hash   text        NOT NULL,
  created_by  uuid        NOT NULL REFERENCES account (id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  used_by     uuid        REFERENCES account (id) ON DELETE SET NULL,
  used_op_id  uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT claim_code_code_hash_key UNIQUE (code_hash),
  CONSTRAINT claim_code_profile_id_tenant_id_fkey FOREIGN KEY (profile_id, tenant_id)
    REFERENCES profile (id, tenant_id) ON DELETE CASCADE
);
CREATE INDEX claim_code_profile_id_idx ON claim_code (profile_id);
