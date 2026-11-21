-- S-032: a guardian's attempt to link a child by matching (design section 7). Every attempt
-- is kept: it is the servant's review list, the idempotency key (account, op_id) and the
-- daily attempt count. The typed phone is kept as HMAC only.

CREATE TABLE link_request (
  id               uuid        PRIMARY KEY DEFAULT uuidv7(),
  tenant_id        uuid        NOT NULL REFERENCES tenant (id),
  account_id       uuid        NOT NULL REFERENCES account (id) ON DELETE CASCADE,
  op_id            uuid        NOT NULL,
  profile_id       uuid,
  candidate_ids    uuid[]      NOT NULL DEFAULT '{}',
  tier             text        NOT NULL CHECK (tier IN ('high', 'medium', 'weak')),
  state            text        NOT NULL
    CHECK (state IN ('provisional', 'pending', 'approved', 'rejected', 'not_found')),
  twin             boolean     NOT NULL DEFAULT false,
  typed_name       text        NOT NULL,
  typed_birth_date date        NOT NULL,
  phone_hash       text        NOT NULL,
  linked_at        timestamptz,
  decided_at       timestamptz,
  decided_by       uuid        REFERENCES account (id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT link_request_account_id_op_id_key UNIQUE (account_id, op_id),
  CONSTRAINT link_request_profile_id_tenant_id_fkey FOREIGN KEY (profile_id, tenant_id)
    REFERENCES profile (id, tenant_id) ON DELETE CASCADE
);
CREATE INDEX link_request_tenant_id_state_idx ON link_request (tenant_id, state);
CREATE INDEX link_request_profile_id_idx ON link_request (profile_id);
CREATE INDEX link_request_account_id_created_at_idx ON link_request (account_id, created_at);

ALTER TABLE link_request ENABLE ROW LEVEL SECURITY;
ALTER TABLE link_request FORCE ROW LEVEL SECURITY;
CREATE POLICY link_request_isolation ON link_request
  USING (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()))
  WITH CHECK (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()));
-- The guardian sees his own attempts (the "waiting for approval" state).
CREATE POLICY link_request_of_account ON link_request
  FOR SELECT
  USING (account_id = app_account_id());
