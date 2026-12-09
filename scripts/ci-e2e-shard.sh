#!/usr/bin/env bash
# Runs one shard of the Platform journeys in CI: the jobs edge-journeys and
# robot-journeys of .github/workflows/pantry.yml.
#
#   SHARD            <index>/<count>
#   JOURNEY_FILES    the chosen files; none runs every journey of the lane
#   PANTRY_E2E_LANE  edge or robots (workers/platform/tests/e2e-shards.ts)
#
# A shard that prints nothing for 4 minutes is stopped, with a list of the
# runner's processes (scripts/ci-stall-guard.sh). A shard prints a line each
# few seconds; the longest silence of a good shard was 63 s. A stopped shard
# runs one more time: a shard stalled with no failed journey in runs
# 45107749694 and 46384319062, and passed after that.
set -u

attempt() {
  # shellcheck disable=SC2086
  bash scripts/ci-stall-guard.sh 240 \
    pnpm --filter @kiji-kinetics/platform exec \
    vitest run --config vitest.e2e.config.ts --shard="$SHARD" ${JOURNEY_FILES:-}
}

attempt && exit 0
status=$?
[ "$status" -eq 124 ] || exit "$status"
echo "::warning title=Stalled shard::The shard printed nothing for 240 seconds. It runs one more time."
attempt
