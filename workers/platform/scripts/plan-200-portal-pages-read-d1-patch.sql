-- Plan 200 wave 2: "Read the pages of the person who asked" is a part of the
-- access defaults of an Organisation. A new Organisation gets the capability
-- enabled and a grant for each role, because each read keeps the lowest role
-- of its page. This patch gives the same to each Organisation that exists.
-- Apply it to each bound regional database with the release, after the
-- catalogue backfill. It is safe to repeat.
--
-- A capability that a person changed keeps its value: only a row that the
-- catalogue backfill or the earlier defaults wrote as disabled changes.
UPDATE organisation_capability_policy
SET mode = 'enabled',
    provenance_json = json_object(
      'kind', 'baseline',
      'profile', 'read_and_propose',
      'profileVersion', 1,
      'materializationReceiptId', 'plan-200-portal-pages-read'
    ),
    revision = revision + 1,
    changed_at = unixepoch() * 1000
WHERE capability_id = 'portal.pages.read'
  AND capability_version = 1
  AND mode = 'disabled'
  AND json_extract(provenance_json, '$.kind') IN ('cutover_disabled', 'baseline');

-- A grant that exists stays as it is, also a revoked one.
INSERT INTO access_grant (
  organisation_id, grant_id, subject_json, target_json, lifecycle,
  revision, reason, provenance_json, changed_at
)
SELECT o.organisation_id,
  'grant_baseline_' || r.role || '_portal_pages_read',
  json_object('kind', 'organisation_role', 'role', r.role),
  json_object(
    'kind', 'platform_capability',
    'capabilityId', 'portal.pages.read',
    'capabilityVersion', 1
  ),
  'active', 1, NULL,
  json_object(
    'kind', 'baseline',
    'profile', 'read_and_propose',
    'profileVersion', 1,
    'materializationReceiptId', 'plan-200-portal-pages-read'
  ),
  unixepoch() * 1000
FROM organisation o
CROSS JOIN (
  SELECT column1 AS role
  FROM (VALUES ('owner'), ('admin'), ('operator'), ('viewer'))
) AS r
-- A purged Organisation has no access rows: the purge erased them.
WHERE o.status <> 'purged'
ON CONFLICT (organisation_id, grant_id) DO NOTHING;
