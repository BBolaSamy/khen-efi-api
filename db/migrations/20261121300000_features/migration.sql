-- S-070: features switched per church, stage or service without a release (design section 10).
-- feature and feature_default are reference data; feature_setting is one church's choices.

CREATE TABLE feature (
  key             text        PRIMARY KEY,
  name            text        NOT NULL,
  -- The lowest app version that has screens for it; null: every version.
  min_app_version text        CHECK (min_app_version ~ '^[0-9]+\.[0-9]+\.[0-9]+$'),
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- What every church starts with, until it sets its own.
CREATE TABLE feature_default (
  scope       text    NOT NULL CHECK (scope IN ('church', 'stage')),
  scope_ref   text    NOT NULL DEFAULT '',
  feature_key text    NOT NULL REFERENCES feature (key),
  enabled     boolean NOT NULL,
  CONSTRAINT feature_default_pkey PRIMARY KEY (scope, scope_ref, feature_key)
);

-- A church's own setting: for the whole church (scope_ref ''), a stage, or a service (its id).
CREATE TABLE feature_setting (
  tenant_id   uuid        NOT NULL REFERENCES tenant (id),
  scope       text        NOT NULL CHECK (scope IN ('church', 'stage', 'service')),
  scope_ref   text        NOT NULL DEFAULT '',
  feature_key text        NOT NULL REFERENCES feature (key),
  enabled     boolean     NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT feature_setting_pkey PRIMARY KEY (tenant_id, scope, scope_ref, feature_key)
);

-- No personal data: readable inside the church, written by the admin routes (system mode).
ALTER TABLE feature_setting ENABLE ROW LEVEL SECURITY;
ALTER TABLE feature_setting FORCE ROW LEVEL SECURITY;
CREATE POLICY feature_setting_isolation ON feature_setting
  USING (tenant_id = app_tenant_id())
  WITH CHECK (tenant_id = app_tenant_id() AND app_is_system());

INSERT INTO feature (key, name, min_app_version) VALUES
  ('notebook', 'النوتة الروحية', NULL),
  ('competitions', 'المسابقات', NULL);

-- The notebook is on for the church; the servant stage has the notebook only (a setting,
-- not code). "competitions" is the example of the design: off until a church turns it on.
INSERT INTO feature_default (scope, scope_ref, feature_key, enabled) VALUES
  ('church', '', 'notebook', true),
  ('church', '', 'competitions', false),
  ('stage', 'servant', 'competitions', false);
