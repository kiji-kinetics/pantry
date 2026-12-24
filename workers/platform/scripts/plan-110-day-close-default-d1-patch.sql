-- Plan 110 phase 2: "Propose the close of the day" is part of the access
-- defaults of an Organisation. A new Organisation gets the capability enabled
-- and a grant for the owner, the admins and the operators, the people who close
-- the day on the Close the day sheet. This patch gives the same to each
-- Organisation that exists. Apply it to each bound regional database with the
-- release. It is safe to repeat.
--
-- The first run also covered cafe.shop_day.read, which the catalogue no longer
-- has: plan-200-read-capabilities-drop-d1-patch.sql deletes its rows.
--
-- A capability that a person changed keeps its value: only a row that the
-- catalogue backfill or the earlier defaults wrote as disabled changes.
UPDATE organisation_capability_policy
SET mode = 'enabled',
    provenance_json = json_object(
      'kind', 'baseline',
      'profile', 'read_and_propose',
      'profileVersion', 1,
      'materializationReceiptId', 'plan-110-day-close-default'
    ),
    revision = revision + 1,
    changed_at = unixepoch() * 1000
WHERE capability_id = 'cafe.shop_day.close'
  AND capability_version = 1
  AND mode = 'disabled'
  AND json_extract(provenance_json, '$.kind') IN ('cutover_disabled', 'baseline');

-- A grant that exists stays as it is, also a revoked one.
INSERT INTO access_grant (
  organisation_id, grant_id, subject_json, target_json, lifecycle,
  revision, reason, provenance_json, changed_at
)
SELECT o.organisation_id,
  'grant_baseline_' || r.role || '_shop_day_close',
  json_object('kind', 'organisation_role', 'role', r.role),
  json_object(
    'kind', 'platform_capability',
    'capabilityId', 'cafe.shop_day.close',
    'capabilityVersion', 1
  ),
  'active', 1, NULL,
  json_object(
    'kind', 'baseline',
    'profile', 'read_and_propose',
    'profileVersion', 1,
    'materializationReceiptId', 'plan-110-day-close-default'
  ),
  unixepoch() * 1000
FROM organisation o
CROSS JOIN (
  SELECT column1 AS role FROM (VALUES ('owner'), ('admin'), ('operator'))
) AS r
-- A purged Organisation has no access rows: the purge erased them.
WHERE o.status <> 'purged'
ON CONFLICT (organisation_id, grant_id) DO NOTHING;
