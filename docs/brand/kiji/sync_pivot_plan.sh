#!/usr/bin/env bash
# Sync docs/brand/kiji/pivot-plan.md to the Kiji Kinetics Google Doc (Tab t.0).
# Requires the gdocs CLI (from the Antigravity gdocs plugin).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DOC_ID="1u72uwQg70SCWfLg8G8G2es_9OAUPUIRRh8iQUGk33es"
TAB_ID="t.0"
MD_FILE="$SCRIPT_DIR/pivot-plan.md"

if [[ "${1:-}" == "--pull" ]]; then
  gdocs readonly read "$DOC_ID" --tab "$TAB_ID"
  exit 0
fi

gdocs mutate import-md "$MD_FILE" --update "$DOC_ID" --tab "$TAB_ID" --auto-fit-tables
