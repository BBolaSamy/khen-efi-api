#!/bin/sh
# Local only: a database for integration tests, set up exactly like `core`, and an
# empty scratch database Prisma uses to compare schema.prisma with the migrations.
set -eu

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'EOSQL'
CREATE DATABASE core_test OWNER core_owner;
CREATE DATABASE core_shadow;
EOSQL

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname core_test <<'EOSQL'
ALTER SCHEMA public OWNER TO core_owner;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO core_app;
ALTER DEFAULT PRIVILEGES FOR ROLE core_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO core_app;
ALTER DEFAULT PRIVILEGES FOR ROLE core_owner IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO core_app;
EOSQL
