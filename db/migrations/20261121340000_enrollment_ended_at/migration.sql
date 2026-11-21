-- S-074: moving to another stage opens a new enrollment and closes the old one.
ALTER TABLE enrollment ADD COLUMN ended_at timestamptz;
