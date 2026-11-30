-- S-087: sacrament dates from Church Admin for a person the Core does not hold yet are kept,
-- as users and assignments are, and recorded when the person arrives. Widens a check only.
ALTER TABLE pending_record DROP CONSTRAINT pending_record_kind_check;
ALTER TABLE pending_record ADD CONSTRAINT pending_record_kind_check
  CHECK (kind IN ('user', 'assignment', 'sacraments'));
