-- S-080: the person writes their own profile from the class link, and the class servant
-- accepts it (owner, 27 November 2026). Church Admin's people are still searched, and a likely
-- match is suggested to the servant, who links it or makes a new profile. Additive only.

-- 1. A request may carry the profile the person wrote, and the class it was sent to.
ALTER TABLE link_request DROP CONSTRAINT link_request_source_check;
ALTER TABLE link_request ADD CONSTRAINT link_request_source_check
  CHECK (source IN ('join', 'sibling', 'written'));
ALTER TABLE link_request ADD COLUMN cohort_id uuid;
ALTER TABLE link_request ADD COLUMN gender text CHECK (gender IN ('male', 'female'));
ALTER TABLE link_request ADD COLUMN study_year integer CHECK (study_year BETWEEN 1 AND 18);
-- The numbers as typed, for the servant who reviews (owner: shown to the servant as optional
-- data). Only the person's own number is required; the father's and mother's may be null.
ALTER TABLE link_request ADD COLUMN phone text;
ALTER TABLE link_request ADD COLUMN father_phone text;
ALTER TABLE link_request ADD COLUMN mother_phone text;
CREATE INDEX link_request_cohort_id_state_idx ON link_request (cohort_id, state);

-- 2. A profile's contact numbers, readable by the profile and, through system work after the
--    access check, by its servants (every read logged in access_log). Church Admin's people keep
--    their numbers as HMAC only (person_phone); these come from the person's own form.
CREATE TABLE profile_contact (
  tenant_id    uuid        NOT NULL REFERENCES tenant (id),
  profile_id   uuid        PRIMARY KEY,
  phone        text,
  father_phone text,
  mother_phone text,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT profile_contact_profile_id_tenant_id_fkey FOREIGN KEY (profile_id, tenant_id)
    REFERENCES profile (id, tenant_id) ON DELETE CASCADE
);
ALTER TABLE profile_contact ENABLE ROW LEVEL SECURITY;
ALTER TABLE profile_contact FORCE ROW LEVEL SECURITY;
CREATE POLICY profile_contact_isolation ON profile_contact
  USING (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()))
  WITH CHECK (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()));
ALTER TABLE profile_contact ADD CONSTRAINT profile_contact_profile_id_tenant_id_key UNIQUE (profile_id, tenant_id);
