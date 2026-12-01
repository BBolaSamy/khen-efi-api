-- S-104: the API's traffic per Cairo day, for the dashboard (owner, 1 December 2026: a daily
-- counters table, kept 400 days, with no IP and no user). One row per day, client app, method,
-- route template (never the path itself, which can carry ids) and status class. No church and
-- no person: these are the server's counts, not anyone's data.
CREATE TABLE request_count (
  day          date     NOT NULL,
  client_app   text     NOT NULL,
  method       text     NOT NULL,
  route        text     NOT NULL,
  status_class smallint NOT NULL CHECK (status_class BETWEEN 1 AND 5),
  requests     integer  NOT NULL DEFAULT 0 CHECK (requests >= 0),
  total_ms     bigint   NOT NULL DEFAULT 0 CHECK (total_ms >= 0),
  PRIMARY KEY (day, client_app, method, route, status_class)
);
