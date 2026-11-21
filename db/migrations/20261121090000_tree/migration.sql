-- The tree on progress (design section 8). Calculated from day_log like the streak.
ALTER TABLE progress
  ADD COLUMN tree_planted_on        date,
  ADD COLUMN tree_stage             integer NOT NULL DEFAULT 0 CHECK (tree_stage >= 0),
  ADD COLUMN tree_complete_days     integer NOT NULL DEFAULT 0 CHECK (tree_complete_days >= 0),
  ADD COLUMN tree_run               integer NOT NULL DEFAULT 0 CHECK (tree_run >= 0),
  ADD COLUMN tree_last_complete_day date,
  ADD COLUMN tree_fruits            integer NOT NULL DEFAULT 0 CHECK (tree_fruits >= 0),
  ADD COLUMN tree_branches          integer NOT NULL DEFAULT 0 CHECK (tree_branches >= 0),
  ADD COLUMN tree_missed_in_row     integer NOT NULL DEFAULT 0 CHECK (tree_missed_in_row >= 0),
  ADD COLUMN tree_dead              boolean NOT NULL DEFAULT false,
  ADD COLUMN trees_planted          integer NOT NULL DEFAULT 0 CHECK (trees_planted >= 0);

-- Version 2 of every program: version 1 plus the tree's branch, thirst and death thresholds.
-- NOT E3traf's values (its source is missing); see docs/assumptions.md.
INSERT INTO program_version (program_id, version, definition)
SELECT program_id, 2,
       jsonb_set(definition, '{tree}', (definition -> 'tree') || jsonb_build_object(
         'branch_every_complete_days', 30,
         'thirsty_after_missed_days', 1,
         'dies_after_missed_days', 7))
  FROM program_version
 WHERE version = 1;
