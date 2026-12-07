#!/bin/bash
# Stop hook: format, then lint + type-check every changed file before the agent
# finishes, however it was edited (Edit/Write, or a shell script, which the
# PostToolUse hook never sees). Exit 2 sends the errors back once.
INPUT=$(cat)
ROOT="${CLAUDE_PROJECT_DIR:-$(cd "$(dirname "$0")/../.." && pwd)}"
cd "$ROOT" || exit 0
# second stop in a row: report, don't loop
ACTIVE=$(echo "$INPUT" | jq -r '.stop_hook_active // false')

ALL=$( { git diff --name-only HEAD; git ls-files --others --exclude-standard; } 2>/dev/null | sort -u)
EXISTING=$(echo "$ALL" | while read -r f; do [[ -f "$f" ]] && echo "$f"; done)
# shellcheck disable=SC2086
[[ -n "$EXISTING" ]] && npx oxfmt --no-error-on-unmatched-pattern $EXISTING >/dev/null 2>&1
CHANGED=$(echo "$ALL" | grep -E '\.(ts|tsx|js|jsx)$')
[[ -z "$CHANGED" ]] && exit 0

OUT=""
for PKG in frontend backend packages/*; do
  FILES=$(echo "$CHANGED" | grep "^$PKG/" | sed "s#^$PKG/##" | while read -r f; do
    [[ -f "$PKG/$f" ]] && echo "$f"; done)
  [[ -z "$FILES" ]] && continue
  # shellcheck disable=SC2086
  if ! RES=$(cd "$PKG" && npx oxlint --type-aware --type-check --format agent $FILES 2>&1); then
    OUT+=$(echo "$RES" | grep -v -i browserslist | sed "s#^#$PKG/#")$'\n'
  fi
done
[[ -z "$OUT" ]] && exit 0
echo "Lint/type errors in changed files — fix before finishing:" >&2
echo "$OUT" >&2
[[ "$ACTIVE" == "true" ]] && exit 0
exit 2
