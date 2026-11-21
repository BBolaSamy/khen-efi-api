-- One immutable row per accepted mark. (profile_id, op_id) makes a repeated request a
-- no-op; response holds what the first request returned, so a retry gets the same answer.

CREATE TABLE mark_event (
  id         uuid        PRIMARY KEY DEFAULT uuidv7(),
  tenant_id  uuid        NOT NULL REFERENCES tenant (id),
  profile_id uuid        NOT NULL,
  op_id      uuid        NOT NULL,
  day        date        NOT NULL,
  item       text        NOT NULL,
  value      integer     NOT NULL CHECK (value >= 0),
  response   jsonb       NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mark_event_profile_id_op_id_key UNIQUE (profile_id, op_id),
  CONSTRAINT mark_event_profile_id_tenant_id_fkey FOREIGN KEY (profile_id, tenant_id)
    REFERENCES profile (id, tenant_id) ON DELETE CASCADE
);
CREATE INDEX mark_event_profile_id_day_idx ON mark_event (profile_id, day);

-- A mark is history: never edited. (Deleting a whole profile's data stays possible.)
CREATE FUNCTION mark_event_is_immutable() RETURNS trigger
  LANGUAGE plpgsql
  AS $$ BEGIN RAISE EXCEPTION 'mark_event is immutable'; END $$;
CREATE TRIGGER mark_event_immutable
  BEFORE UPDATE ON mark_event
  FOR EACH ROW EXECUTE FUNCTION mark_event_is_immutable();

ALTER TABLE mark_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE mark_event FORCE ROW LEVEL SECURITY;
CREATE POLICY mark_event_isolation ON mark_event
  USING (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()))
  WITH CHECK (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()));
