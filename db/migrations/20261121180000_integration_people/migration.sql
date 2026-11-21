-- S-050: people from Church Admin. The profile keeps what matching and the stage need;
-- phones are kept as HMAC only (design section 7). sync_state remembers the last accepted
-- updated_at per record, so an older or repeated send changes nothing (design section 12).

ALTER TABLE profile ADD COLUMN study_year integer;
ALTER TABLE profile ADD COLUMN family_ref text;
CREATE INDEX profile_tenant_id_family_ref_idx ON profile (tenant_id, family_ref);

-- A person's numbers and the father's and mother's, as HMAC with PHONE_HMAC_KEY.
CREATE TABLE person_phone (
  tenant_id  uuid NOT NULL REFERENCES tenant (id),
  profile_id uuid NOT NULL,
  relation   text NOT NULL CHECK (relation IN ('self', 'father', 'mother')),
  phone_hash text NOT NULL,
  CONSTRAINT person_phone_pkey PRIMARY KEY (profile_id, relation, phone_hash),
  CONSTRAINT person_phone_profile_id_tenant_id_fkey FOREIGN KEY (profile_id, tenant_id)
    REFERENCES profile (id, tenant_id) ON DELETE CASCADE
);
CREATE INDEX person_phone_tenant_id_phone_hash_idx ON person_phone (tenant_id, phone_hash);

ALTER TABLE person_phone ENABLE ROW LEVEL SECURITY;
ALTER TABLE person_phone FORCE ROW LEVEL SECURITY;
CREATE POLICY person_phone_isolation ON person_phone
  USING (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()))
  WITH CHECK (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()));

-- Bookkeeping of the sync. No personal data, but only the sync (system mode) touches it.
CREATE TABLE sync_state (
  tenant_id   uuid        NOT NULL REFERENCES tenant (id),
  kind        text        NOT NULL CHECK (kind IN ('person', 'user', 'cohort', 'assignment')),
  ref         text        NOT NULL,
  updated_at  timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sync_state_pkey PRIMARY KEY (tenant_id, kind, ref)
);

ALTER TABLE sync_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE sync_state FORCE ROW LEVEL SECURITY;
CREATE POLICY sync_state_isolation ON sync_state
  USING (tenant_id = app_tenant_id() AND app_is_system())
  WITH CHECK (tenant_id = app_tenant_id() AND app_is_system());
