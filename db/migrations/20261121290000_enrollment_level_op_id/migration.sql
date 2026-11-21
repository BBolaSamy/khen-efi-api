-- S-063: a level changed by hand carries the follower's op_id; the same request twice
-- changes the level once.
ALTER TABLE enrollment ADD COLUMN level_op_id uuid;
