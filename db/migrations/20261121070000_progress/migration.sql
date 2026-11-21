-- Progress of a profile: results calculated from day_log, rebuildable at any time
-- (design section 18). One row per profile.

CREATE TABLE progress (
  tenant_id        uuid        NOT NULL REFERENCES tenant (id),
  profile_id       uuid        NOT NULL,
  current_streak   integer     NOT NULL DEFAULT 0 CHECK (current_streak >= 0),
  longest_streak   integer     NOT NULL DEFAULT 0 CHECK (longest_streak >= 0),
  last_counted_day date,
  complete_days    integer     NOT NULL DEFAULT 0 CHECK (complete_days >= 0),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT progress_pkey PRIMARY KEY (profile_id),
  CONSTRAINT progress_profile_id_tenant_id_fkey FOREIGN KEY (profile_id, tenant_id)
    REFERENCES profile (id, tenant_id) ON DELETE CASCADE
);

ALTER TABLE progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE progress FORCE ROW LEVEL SECURITY;
CREATE POLICY progress_isolation ON progress
  USING (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()))
  WITH CHECK (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()));
