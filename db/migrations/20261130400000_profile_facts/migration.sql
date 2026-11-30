-- S-087: what the person sets about themselves from the app (design section 7, "Basic data":
-- photo, deacon, married and marriage date, kept by the Core when Church Admin does not hold
-- them). Additive only.
ALTER TABLE profile ADD COLUMN deacon boolean;
ALTER TABLE profile ADD COLUMN married boolean;
ALTER TABLE profile ADD COLUMN marriage_date date;

-- The photo, as the person uploads it (JPEG, PNG or WebP, at most 300 KB). The profile's own
-- row; nobody else reads it.
CREATE TABLE profile_photo (
  tenant_id    uuid        NOT NULL REFERENCES tenant (id),
  profile_id   uuid        PRIMARY KEY,
  content_type text        NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
  bytes        bytea       NOT NULL CHECK (octet_length(bytes) BETWEEN 1 AND 307200),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT profile_photo_profile_id_tenant_id_fkey FOREIGN KEY (profile_id, tenant_id)
    REFERENCES profile (id, tenant_id) ON DELETE CASCADE,
  CONSTRAINT profile_photo_profile_id_tenant_id_key UNIQUE (profile_id, tenant_id)
);
ALTER TABLE profile_photo ENABLE ROW LEVEL SECURITY;
ALTER TABLE profile_photo FORCE ROW LEVEL SECURITY;
CREATE POLICY profile_photo_isolation ON profile_photo
  USING (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()))
  WITH CHECK (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()));
