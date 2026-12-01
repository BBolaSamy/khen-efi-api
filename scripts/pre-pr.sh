#!/usr/bin/env bash
# The pre-PR check (S-103): every check CI runs, on your own machine, before a push or a pull
# request. GitHub Actions runs only when started by hand, so no minutes go to what a laptop can
# do (the owner, 1 December 2026).
#
#   npm run pre-pr
#
# It checks the committed files only, so commit first. On success it records the commit's tree
# in .git/pre-pr-ok; the pre-push hook (scripts/hooks/pre-push, turned on by npm install) then
# lets that commit through, and any commit with the same files, such as a --no-ff merge of it.
# Emergency exit, to be explained in the pull request: git push --no-verify
set -euo pipefail
# A broken git first on PATH (an x86 build on an arm64 Mac) falls back to the system one.
git --version >/dev/null 2>&1 || PATH="/usr/bin:$PATH"
cd "$(dirname "$0")/.."

if [ -n "$(git status --porcelain)" ]; then
  echo "pre-pr: commit or stash your changes first: the check must see exactly what you push" >&2
  exit 1
fi
tree="$(git rev-parse 'HEAD^{tree}')"

bash scripts/ci.sh

ok="$(git rev-parse --git-path pre-pr-ok)"
{
  cat "$ok" 2>/dev/null || true
  echo "$tree"
} | tail -n 50 >"$ok.new"
mv "$ok.new" "$ok"
echo "pre-pr: passed for $(git rev-parse --short HEAD); you can push it"
