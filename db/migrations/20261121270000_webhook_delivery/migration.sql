-- S-059: every message to Church Admin's coreEvents function, and every attempt to deliver
-- it (design section 12). The envelope holds ids and facts only.

CREATE TABLE webhook_delivery (
  id           uuid        PRIMARY KEY DEFAULT uuidv7(),
  tenant_id    uuid        NOT NULL REFERENCES tenant (id),
  type         text        NOT NULL,
  envelope     jsonb       NOT NULL,
  status       text        NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'delivered', 'failed', 'skipped')),
  attempts     integer     NOT NULL DEFAULT 0,
  delivered_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX webhook_delivery_tenant_id_status_idx ON webhook_delivery (tenant_id, status);

CREATE TABLE webhook_attempt (
  id           bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  delivery_id  uuid        NOT NULL REFERENCES webhook_delivery (id) ON DELETE CASCADE,
  tenant_id    uuid        NOT NULL REFERENCES tenant (id),
  at           timestamptz NOT NULL DEFAULT now(),
  http_status  integer,
  error        text,
  duration_ms  integer     NOT NULL
);
CREATE INDEX webhook_attempt_delivery_id_idx ON webhook_attempt (delivery_id);

ALTER TABLE webhook_delivery ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_delivery FORCE ROW LEVEL SECURITY;
CREATE POLICY webhook_delivery_isolation ON webhook_delivery
  USING (tenant_id = app_tenant_id() AND app_is_system())
  WITH CHECK (tenant_id = app_tenant_id() AND app_is_system());

ALTER TABLE webhook_attempt ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_attempt FORCE ROW LEVEL SECURITY;
CREATE POLICY webhook_attempt_isolation ON webhook_attempt
  USING (tenant_id = app_tenant_id() AND app_is_system())
  WITH CHECK (tenant_id = app_tenant_id() AND app_is_system());
