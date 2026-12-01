#!/usr/bin/env bash
# CI on your own machine (design section 15; npm run pre-pr runs it before every push). Every check a change
# must pass before it merges into staging, the same list `npm run check:all` runs. Starts the
# local database and the Auth Emulator if they are not running, and stops what it started.
#
#   npm run ci
#   OPENAPI_BASE_REF=<sha> npm run ci     # compare the contract with that commit (release does)
#   bash scripts/ci.sh check:all postman:record   # other npm scripts, same database and emulator
set -euo pipefail
cd "$(dirname "$0")/.."

[ -f .env ] || cp .env.example .env

# Each background job gets its own process group, so stopping it stops npm's children too.
set -m
started=()
cleanup() {
  for pid in ${started[@]+"${started[@]}"}; do kill -- "-$pid" 2>/dev/null || true; done
}
trap cleanup EXIT

port_open() {
  node -e "require('net').connect($1,'127.0.0.1').on('connect',()=>process.exit(0)).on('error',()=>process.exit(1))"
}

wait_for() {
  local port="$1" name="$2" tries="$3"
  for _ in $(seq 1 "$tries"); do
    port_open "$port" && return 0
    sleep 2
  done
  echo "ci: $name did not start on port $port" >&2
  exit 1
}

if ! port_open 5432; then
  echo "ci: starting the local database (npm run db:local)"
  npm run -s db:local >.ci-db.log 2>&1 &
  started+=("$!")
  wait_for 5432 "PostgreSQL" 60
fi

if ! port_open 9099; then
  echo "ci: starting the Firebase Auth Emulator (npm run emulator:auth)"
  npm run -s emulator:auth >.ci-emulator.log 2>&1 &
  started+=("$!")
  wait_for 9099 "the Auth Emulator" 90
fi

[ "$#" -gt 0 ] || set -- check:all
for script in "$@"; do
  echo "ci: npm run $script"
  npm run "$script"
done
echo "ci: passed ($*)"
