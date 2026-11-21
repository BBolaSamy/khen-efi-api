-- S-072: the dashboard (core-admin, design section 10) switches features; every change is
-- logged. The admin permission comes from Church Admin with the user sync.

ALTER TABLE account ADD COLUMN admin boolean NOT NULL DEFAULT false;

-- The dashboard signs in with Church Admin's users (same Firebase project), scope admin.
INSERT INTO client_app (key, name, firebase_project_id, scopes, account_creation) VALUES
  ('core-admin', 'Core admin dashboard', 'demo-church-admin', '{admin}', 'provisioned');

CREATE TABLE feature_change_log (
  id           bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id    uuid        NOT NULL REFERENCES tenant (id),
  account_id   uuid        NOT NULL REFERENCES account (id),
  op_id        uuid        NOT NULL,
  scope        text        NOT NULL CHECK (scope IN ('church', 'stage', 'service')),
  scope_ref    text        NOT NULL,
  feature_key  text        NOT NULL REFERENCES feature (key),
  from_enabled boolean,
  to_enabled   boolean     NOT NULL,
  at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT feature_change_log_tenant_id_op_id_key UNIQUE (tenant_id, op_id)
);

ALTER TABLE feature_change_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE feature_change_log FORCE ROW LEVEL SECURITY;
CREATE POLICY feature_change_log_isolation ON feature_change_log
  USING (tenant_id = app_tenant_id() AND app_is_system())
  WITH CHECK (tenant_id = app_tenant_id() AND app_is_system());
