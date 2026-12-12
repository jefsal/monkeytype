#!/bin/bash
# Stop hook: format, then lint + type-check every changed file before the agent
# finishes, however it was edited (Edit/Write, or a shell script, which the
# PostToolUse hook never sees). Exit 2 sends the errors back once.
INPUT=$(cat)
ROOT="${CLAUDE_PROJECT_DIR:-$(cd "$(dirname "$0")/../.." && pwd)}"
cd "$ROOT" || exit 0
# second stop in a row: report, don't loop
ACTIVE=$(echo "$INPUT" | jq -r '.stop_hook_active // false')

# changed + untracked files that still exist (arrays: paths may have spaces)
EXISTING=()
while IFS= read -r f; do
  [[ -f "$f" ]] && EXISTING+=("$f")
done < <({ git diff --name-only HEAD; git ls-files --others --exclude-standard; } 2>/dev/null | sort -u)
((${#EXISTING[@]})) || exit 0

npx oxfmt --no-error-on-unmatched-pattern -- "${EXISTING[@]}" >/dev/null 2>&1

OUT=""

STYLES=()
for f in "${EXISTING[@]}"; do [[ "$f" =~ \.(css|scss)$ ]] && STYLES+=("$f"); done
if ((${#STYLES[@]})); then
  if ! RES=$(npx stylelint --allow-empty-input -- "${STYLES[@]}" 2>&1); then
    OUT+="$RES"$'\n'
  fi
fi

# group scripts by package dir, so each package's oxlint config applies
pkg_of() {
  case "$1" in
    packages/*/*) echo "$1" | cut -d/ -f1-2 ;;
    frontend/* | backend/*) echo "$1" | cut -d/ -f1 ;;
    *) echo . ;;
  esac
}
SCRIPTS=()
for f in "${EXISTING[@]}"; do [[ "$f" =~ \.(ts|tsx|js|jsx)$ ]] && SCRIPTS+=("$f"); done
PKGS=$(for f in "${SCRIPTS[@]}"; do pkg_of "$f"; done | sort -u)

# no associative arrays: macOS ships bash 3.2
while IFS= read -r PKG; do
  [[ -n "$PKG" ]] || continue
  FILES=()
  for f in "${SCRIPTS[@]}"; do
    [[ "$(pkg_of "$f")" == "$PKG" ]] && FILES+=("${f#"$PKG"/}")
  done
  if ! RES=$(cd "$PKG" && npx oxlint --type-aware --type-check --format agent --no-error-on-unmatched-pattern -- "${FILES[@]}" 2>&1); then
    [[ "$PKG" == "." ]] && PREFIX="" || PREFIX="$PKG/"
    OUT+=$(echo "$RES" | grep -v -i browserslist | sed "s#^#$PREFIX#")$'\n'
  fi
done <<<"$PKGS"

[[ -z "${OUT//[$'\n']/}" ]] && exit 0
echo "Lint/type errors in changed files — fix before finishing:" >&2
echo "$OUT" >&2
[[ "$ACTIVE" == "true" ]] && exit 0
exit 2
