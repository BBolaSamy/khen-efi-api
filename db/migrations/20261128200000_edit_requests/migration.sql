-- S-083: a person asks to change their own data («اطلب تعديل بياناتك») and the class servant
-- approves or rejects it in Church Admin (owner, 27 November 2026). A profile written in the
-- app changes in the Core at once; for a Church Admin person the Core asks Church Admin to
-- change its record, and the sync brings the change back. Additive only.
CREATE TABLE edit_request (
  id          uuid        PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid        NOT NULL REFERENCES tenant (id),
  profile_id  uuid        NOT NULL,
  account_id  uuid        NOT NULL REFERENCES account (id) ON DELETE CASCADE,
  op_id       uuid        NOT NULL,
  -- The fields asked for, normalized (name, birth_date, gender, study_year, phone,
  -- father_phone, mother_phone), and the values they had when asked, for the servant.
  changes     jsonb       NOT NULL,
  current     jsonb       NOT NULL,
  note        text        CHECK (char_length(note) <= 300),
  state       text        NOT NULL DEFAULT 'pending'
                          CHECK (state IN ('pending', 'approved', 'rejected', 'withdrawn')),
  -- Where an approved change is made: in the Core now, or by Church Admin then the sync.
  applied_in  text        CHECK (applied_in IN ('core', 'church_admin')),
  decided_by  uuid,
  decided_at  timestamptz,
  reason      text        CHECK (char_length(reason) <= 300),
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT edit_request_profile_id_tenant_id_fkey FOREIGN KEY (profile_id, tenant_id)
    REFERENCES profile (id, tenant_id) ON DELETE CASCADE,
  CONSTRAINT edit_request_account_id_op_id_key UNIQUE (account_id, op_id)
);
CREATE INDEX edit_request_profile_id_state_idx ON edit_request (profile_id, state);
ALTER TABLE edit_request ENABLE ROW LEVEL SECURITY;
ALTER TABLE edit_request FORCE ROW LEVEL SECURITY;
CREATE POLICY edit_request_isolation ON edit_request
  USING (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()))
  WITH CHECK (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()));
