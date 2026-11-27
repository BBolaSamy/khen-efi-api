-- S-085: the push for a new book says what the priest writes (owner, 27 November 2026).
-- Null: a generic text. Additive only.
ALTER TABLE library_book ADD COLUMN notify_text text CHECK (char_length(notify_text) <= 200);
