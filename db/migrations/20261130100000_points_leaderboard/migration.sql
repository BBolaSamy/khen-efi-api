-- S-086: points and the board of each school year (owner, 30 November 2026, reversing D8 of
-- 27 November: a makhdoum sees the names and points of his school year). Additive only.

-- 1. How many items of the day's rule reached their target, written with each mark: the
--    points of a day are this many marks plus the complete-day bonus (values in the program
--    version). Days written before this count 0 until `npm run progress:rebuild`.
ALTER TABLE day_log ADD COLUMN items_done integer NOT NULL DEFAULT 0 CHECK (items_done >= 0);

-- 2. The board is a feature: on for the church, a church may turn it off. Servants are not
--    on any board, so their own profile has no board tab (Church Admin has its own route).
INSERT INTO feature (key, name, min_app_version) VALUES ('leaderboard', 'النقط والترتيب', NULL);
INSERT INTO feature_default (scope, scope_ref, feature_key, enabled) VALUES
  ('church', '', 'leaderboard', true),
  ('stage', 'servant', 'leaderboard', false);
