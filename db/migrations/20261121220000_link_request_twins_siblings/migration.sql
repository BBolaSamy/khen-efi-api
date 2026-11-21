-- S-034: a join can end in the twin question, and a link can come from a sibling suggestion.
-- Widening a CHECK and adding a column with a default: no existing row changes meaning.

ALTER TABLE link_request DROP CONSTRAINT link_request_state_check;
ALTER TABLE link_request ADD CONSTRAINT link_request_state_check
  CHECK (state IN ('provisional', 'pending', 'approved', 'rejected', 'not_found', 'question'));

ALTER TABLE link_request ADD COLUMN source text NOT NULL DEFAULT 'join'
  CHECK (source IN ('join', 'sibling'));
