-- S-051 (and S-053): a record from Church Admin that points to something the Core does not
-- hold yet (a user whose person has not arrived) is kept here, and applied when it arrives.
-- One row per record: a newer send replaces the body.

CREATE TABLE pending_record (
  tenant_id    uuid        NOT NULL REFERENCES tenant (id),
  kind         text        NOT NULL CHECK (kind IN ('user', 'assignment')),
  ref          text        NOT NULL,
  waits_kind   text        NOT NULL CHECK (waits_kind IN ('person', 'cohort')),
  waits_ref    text        NOT NULL,
  body         jsonb       NOT NULL,
  updated_at   timestamptz NOT NULL,
  received_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pending_record_pkey PRIMARY KEY (tenant_id, kind, ref)
);
CREATE INDEX pending_record_waits_idx ON pending_record (tenant_id, waits_kind, waits_ref);

ALTER TABLE pending_record ENABLE ROW LEVEL SECURITY;
ALTER TABLE pending_record FORCE ROW LEVEL SECURITY;
CREATE POLICY pending_record_isolation ON pending_record
  USING (tenant_id = app_tenant_id() AND app_is_system())
  WITH CHECK (tenant_id = app_tenant_id() AND app_is_system());
