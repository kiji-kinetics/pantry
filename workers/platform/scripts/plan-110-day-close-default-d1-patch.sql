-- Plan 110 phase 2: "Read the shop's day" and "Propose the close of the day"
-- are part of the access defaults of an Organisation. A new Organisation gets
-- the two capabilities enabled and a grant for the owner, the admins and the
-- operators, the people who close the day on the Close the day sheet. This
-- patch gives the same to each Organisation that exists. Apply it to each
-- bound regional database with the release. It is safe to repeat.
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
WHERE capability_id IN ('cafe.shop_day.read', 'cafe.shop_day.close')
  AND capability_version = 1
  AND mode = 'disabled'
  AND json_extract(provenance_json, '$.kind') IN ('cutover_disabled', 'baseline');

-- A grant that exists stays as it is, also a revoked one.
INSERT INTO access_grant (
  organisation_id, grant_id, subject_json, target_json, lifecycle,
  revision, reason, provenance_json, changed_at
)
SELECT o.organisation_id,
  'grant_baseline_' || r.role || '_' || c.name,
  json_object('kind', 'organisation_role', 'role', r.role),
  json_object(
    'kind', 'platform_capability',
    'capabilityId', c.capability_id,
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
CROSS JOIN (
  SELECT column1 AS name, column2 AS capability_id FROM (VALUES
    ('shop_day_read', 'cafe.shop_day.read'),
    ('shop_day_close', 'cafe.shop_day.close')
  )
) AS c
-- A purged Organisation has no access rows: the purge erased them.
WHERE o.status <> 'purged'
ON CONFLICT (organisation_id, grant_id) DO NOTHING;
