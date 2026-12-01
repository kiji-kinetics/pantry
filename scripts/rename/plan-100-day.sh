#!/usr/bin/env bash
# Plan 100: the rename of the freeze day. Run it in a clean worktree at the commit to
# rename, with an empty folder for its lists: bash scripts/rename/plan-100-day.sh <folder>
set -e
git diff --quiet HEAD
git ls-files '*.ts' '*.tsx' '*.mjs' '*.js' '*.jsonc' '*.json' '*.css' '*.md' '*.yml' | xargs grep -lIi purin 2>/dev/null | grep -vE '^(docs/(history|handoffs|evidence|brand)/|docs/(plan|refactor)-|pnpm-lock)' > "$1/touch.txt"
xargs npx prettier --list-different < "$1/touch.txt" > "$1/unformatted.txt" 2>/dev/null || true
node scripts/rename/plan-100-kiji-names.mjs --write | tail -2
sed 's#purin#kiji#g' "$1/touch.txt" > "$1/touch-after.txt"
sed 's#purin#kiji#g' "$1/unformatted.txt" | sort > "$1/unformatted-after.txt"
pnpm install --prefer-offline --no-frozen-lockfile > "$1/install.log" 2>&1
sort "$1/touch-after.txt" | comm -23 - "$1/unformatted-after.txt" | while read -r f; do if [ -f "$f" ]; then echo "$f"; fi; done > "$1/fmt.txt"
xargs npx prettier --write < "$1/fmt.txt" > /dev/null
node scripts/check-layers.mjs --areas --write | tail -1
node scripts/check-clones.mjs --update | tail -1
pnpm install --frozen-lockfile --prefer-offline > "$1/frozen.log" 2>&1 && echo "frozen install passes"
node scripts/rename/plan-100-kiji-names.mjs | tail -1
# A plan file keeps its name, so a link to it must not change.
node scripts/check-doc-links.mjs
