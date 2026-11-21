-- A profile's personal rule: which of the stage's items apply and their target, for each
-- weekday (index 0 = Sunday ... 6 = Saturday). A change is a new version from a date on;
-- without any version, the program's items apply every day (design section 9).

CREATE TABLE rule_version (
  id                uuid        PRIMARY KEY DEFAULT uuidv7(),
  tenant_id         uuid        NOT NULL REFERENCES tenant (id),
  profile_id        uuid        NOT NULL,
  effective_date    date        NOT NULL,
  weekdays          jsonb       NOT NULL,
  set_by_kind       text        NOT NULL CHECK (set_by_kind IN ('program', 'account')),
  set_by_account_id uuid        REFERENCES account (id),
  created_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT rule_version_set_by_check CHECK ((set_by_kind = 'account') = (set_by_account_id IS NOT NULL)),
  CONSTRAINT rule_version_profile_id_tenant_id_fkey FOREIGN KEY (profile_id, tenant_id)
    REFERENCES profile (id, tenant_id) ON DELETE CASCADE
);
CREATE INDEX rule_version_profile_id_effective_date_idx ON rule_version (profile_id, effective_date);

ALTER TABLE rule_version ENABLE ROW LEVEL SECURITY;
ALTER TABLE rule_version FORCE ROW LEVEL SECURITY;
CREATE POLICY rule_version_isolation ON rule_version
  USING (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()))
  WITH CHECK (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()));

-- The rule version a day was judged by; NULL means the program's default rule.
ALTER TABLE day_log ADD COLUMN rule_version_id uuid REFERENCES rule_version (id);
