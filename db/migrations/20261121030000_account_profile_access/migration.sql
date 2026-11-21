-- An account may read the profiles it is linked to (the profile picker), across churches.
-- Spiritual data tables keep their strict one-profile policies; this only opens the
-- profile and account_profile rows of the signed-in account, for reading.

CREATE FUNCTION app_account_id() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT NULLIF(current_setting('app.account_id', true), '')::uuid $$;

CREATE POLICY account_profile_of_account ON account_profile
  FOR SELECT
  USING (account_id = app_account_id());

CREATE POLICY profile_of_account ON profile
  FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM account_profile ap
     WHERE ap.profile_id = profile.id AND ap.account_id = app_account_id()
  ));
