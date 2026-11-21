-- One row per profile and Cairo calendar day. Marks are JSON keyed by item, so a new item
-- needs no migration. program_version_id is the version in force that day: old days keep
-- the rules of their time (design section 8, "Fixes").

CREATE TABLE day_log (
  tenant_id          uuid        NOT NULL REFERENCES tenant (id),
  profile_id         uuid        NOT NULL,
  day                date        NOT NULL,
  program_version_id uuid        NOT NULL REFERENCES program_version (id),
  marks              jsonb       NOT NULL DEFAULT '{}',
  complete           boolean     NOT NULL DEFAULT false,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT day_log_pkey PRIMARY KEY (profile_id, day),
  CONSTRAINT day_log_profile_id_tenant_id_fkey FOREIGN KEY (profile_id, tenant_id)
    REFERENCES profile (id, tenant_id) ON DELETE CASCADE
);

-- Spiritual data: one profile only, no account-wide read.
ALTER TABLE day_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE day_log FORCE ROW LEVEL SECURITY;
CREATE POLICY day_log_isolation ON day_log
  USING (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()))
  WITH CHECK (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()));
