-- S-056: a small summary per profile and day for the follow-up screens, written by handlers
-- of day.marked and day.closed. It is derived data: it can be rebuilt from day_log.

CREATE TABLE daily_summary (
  tenant_id  uuid        NOT NULL REFERENCES tenant (id),
  profile_id uuid        NOT NULL,
  day        date        NOT NULL,
  marked     boolean     NOT NULL DEFAULT false,
  complete   boolean     NOT NULL DEFAULT false,
  closed     boolean     NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT daily_summary_pkey PRIMARY KEY (profile_id, day),
  CONSTRAINT daily_summary_profile_id_tenant_id_fkey FOREIGN KEY (profile_id, tenant_id)
    REFERENCES profile (id, tenant_id) ON DELETE CASCADE
);

ALTER TABLE daily_summary ENABLE ROW LEVEL SECURITY;
ALTER TABLE daily_summary FORCE ROW LEVEL SECURITY;
CREATE POLICY daily_summary_isolation ON daily_summary
  USING (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()))
  WITH CHECK (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()));
