-- The owner's tree rules of 27 November 2026 ("قواعد الشجرة الجديدة"): thirty growth stages,
-- each lasting some days without water, and fifteen thirst levels counted by the hour.
-- Fruit and branches are no more (fruit is a stage). Additive only.

-- 1. Version 5 of every program: version 4 with the new tree. The same data is
--    src/modules/programs/domain/tree-rules.ts (TREE_V5); versions 1 to 4 are read with it.
INSERT INTO program_version (program_id, version, definition)
SELECT program_id, 5, jsonb_set(definition, '{tree}', '{"stages":[{"stage":1,"name":"seed","part":1,"parts":2,"from_complete_days":1,"endures_days":7},{"stage":2,"name":"seed","part":2,"parts":2,"from_complete_days":2,"endures_days":7},{"stage":3,"name":"sprout","part":1,"parts":3,"from_complete_days":3,"endures_days":7},{"stage":4,"name":"sprout","part":2,"parts":3,"from_complete_days":5,"endures_days":7},{"stage":5,"name":"sprout","part":3,"parts":3,"from_complete_days":7,"endures_days":7},{"stage":6,"name":"seedling","part":1,"parts":3,"from_complete_days":10,"endures_days":6},{"stage":7,"name":"seedling","part":2,"parts":3,"from_complete_days":14,"endures_days":6},{"stage":8,"name":"seedling","part":3,"parts":3,"from_complete_days":19,"endures_days":6},{"stage":9,"name":"young_tree","part":1,"parts":3,"from_complete_days":25,"endures_days":5},{"stage":10,"name":"young_tree","part":2,"parts":3,"from_complete_days":32,"endures_days":5},{"stage":11,"name":"young_tree","part":3,"parts":3,"from_complete_days":40,"endures_days":5},{"stage":12,"name":"leafy_tree","part":1,"parts":4,"from_complete_days":50,"endures_days":4},{"stage":13,"name":"leafy_tree","part":2,"parts":4,"from_complete_days":61,"endures_days":4},{"stage":14,"name":"leafy_tree","part":3,"parts":4,"from_complete_days":73,"endures_days":4},{"stage":15,"name":"leafy_tree","part":4,"parts":4,"from_complete_days":87,"endures_days":4},{"stage":16,"name":"big_tree","part":1,"parts":5,"from_complete_days":102,"endures_days":4},{"stage":17,"name":"big_tree","part":2,"parts":5,"from_complete_days":119,"endures_days":4},{"stage":18,"name":"big_tree","part":3,"parts":5,"from_complete_days":138,"endures_days":4},{"stage":19,"name":"big_tree","part":4,"parts":5,"from_complete_days":159,"endures_days":4},{"stage":20,"name":"big_tree","part":5,"parts":5,"from_complete_days":182,"endures_days":4},{"stage":21,"name":"fruiting_tree","part":1,"parts":5,"from_complete_days":208,"endures_days":4},{"stage":22,"name":"fruiting_tree","part":2,"parts":5,"from_complete_days":237,"endures_days":4},{"stage":23,"name":"fruiting_tree","part":3,"parts":5,"from_complete_days":270,"endures_days":4},{"stage":24,"name":"fruiting_tree","part":4,"parts":5,"from_complete_days":307,"endures_days":4},{"stage":25,"name":"fruiting_tree","part":5,"parts":5,"from_complete_days":349,"endures_days":4},{"stage":26,"name":"perennial_tree","part":1,"parts":5,"from_complete_days":397,"endures_days":4},{"stage":27,"name":"perennial_tree","part":2,"parts":5,"from_complete_days":452,"endures_days":4},{"stage":28,"name":"perennial_tree","part":3,"parts":5,"from_complete_days":516,"endures_days":4},{"stage":29,"name":"perennial_tree","part":4,"parts":5,"from_complete_days":600,"endures_days":4},{"stage":30,"name":"perennial_tree","part":5,"parts":5,"from_complete_days":730,"endures_days":4}],"thirst_levels":15}'::jsonb)
  FROM program_version
 WHERE version = 4;

-- 2. The complete days of the current tree whose day has closed: the stage follows them and
--    changes only at the nightly close. Existing rows are recalculated by
--    `npm run progress:rebuild` (stages moved from six to thirty).
ALTER TABLE progress ADD COLUMN tree_stage_days integer NOT NULL DEFAULT 0;

-- 3. Tree medals on the thirty stages, at the same number of complete days as before:
--    young tree (25 days, stage 9) and big tree (102 days, stage 16). The two fruit medals
--    become stage medals: the first fruiting tree (stage 21) and the full perennial tree
--    (stage 30). Medals already given stay.
UPDATE medal_def SET condition = '{"type": "tree_stage", "at_least": 9}'  WHERE key = 'tree_seedling';
UPDATE medal_def SET condition = '{"type": "tree_stage", "at_least": 16}' WHERE key = 'tree_big';
UPDATE medal_def SET condition = '{"type": "tree_stage", "at_least": 21}' WHERE key = 'fruit_1';
UPDATE medal_def SET condition = '{"type": "tree_stage", "at_least": 30}' WHERE key = 'fruit_10';
