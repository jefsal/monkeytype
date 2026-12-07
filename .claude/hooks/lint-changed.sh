#!/bin/bash
# Stop hook: lint + type-check every changed ts/tsx/js file before the agent
# finishes, however it was edited (Edit/Write, or a shell script, which the
# PostToolUse hook never sees). Exit 2 sends the errors back once.
INPUT=$(cat)
ROOT="${CLAUDE_PROJECT_DIR:-$(cd "$(dirname "$0")/../.." && pwd)}"
cd "$ROOT" || exit 0
# second stop in a row: report, don't loop
ACTIVE=$(echo "$INPUT" | jq -r '.stop_hook_active // false')

CHANGED=$( { git diff --name-only HEAD; git ls-files --others --exclude-standard; } 2>/dev/null |
  grep -E '\.(ts|tsx|js|jsx)$' | sort -u)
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
