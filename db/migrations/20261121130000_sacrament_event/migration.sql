-- Confession and communion: dates only, never content (design section 8). They do not
-- count toward the complete day, the streak or the tree. Each side adds dates; the last
-- time is the latest date on either side.

CREATE TABLE sacrament_event (
  id         uuid        PRIMARY KEY DEFAULT uuidv7(),
  tenant_id  uuid        NOT NULL REFERENCES tenant (id),
  profile_id uuid        NOT NULL,
  kind       text        NOT NULL CHECK (kind IN ('confession', 'communion')),
  date       date        NOT NULL,
  source     text        NOT NULL CHECK (source IN ('self', 'church_admin')),
  op_id      uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sacrament_event_profile_id_kind_date_key UNIQUE (profile_id, kind, date),
  CONSTRAINT sacrament_event_profile_id_op_id_key UNIQUE (profile_id, op_id),
  CONSTRAINT sacrament_event_profile_id_tenant_id_fkey FOREIGN KEY (profile_id, tenant_id)
    REFERENCES profile (id, tenant_id) ON DELETE CASCADE
);

ALTER TABLE sacrament_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE sacrament_event FORCE ROW LEVEL SECURITY;
CREATE POLICY sacrament_event_isolation ON sacrament_event
  USING (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()))
  WITH CHECK (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()));
