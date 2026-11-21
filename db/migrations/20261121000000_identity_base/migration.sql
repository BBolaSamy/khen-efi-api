-- Identity base: tenant, account, account_identity, profile, account_profile.
-- Row-level security is defined here, in the same migration as the tables (S-003, S-004).

-- ------------------------------------------------------------ request settings
-- Each request sets these with SET LOCAL (set_config(..., true)) inside its transaction.
-- Unset or empty means NULL, and NULL matches no row.
CREATE FUNCTION app_tenant_id() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid $$;

CREATE FUNCTION app_profile_id() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT NULLIF(current_setting('app.profile_id', true), '')::uuid $$;

-- System work (nightly close, sync) spans every profile of one tenant. Only
-- platform's SystemWork sets it; no controller can reach it (boundary check).
CREATE FUNCTION app_is_system() RETURNS boolean
  LANGUAGE sql STABLE
  AS $$ SELECT COALESCE(current_setting('app.system', true), '') = 'on' $$;

-- ------------------------------------------------------------ tables
CREATE TABLE tenant (
  id         uuid        PRIMARY KEY DEFAULT uuidv7(),
  name       text        NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE account (
  id         uuid        PRIMARY KEY DEFAULT uuidv7(),
  state      text        NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'disabled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE account_identity (
  id         uuid        PRIMARY KEY DEFAULT uuidv7(),
  account_id uuid        NOT NULL REFERENCES account (id) ON DELETE CASCADE,
  provider   text        NOT NULL,
  subject    text        NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT account_identity_provider_subject_key UNIQUE (provider, subject)
);
CREATE INDEX account_identity_account_id_idx ON account_identity (account_id);

CREATE TABLE profile (
  id           uuid        PRIMARY KEY DEFAULT uuidv7(),
  tenant_id    uuid        NOT NULL REFERENCES tenant (id),
  person_ref   text,
  display_name text        NOT NULL,
  birth_date   date,
  gender       text        CHECK (gender IN ('male', 'female')),
  state        text        NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'archived')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT profile_tenant_id_person_ref_key UNIQUE (tenant_id, person_ref),
  CONSTRAINT profile_id_tenant_id_key UNIQUE (id, tenant_id)
);

CREATE TABLE account_profile (
  account_id uuid        NOT NULL REFERENCES account (id) ON DELETE CASCADE,
  profile_id uuid        NOT NULL,
  tenant_id  uuid        NOT NULL REFERENCES tenant (id),
  role       text        NOT NULL CHECK (role IN ('self', 'guardian')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT account_profile_pkey PRIMARY KEY (account_id, profile_id),
  CONSTRAINT account_profile_profile_id_tenant_id_fkey FOREIGN KEY (profile_id, tenant_id)
    REFERENCES profile (id, tenant_id) ON DELETE CASCADE
);
CREATE INDEX account_profile_profile_id_idx ON account_profile (profile_id);

-- ------------------------------------------------------------ row-level security
-- FORCE applies the policies to the table owner too, so only these settings open a row.
ALTER TABLE profile ENABLE ROW LEVEL SECURITY;
ALTER TABLE profile FORCE ROW LEVEL SECURITY;
CREATE POLICY profile_isolation ON profile
  USING (tenant_id = app_tenant_id() AND (id = app_profile_id() OR app_is_system()))
  WITH CHECK (tenant_id = app_tenant_id() AND (id = app_profile_id() OR app_is_system()));

ALTER TABLE account_profile ENABLE ROW LEVEL SECURITY;
ALTER TABLE account_profile FORCE ROW LEVEL SECURITY;
CREATE POLICY account_profile_isolation ON account_profile
  USING (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()))
  WITH CHECK (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()));
