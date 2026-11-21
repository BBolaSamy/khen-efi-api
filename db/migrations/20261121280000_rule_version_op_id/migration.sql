-- S-062: a follower sets a rule with an op_id; sending it twice makes one version.
ALTER TABLE rule_version ADD COLUMN op_id uuid;
ALTER TABLE rule_version ADD CONSTRAINT rule_version_profile_id_op_id_key UNIQUE (profile_id, op_id);
