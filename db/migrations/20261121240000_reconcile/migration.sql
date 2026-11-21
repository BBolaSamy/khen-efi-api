-- S-054: the nightly reconciliation. Church Admin sends every ref with its updated_at, in
-- pages; the Core answers what is missing or stale, and on the last page what it holds that
-- was not sent. Each run is recorded with its counts.

CREATE TABLE reconcile_run (
  id           uuid        PRIMARY KEY,
  tenant_id    uuid        NOT NULL REFERENCES tenant (id),
  kind         text        NOT NULL CHECK (kind IN ('person', 'user', 'cohort', 'assignment')),
  after_resend boolean     NOT NULL DEFAULT false,
  started_at   timestamptz NOT NULL DEFAULT now(),
  finished_at  timestamptz,
  sent         integer     NOT NULL DEFAULT 0,
  missing      integer     NOT NULL DEFAULT 0,
  stale        integer     NOT NULL DEFAULT 0,
  extra        integer     NOT NULL DEFAULT 0
);
CREATE INDEX reconcile_run_tenant_id_started_at_idx ON reconcile_run (tenant_id, started_at);

CREATE TABLE reconcile_seen (
  run_id uuid NOT NULL REFERENCES reconcile_run (id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES tenant (id),
  ref    text NOT NULL,
  CONSTRAINT reconcile_seen_pkey PRIMARY KEY (run_id, ref)
);

ALTER TABLE reconcile_run ENABLE ROW LEVEL SECURITY;
ALTER TABLE reconcile_run FORCE ROW LEVEL SECURITY;
CREATE POLICY reconcile_run_isolation ON reconcile_run
  USING (tenant_id = app_tenant_id() AND app_is_system())
  WITH CHECK (tenant_id = app_tenant_id() AND app_is_system());

ALTER TABLE reconcile_seen ENABLE ROW LEVEL SECURITY;
ALTER TABLE reconcile_seen FORCE ROW LEVEL SECURITY;
CREATE POLICY reconcile_seen_isolation ON reconcile_seen
  USING (tenant_id = app_tenant_id() AND app_is_system())
  WITH CHECK (tenant_id = app_tenant_id() AND app_is_system());
