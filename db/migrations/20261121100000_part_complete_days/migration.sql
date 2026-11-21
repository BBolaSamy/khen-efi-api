-- Complete days counted toward the current part: those on or after enrollment.level_since.
ALTER TABLE progress
  ADD COLUMN part_complete_days integer NOT NULL DEFAULT 0 CHECK (part_complete_days >= 0);
