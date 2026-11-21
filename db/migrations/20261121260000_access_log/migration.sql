-- S-058: every read of another person's data (design section 9), so the owner can see who
-- follows him. Append-only: no update, and delete only when the whole profile is erased.

CREATE TABLE access_log (
  id                 bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id          uuid        NOT NULL REFERENCES tenant (id),
  profile_id         uuid        NOT NULL,
  reader_profile_id  uuid        NOT NULL,
  reader_account_id  uuid        NOT NULL,
  what               text        NOT NULL,
  detail             text,
  at                 timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT access_log_profile_id_tenant_id_fkey FOREIGN KEY (profile_id, tenant_id)
    REFERENCES profile (id, tenant_id) ON DELETE CASCADE
);
CREATE INDEX access_log_profile_id_reader_idx ON access_log (profile_id, reader_profile_id, at);

CREATE FUNCTION access_log_is_kept() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  IF TG_OP = 'DELETE' AND COALESCE(current_setting('app.erasing_profile', true), '') = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'access_log is append-only';
END $$;
CREATE TRIGGER access_log_kept
  BEFORE UPDATE OR DELETE ON access_log
  FOR EACH ROW EXECUTE FUNCTION access_log_is_kept();

ALTER TABLE access_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE access_log FORCE ROW LEVEL SECURITY;
CREATE POLICY access_log_isolation ON access_log
  USING (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()))
  WITH CHECK (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()));
