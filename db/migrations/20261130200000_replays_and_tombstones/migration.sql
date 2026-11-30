-- QA scenarios (30 November 2026): a write sent again with its op_id answers its first result
-- and changes nothing, and the sync remembers which records Church Admin deleted. Additive only.

-- 1. Every op_id of a profile's reading of a book, with its first answer. The reading kept its
--    last op_id only, so an older op_id resent after a newer one was applied again.
CREATE TABLE library_reading_op (
  tenant_id  uuid        NOT NULL REFERENCES tenant (id),
  profile_id uuid        NOT NULL,
  book_id    uuid        NOT NULL,
  op_id      uuid        NOT NULL,
  response   jsonb       NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT library_reading_op_pkey PRIMARY KEY (profile_id, op_id),
  CONSTRAINT library_reading_op_profile_id_book_id_fkey FOREIGN KEY (profile_id, book_id)
    REFERENCES library_reading (profile_id, book_id) ON DELETE CASCADE,
  CONSTRAINT library_reading_op_profile_id_tenant_id_fkey FOREIGN KEY (profile_id, tenant_id)
    REFERENCES profile (id, tenant_id) ON DELETE CASCADE
);
CREATE INDEX library_reading_op_profile_id_book_id_idx ON library_reading_op (profile_id, book_id);
ALTER TABLE library_reading_op ENABLE ROW LEVEL SECURITY;
ALTER TABLE library_reading_op FORCE ROW LEVEL SECURITY;
CREATE POLICY library_reading_op_isolation ON library_reading_op
  USING (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()))
  WITH CHECK (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()));

-- 2. Every encouragement a servant sent, by op_id, with its first answer: a retry after a lost
--    answer returns it and neither sends again nor counts against the daily limit.
CREATE TABLE encouragement_op (
  tenant_id  uuid        NOT NULL REFERENCES tenant (id),
  -- The servant's own profile.
  profile_id uuid        NOT NULL,
  op_id      uuid        NOT NULL,
  response   jsonb       NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT encouragement_op_pkey PRIMARY KEY (profile_id, op_id),
  CONSTRAINT encouragement_op_profile_id_tenant_id_fkey FOREIGN KEY (profile_id, tenant_id)
    REFERENCES profile (id, tenant_id) ON DELETE CASCADE
);
ALTER TABLE encouragement_op ENABLE ROW LEVEL SECURITY;
ALTER TABLE encouragement_op FORCE ROW LEVEL SECURITY;
CREATE POLICY encouragement_op_isolation ON encouragement_op
  USING (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()))
  WITH CHECK (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()));

-- 3. The last accepted record of each ref says whether it was a deletion (deleted: true). The
--    row stays, so an older PUT is still refused; reconciliation's "extra" skips it.
ALTER TABLE sync_state ADD COLUMN deleted boolean NOT NULL DEFAULT false;
