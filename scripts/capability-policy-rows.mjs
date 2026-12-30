import { CAPABILITY_CATALOGUE } from "../foundation/authority/authorization/capability-catalogue.ts";

export const POLICY_TABLE = "organisation_capability_policy";

export function catalogueValues() {
  return CAPABILITY_CATALOGUE.map(
    ({ capabilityId, capabilityVersion }) =>
      `  ('${capabilityId}', ${Number(capabilityVersion)})`,
  ).join(",\n");
}

export const MISSING_POLICY_QUERY = `
SELECT o.organisation_id AS organisation_id, c.capability_id AS capability_id
FROM organisation o
CROSS JOIN (
  SELECT column1 AS capability_id, column2 AS capability_version FROM (VALUES
${catalogueValues()}
  )
) AS c
LEFT JOIN ${POLICY_TABLE} p
  ON p.organisation_id = o.organisation_id
  AND p.capability_id = c.capability_id
  AND p.capability_version = c.capability_version
WHERE p.organisation_id IS NULL AND o.status <> 'purged'
ORDER BY o.organisation_id, c.capability_id`;
