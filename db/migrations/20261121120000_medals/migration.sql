-- Medals. Definitions are reference data; an award is personal, given once, never taken back.
-- NOT E3traf's list (badges.ts is missing): an assumed set, see docs/assumptions.md.

CREATE TABLE medal_def (
  key        text    PRIMARY KEY,
  category   text    NOT NULL CHECK (category IN ('streak', 'complete_days', 'tree', 'fruits', 'level')),
  grade      text    NOT NULL CHECK (grade IN ('bronze', 'silver', 'gold', 'diamond')),
  condition  jsonb   NOT NULL,
  sort_order integer NOT NULL
);

INSERT INTO medal_def (key, category, grade, condition, sort_order) VALUES
  ('streak_7',      'streak',        'bronze',  '{"type": "longest_streak", "at_least": 7}',   10),
  ('streak_30',     'streak',        'silver',  '{"type": "longest_streak", "at_least": 30}',  11),
  ('streak_100',    'streak',        'gold',    '{"type": "longest_streak", "at_least": 100}', 12),
  ('streak_365',    'streak',        'diamond', '{"type": "longest_streak", "at_least": 365}', 13),
  ('complete_10',   'complete_days', 'bronze',  '{"type": "complete_days", "at_least": 10}',   20),
  ('complete_50',   'complete_days', 'silver',  '{"type": "complete_days", "at_least": 50}',   21),
  ('complete_200',  'complete_days', 'gold',    '{"type": "complete_days", "at_least": 200}',  22),
  ('complete_500',  'complete_days', 'diamond', '{"type": "complete_days", "at_least": 500}',  23),
  ('tree_seedling', 'tree',          'silver',  '{"type": "tree_stage", "at_least": 3}',       30),
  ('tree_big',      'tree',          'gold',    '{"type": "tree_stage", "at_least": 6}',       31),
  ('fruit_1',       'fruits',        'bronze',  '{"type": "fruits", "at_least": 1}',           40),
  ('fruit_10',      'fruits',        'silver',  '{"type": "fruits", "at_least": 10}',          41),
  ('level_2',       'level',         'silver',  '{"type": "level", "at_least": 2}',            50),
  ('level_8',       'level',         'diamond', '{"type": "level", "at_least": 8}',            51);

CREATE TABLE medal_award (
  id         uuid        PRIMARY KEY DEFAULT uuidv7(),
  tenant_id  uuid        NOT NULL REFERENCES tenant (id),
  profile_id uuid        NOT NULL,
  medal_key  text        NOT NULL REFERENCES medal_def (key),
  awarded_on date        NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT medal_award_profile_id_medal_key_key UNIQUE (profile_id, medal_key),
  CONSTRAINT medal_award_profile_id_tenant_id_fkey FOREIGN KEY (profile_id, tenant_id)
    REFERENCES profile (id, tenant_id) ON DELETE CASCADE
);

-- A medal is never taken back. Only erasing a whole profile (S-075) may remove awards,
-- and it says so with app.erasing_profile = 'on'.
CREATE FUNCTION medal_award_is_kept() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  IF TG_OP = 'DELETE' AND COALESCE(current_setting('app.erasing_profile', true), '') = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'a medal award is never changed or taken back';
END $$;
CREATE TRIGGER medal_award_kept
  BEFORE UPDATE OR DELETE ON medal_award
  FOR EACH ROW EXECUTE FUNCTION medal_award_is_kept();

ALTER TABLE medal_award ENABLE ROW LEVEL SECURITY;
ALTER TABLE medal_award FORCE ROW LEVEL SECURITY;
CREATE POLICY medal_award_isolation ON medal_award
  USING (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()))
  WITH CHECK (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()));
