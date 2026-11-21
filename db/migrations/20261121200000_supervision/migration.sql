-- S-052: who belongs to which class and who may follow whom, from Church Admin alone
-- (design sections 9 and 12). Owned by the supervision module.

-- A service, class or group. The parent is kept as Church Admin's ref, so a class may arrive
-- before its service.
CREATE TABLE cohort (
  id           uuid        PRIMARY KEY DEFAULT uuidv7(),
  tenant_id    uuid        NOT NULL REFERENCES tenant (id),
  external_ref text        NOT NULL,
  name         text        NOT NULL,
  kind         text        NOT NULL CHECK (kind IN ('service', 'class', 'group')),
  parent_ref   text,
  study_year   integer,
  state        text        NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'archived')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cohort_tenant_id_external_ref_key UNIQUE (tenant_id, external_ref)
);
CREATE INDEX cohort_tenant_id_parent_ref_idx ON cohort (tenant_id, parent_ref);

-- Cohorts hold no personal data: readable inside their church.
ALTER TABLE cohort ENABLE ROW LEVEL SECURITY;
ALTER TABLE cohort FORCE ROW LEVEL SECURITY;
CREATE POLICY cohort_isolation ON cohort
  USING (tenant_id = app_tenant_id())
  WITH CHECK (tenant_id = app_tenant_id() AND app_is_system());

-- A makhdoum's membership. One row per membership record of Church Admin.
CREATE TABLE cohort_member (
  tenant_id      uuid        NOT NULL REFERENCES tenant (id),
  assignment_ref text        NOT NULL,
  cohort_id      uuid        NOT NULL REFERENCES cohort (id) ON DELETE CASCADE,
  profile_id     uuid        NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cohort_member_pkey PRIMARY KEY (tenant_id, assignment_ref),
  CONSTRAINT cohort_member_profile_id_tenant_id_fkey FOREIGN KEY (profile_id, tenant_id)
    REFERENCES profile (id, tenant_id) ON DELETE CASCADE
);
CREATE INDEX cohort_member_cohort_id_idx ON cohort_member (cohort_id);
CREATE INDEX cohort_member_profile_id_idx ON cohort_member (profile_id);

ALTER TABLE cohort_member ENABLE ROW LEVEL SECURITY;
ALTER TABLE cohort_member FORCE ROW LEVEL SECURITY;
CREATE POLICY cohort_member_isolation ON cohort_member
  USING (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()))
  WITH CHECK (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()));

-- Who follows (profile_id: the follower's own profile), over what, with which permissions.
-- scope 'cohort': the members of the cohort and of the cohorts under it, limited by gender
-- and study year when set. scope 'tenant': every profile of the church (the priest).
CREATE TABLE supervision (
  tenant_id      uuid        NOT NULL REFERENCES tenant (id),
  assignment_ref text        NOT NULL,
  profile_id     uuid        NOT NULL,
  scope          text        NOT NULL CHECK (scope IN ('cohort', 'tenant')),
  cohort_id      uuid        REFERENCES cohort (id) ON DELETE CASCADE,
  gender         text        CHECK (gender IN ('male', 'female')),
  study_year     integer,
  permissions    text[]      NOT NULL
    CHECK (permissions <@ ARRAY['view', 'set_rule', 'follow_servants']::text[]),
  created_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT supervision_pkey PRIMARY KEY (tenant_id, assignment_ref),
  CONSTRAINT supervision_scope_cohort CHECK ((scope = 'cohort') = (cohort_id IS NOT NULL)),
  CONSTRAINT supervision_profile_id_tenant_id_fkey FOREIGN KEY (profile_id, tenant_id)
    REFERENCES profile (id, tenant_id) ON DELETE CASCADE
);
CREATE INDEX supervision_profile_id_idx ON supervision (profile_id);
CREATE INDEX supervision_cohort_id_idx ON supervision (cohort_id);

ALTER TABLE supervision ENABLE ROW LEVEL SECURITY;
ALTER TABLE supervision FORCE ROW LEVEL SECURITY;
CREATE POLICY supervision_isolation ON supervision
  USING (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()))
  WITH CHECK (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()));
