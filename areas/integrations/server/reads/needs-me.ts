import { listIntegrationAccounts } from "@kiji-kinetics/connections/data/integration-account";
import type { Env } from "@kiji-kinetics/kernel/env";
import { needsMe, type NeedsMePart } from "@kiji-kinetics/operations/needs-me";
import { roleMayConfigure } from "@kiji-kinetics/tenancy/data/control-plane";

/** The parts of the integrations in "what needs me" (FND-12). */
export const integrationsNeedsMe: readonly NeedsMePart<Env>[] = [
  {
    id: "integration_fault",
    role: "viewer",
    readers: "page_roles",
    run: async ({ scope, member }) => {
      const accounts = await listIntegrationAccounts({
        db: scope.database,
        organisationId: scope.organisationId,
      });
      return needsMe(
        "integrations",
        roleMayConfigure(member.role),
        accounts.flatMap(
          ({ integrationAccountId, provider, lifecycle, updatedAt }) =>
            lifecycle.kind === "reauth_required" ||
            lifecycle.kind === "degraded"
              ? [
                  {
                    id: integrationAccountId,
                    what: `${provider}: ${lifecycle.kind === "degraded" ? "works in part" : "sign in again"} (${lifecycle.reasonCode})`,
                    since: updatedAt,
                  },
                ]
              : [],
        ),
      );
    },
  },
];
