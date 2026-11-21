-- The last day the nightly close handled for this profile. Each (profile, day) closes once.
ALTER TABLE progress ADD COLUMN closed_through date;
