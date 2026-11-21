#!/bin/sh
# Runs once, when the data volume is empty.
# core_owner owns the schema and runs migrations.
# core_app is what the service connects as: it owns nothing, so row-level
# security policies apply to it.
set -eu

psql -v ON_ERROR_STOP=1 \
  -v owner_pw="$OWNER_DB_PASSWORD" \
  -v app_pw="$APP_DB_PASSWORD" \
  --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'EOSQL'
CREATE ROLE core_owner LOGIN PASSWORD :'owner_pw';
CREATE ROLE core_app LOGIN PASSWORD :'app_pw' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;

ALTER DATABASE core OWNER TO core_owner;
ALTER SCHEMA public OWNER TO core_owner;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO core_app;

-- Everything core_owner creates later is usable by core_app, but not owned by it.
ALTER DEFAULT PRIVILEGES FOR ROLE core_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO core_app;
ALTER DEFAULT PRIVILEGES FOR ROLE core_owner IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO core_app;
EOSQL
