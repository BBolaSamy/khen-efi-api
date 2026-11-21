-- Every notification is written to the inbox before any push (design section 13), so it shows
-- in the app even if the push is lost. dedupe_key makes "one per profile per day" hold.

CREATE TABLE inbox_item (
  id         uuid        PRIMARY KEY DEFAULT uuidv7(),
  tenant_id  uuid        NOT NULL REFERENCES tenant (id),
  profile_id uuid        NOT NULL,
  kind       text        NOT NULL,
  title      text        NOT NULL,
  body       text        NOT NULL,
  data       jsonb       NOT NULL DEFAULT '{}',
  dedupe_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at    timestamptz,
  CONSTRAINT inbox_item_profile_id_dedupe_key_key UNIQUE (profile_id, dedupe_key),
  CONSTRAINT inbox_item_profile_id_tenant_id_fkey FOREIGN KEY (profile_id, tenant_id)
    REFERENCES profile (id, tenant_id) ON DELETE CASCADE
);
CREATE INDEX inbox_item_profile_id_id_idx ON inbox_item (profile_id, id);

-- Per profile: each kind on or off, with its time (Cairo, on the hour).
CREATE TABLE notification_pref (
  tenant_id  uuid        NOT NULL REFERENCES tenant (id),
  profile_id uuid        NOT NULL,
  kind       text        NOT NULL,
  enabled    boolean     NOT NULL,
  time       text        CHECK (time ~ '^([01][0-9]|2[0-3]):00$'),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notification_pref_pkey PRIMARY KEY (profile_id, kind),
  CONSTRAINT notification_pref_profile_id_tenant_id_fkey FOREIGN KEY (profile_id, tenant_id)
    REFERENCES profile (id, tenant_id) ON DELETE CASCADE
);

ALTER TABLE inbox_item ENABLE ROW LEVEL SECURITY;
ALTER TABLE inbox_item FORCE ROW LEVEL SECURITY;
CREATE POLICY inbox_item_isolation ON inbox_item
  USING (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()))
  WITH CHECK (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()));

ALTER TABLE notification_pref ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_pref FORCE ROW LEVEL SECURITY;
CREATE POLICY notification_pref_isolation ON notification_pref
  USING (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()))
  WITH CHECK (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()));
