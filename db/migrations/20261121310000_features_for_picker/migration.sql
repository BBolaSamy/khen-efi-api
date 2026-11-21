-- S-071: the profile picker shows each profile's features. Like enrollment_of_account, these
-- read-only policies let an account see what its own profiles' features depend on: their
-- class memberships, the cohorts and the feature settings of their churches.

CREATE POLICY cohort_member_of_account ON cohort_member
  FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM account_profile ap
     WHERE ap.profile_id = cohort_member.profile_id AND ap.account_id = app_account_id()
  ));

CREATE POLICY cohort_of_account ON cohort
  FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM account_profile ap
     WHERE ap.tenant_id = cohort.tenant_id AND ap.account_id = app_account_id()
  ));

CREATE POLICY feature_setting_of_account ON feature_setting
  FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM account_profile ap
     WHERE ap.tenant_id = feature_setting.tenant_id AND ap.account_id = app_account_id()
  ));
