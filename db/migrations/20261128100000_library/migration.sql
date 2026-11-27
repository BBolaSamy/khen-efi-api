-- S-082: the church library (owner, 27 November 2026). The priest adds a book from Church
-- Admin as a Google Drive link with its details; the Core keeps the link only, never a file.
-- Each book is for the whole church or for the stages the priest chose. Additive only.

-- 1. The books of a church. No personal data: readable inside the church, written by system
--    work only (the priest's route checks his role, then runs as system work for his church).
CREATE TABLE library_book (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid        NOT NULL REFERENCES tenant (id),
  op_id         uuid        NOT NULL,
  title         text        NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  author        text        CHECK (char_length(author) <= 200),
  category      text        CHECK (char_length(category) <= 100),
  pages         integer     CHECK (pages BETWEEN 1 AND 10000),
  note          text        CHECK (char_length(note) <= 500),
  drive_url     text        NOT NULL CHECK (char_length(drive_url) <= 500),
  drive_file_id text        NOT NULL,
  -- Empty: the whole church. Otherwise the stages of the programs (child, prep, ...).
  stages        text[]      NOT NULL DEFAULT '{}',
  added_by      uuid        NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  removed_at    timestamptz,
  removed_by    uuid,
  CONSTRAINT library_book_tenant_id_op_id_key UNIQUE (tenant_id, op_id)
);
CREATE INDEX library_book_tenant_id_created_at_idx ON library_book (tenant_id, created_at);
ALTER TABLE library_book ENABLE ROW LEVEL SECURITY;
ALTER TABLE library_book FORCE ROW LEVEL SECURITY;
CREATE POLICY library_book_isolation ON library_book
  USING (tenant_id = app_tenant_id())
  WITH CHECK (tenant_id = app_tenant_id() AND app_is_system());

-- 2. A profile's reading of a book: opened (the first time it opened the link), the page it
--    reached, finished. The profile's own row; servants see counts only.
CREATE TABLE library_reading (
  tenant_id   uuid        NOT NULL REFERENCES tenant (id),
  profile_id  uuid        NOT NULL,
  book_id     uuid        NOT NULL REFERENCES library_book (id) ON DELETE CASCADE,
  opened_at   timestamptz NOT NULL DEFAULT now(),
  page        integer     CHECK (page BETWEEN 1 AND 10000),
  finished_at timestamptz,
  last_op_id  uuid        NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT library_reading_pkey PRIMARY KEY (profile_id, book_id),
  CONSTRAINT library_reading_profile_id_tenant_id_fkey FOREIGN KEY (profile_id, tenant_id)
    REFERENCES profile (id, tenant_id) ON DELETE CASCADE
);
CREATE INDEX library_reading_book_id_idx ON library_reading (book_id);
ALTER TABLE library_reading ENABLE ROW LEVEL SECURITY;
ALTER TABLE library_reading FORCE ROW LEVEL SECURITY;
CREATE POLICY library_reading_isolation ON library_reading
  USING (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()))
  WITH CHECK (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()));

-- 3. The library is a feature: on for the church, a church may turn it off.
INSERT INTO feature (key, name, min_app_version) VALUES ('library', 'المكتبة', NULL);
INSERT INTO feature_default (scope, scope_ref, feature_key, enabled) VALUES
  ('church', '', 'library', true);
