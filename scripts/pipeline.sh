#!/usr/bin/env bash
# The whole local pipeline, infrastructure and backend, in one command (design section 15:
# GitHub Actions runs the checks; this also packages). The end product is the hand-off for the app developers: the Postman
# collection with real recorded responses, its environments, the guide and openapi.json,
# zipped in out/.
#
#   npm run pipeline
#
# Stages, each must pass before the next:
#   1. infra    khen-efi-infra's scripts/check.sh (Terraform, Ansible, Compose, shellcheck)
#   2. backend  every check of `npm run ci`, then the end-to-end journey recorded into the
#               Postman collection (npm run postman:record), on the same database and emulator
#   3. image    the Docker image built for linux/amd64, as the servers run it
#   4. package  out/makhdoum-app-<date>-<commit>.zip and out/church-admin-<date>-<commit>.zip
#
# Needs Node, Java 21 (the Auth Emulator) and Docker running. khen-efi-infra (or core-infra, its old name) is expected next to
# this repository; set CORE_INFRA_DIR to point elsewhere.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$PATH:$HOME/.docker/bin:/Applications/Docker.app/Contents/Resources/bin"

INFRA="${CORE_INFRA_DIR:-}"
if [ -z "$INFRA" ]; then
  # The repository was core-infra before 1 December 2026; either checkout name works.
  for candidate in ../khen-efi-infra ../core-infra; do
    if [ -x "$candidate/scripts/check.sh" ]; then INFRA="$candidate" && break; fi
  done
fi
started_at=$SECONDS
timings=()

die() {
  printf '\npipeline: %s\n' "$*" >&2
  exit 1
}
stage() {
  printf '\n==================== %s ====================\n' "$*"
  stage_started=$SECONDS
}
stage_done() { timings+=("$1 $((SECONDS - stage_started))s"); }

[ -x "$INFRA/scripts/check.sh" ] || die "khen-efi-infra not found next to this repository (set CORE_INFRA_DIR)"
command -v docker >/dev/null 2>&1 || die "Docker is not installed"
docker info >/dev/null 2>&1 || die "Docker is not running: open Docker Desktop and try again"

commit="$(git rev-parse --short HEAD)"
version="$(git rev-parse HEAD)"
if [ -n "$(git status --porcelain -- . ':!docs/api' ':!openapi.json')" ]; then
  commit="$commit-dirty"
  version="$version-dirty"
fi

stage "1/4 infra (khen-efi-infra)"
bash "$INFRA/scripts/check.sh"
stage_done infra

stage "2/4 backend: every check, then the Postman collection"
bash scripts/ci.sh check:all postman:record
stage_done backend

stage "3/4 image (linux/amd64)"
docker build --platform linux/amd64 -t core-api:pipeline --build-arg "APP_VERSION=$version" .
stage_done image

stage "4/4 package for the app developers"
# One package per app (S-091): each team gets only its own guide and collection.
# package <app key> <title>
package() {
  local app="$1" title="$2" out
  out="out/$app-$(date +%Y%m%d)-$commit"
  rm -rf "$out" "$out.zip"
  mkdir -p "$out"
  cp "docs/api/$app.postman_collection.json" "docs/api/$app.md" docs/api/local.postman_environment.json \
    docs/api/staging.postman_environment.json openapi.json "$out/"
  # Church Admin's backend developer also gets his one-page brief (S-098).
  local brief="docs/api/$app-backend.md" brief_row=""
  if [ -f "$brief" ]; then
    cp "$brief" "$out/"
    brief_row="| \`$app-backend.md\` | The one-page brief for the backend developer: what he gets, builds and sends back |"
  fi
  cat >"$out/HANDOFF.md" <<EOF
# Khen Efi Core API for $title

Commit \`$version\`, built $(date -u +%Y-%m-%dT%H:%MZ) by \`npm run pipeline\`: every check
passed and every example in the collection is a real response recorded from the end-to-end
journey.

| File | Use |
| --- | --- |
| \`$app.md\` | The guide: start here |
| \`$app.postman_collection.json\` | Import into Postman: this app's requests, grouped by flow, with recorded responses |
| \`staging.postman_environment.json\` | Base URL and variables for the staging server |
| \`local.postman_environment.json\` | The same for a backend running on your own machine |
| \`openapi.json\` | The contract. Swagger UI on staging: \`<base_url>/docs\` |
$brief_row
EOF
  (cd out && zip -qr "$(basename "$out").zip" "$(basename "$out")")
  rm -rf "$out"
  packages+=("$PWD/$out.zip")
}
packages=()
package makhdoum-app "the makhdoum app"
package church-admin "Church Admin (the app and its backend)"
stage_done package

printf '\n==================== done in %ss ====================\n' "$((SECONDS - started_at))"
printf '  %s\n' "${timings[@]}"
printf '\nHand-off:\n'
printf '  %s\n' "${packages[@]}"
if [ -n "$(git status --porcelain -- docs/api openapi.json)" ]; then
  printf 'The collection or the contract changed: commit docs/api and openapi.json.\n'
fi
