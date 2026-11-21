-- S-073: a church's general settings (design section 10), typed and validated in code
-- (platform/settings). A key with no row has its default. No personal data.

CREATE TABLE church_setting (
  tenant_id  uuid        NOT NULL REFERENCES tenant (id),
  key        text        NOT NULL,
  value      jsonb       NOT NULL,
  updated_by uuid        REFERENCES account (id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT church_setting_pkey PRIMARY KEY (tenant_id, key)
);

ALTER TABLE church_setting ENABLE ROW LEVEL SECURITY;
ALTER TABLE church_setting FORCE ROW LEVEL SECURITY;
CREATE POLICY church_setting_isolation ON church_setting
  USING (tenant_id = app_tenant_id())
  WITH CHECK (tenant_id = app_tenant_id() AND app_is_system());

-- S-073: a join may ask to link the child's own account ("self"); the servant's approval
-- keeps the role that was asked.
ALTER TABLE link_request ADD COLUMN role text NOT NULL DEFAULT 'guardian'
  CHECK (role IN ('self', 'guardian'));
