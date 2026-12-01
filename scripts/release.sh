#!/usr/bin/env bash
# CD from your own machine (design section 15: no registry, and GitHub Actions never deploys).
#
#   npm run release -- staging                  # the tip of the local `staging` branch
#   npm run release -- production               # what `main` holds, already proven on staging
#   npm run release -- history staging          # every release on that server, oldest first
#   npm run release -- rollback staging <sha>   # an earlier release still kept on the server
#   npm run release -- rollback production <sha>
#
# Staging: every check runs on a clean checkout of the commit (scripts/ci.sh), with the
# contract compared against what staging runs now; then the commit's source is sent to the
# staging server, which builds the image and deploys it (khen-efi-infra compose/release/release.sh).
# Production: no rebuild. The image staging built for the same code is copied from staging to
# production through this machine, after you type "production" to approve.
#
# The servers, in .env (ignored by git) or the environment:
#   RELEASE_STAGING_SSH=deploy@<staging ip or host>
#   RELEASE_PRODUCTION_SSH=deploy@<production ip or host>
set -euo pipefail
cd "$(dirname "$0")/.."

REMOTE=/opt/core/release/release.sh

log() { printf '\n[release] %s\n' "$*"; }
die() {
  printf '[release] %s\n' "$*" >&2
  exit 1
}

setting() {
  local name="$1" value="${!1:-}"
  if [ -z "$value" ] && [ -f .env ]; then
    value="$(grep -E "^${name}=" .env | tail -n 1 | cut -d= -f2- || true)"
  fi
  [ -n "$value" ] || die "$name is not set (in .env or the environment)"
  printf '%s' "$value"
}

remote() {
  local host="$1"
  shift
  ssh -o BatchMode=yes "$host" "$REMOTE" "$@"
}

confirm_production() {
  local sha="$1" now="$2"
  printf '\nProduction will run %s\n  %s\nIt runs now: %s\n' \
    "$sha" "$(git log -1 --format='%s (%an, %ad)' --date=short "$sha")" "${now:-nothing yet}"
  printf 'Type "production" to approve: '
  local answer
  read -r answer
  [ "$answer" = "production" ] || die "not approved; nothing was changed"
}

verify_on_clean_checkout() {
  local sha="$1" base="$2" dir
  dir="$(mktemp -d "${TMPDIR:-/tmp}/core-release.XXXXXX")"
  # shellcheck disable=SC2064 # expand now: the path is fixed for this run.
  trap "git worktree remove --force '$dir' >/dev/null 2>&1 || true" EXIT
  git worktree add --detach "$dir" "$sha" >/dev/null
  if [ -f .env ]; then cp .env "$dir/.env"; fi
  log "checks on a clean checkout of $sha (contract compared with ${base})"
  (cd "$dir" && npm ci --no-audit --no-fund && OPENAPI_BASE_REF="$base" bash scripts/ci.sh)
}

release_staging() {
  local host sha now base
  host="$(setting RELEASE_STAGING_SSH)"
  sha="$(git rev-parse --verify 'staging^{commit}')"
  now="$(remote "$host" current | tr -d '[:space:]')"
  if [ "$now" = "$sha" ]; then
    log "staging already runs $sha"
    return 0
  fi
  # The contract must stay compatible with what staging runs now; the first release compares
  # with itself.
  if [ -n "$now" ] && git cat-file -e "${now}^{commit}" 2>/dev/null; then base="$now"; else base="$sha"; fi

  verify_on_clean_checkout "$sha" "$base"

  log "sending the source of $sha to staging, which builds the image"
  git archive --format=tar "$sha" | remote "$host" build "$sha"
  log "deploying $sha on staging"
  remote "$host" deploy "$sha"
  log "staging runs $sha"
}

release_production() {
  local staging production tree sha="" line candidate now
  staging="$(setting RELEASE_STAGING_SSH)"
  production="$(setting RELEASE_PRODUCTION_SSH)"
  tree="$(git rev-parse --verify 'main^{tree}')"

  # The newest release on staging whose code is exactly main's (a merge commit has another
  # sha but the same tree).
  while read -r line; do
    candidate="${line##* }"
    if git cat-file -e "${candidate}^{commit}" 2>/dev/null &&
      [ "$(git rev-parse "${candidate}^{tree}")" = "$tree" ]; then
      sha="$candidate"
    fi
  done < <(remote "$staging" history)
  [ -n "$sha" ] || die "main's code was never released on staging: release staging first, then merge into main"

  now="$(remote "$production" current | tr -d '[:space:]')"
  if [ "$now" = "$sha" ]; then
    log "production already runs $sha"
    return 0
  fi
  confirm_production "$sha" "$now"

  log "copying the image of $sha from staging to production (no rebuild)"
  remote "$staging" save "$sha" | remote "$production" load
  log "deploying $sha on production"
  remote "$production" deploy "$sha"
  log "production runs $sha"
}

rollback() {
  local env="${1:-}" sha="${2:-}" host now
  [[ "$sha" =~ ^[0-9a-f]{40}$ ]] || die "rollback needs the environment and a full sha from: npm run release -- history <env>"
  case "$env" in
    staging) host="$(setting RELEASE_STAGING_SSH)" ;;
    production)
      host="$(setting RELEASE_PRODUCTION_SSH)"
      now="$(remote "$host" current | tr -d '[:space:]')"
      confirm_production "$sha" "$now"
      ;;
    *) die "rollback staging|production <sha>" ;;
  esac
  # Migrations are written to stay compatible with the previous release (add before remove),
  # so going back needs no database change.
  remote "$host" deploy "$sha"
}

case "${1:-}" in
  staging) release_staging ;;
  production) release_production ;;
  rollback) rollback "${2:-}" "${3:-}" ;;
  history)
    case "${2:-}" in
      staging) remote "$(setting RELEASE_STAGING_SSH)" history ;;
      production) remote "$(setting RELEASE_PRODUCTION_SSH)" history ;;
      *) die "history staging|production" ;;
    esac
    ;;
  *) die "usage: npm run release -- staging | production | history <env> | rollback <env> <sha>" ;;
esac
