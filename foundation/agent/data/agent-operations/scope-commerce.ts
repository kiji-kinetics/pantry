import type { Variant } from "@kiji-kinetics/type-utils";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { Result } from "@kiji-kinetics/kernel/result";
import type {
  AgentResponsibilityScope,
  AgentResponsibilityScopePublicationEvidence,
} from "../agent-operations";

export type PublishedResourceBoundaryError =
  | Readonly<{
      readonly code:
        | "invalid_reference"
        | "not_published"
        | "organisation_mismatch"
        | "merchant_mismatch"
        | "unavailable";
    }>
  | Readonly<{
      readonly code: "revision_conflict";
      readonly expected: number;
      readonly actual: number;
    }>;

export type ResponsibilityScopeCommerce = Readonly<{
  parseRelationship(
    raw: unknown,
  ): Variant<AgentResponsibilityScope, "relationship">["relationship"] | null;
  parseListEntry(
    raw: unknown,
  ): Variant<AgentResponsibilityScope, "commerce_list_entry">["entry"] | null;
  parseSelectorQuery(
    raw: unknown,
  ):
    | Variant<AgentResponsibilityScope, "saved_selector">["selector"]["query"]
    | null;
  resolvePublishedScope(
    input: Readonly<{
      env: Env;
      organisationId: OrganisationId;
      merchantId: string;
      scope: AgentResponsibilityScope;
    }>,
  ): Promise<
    Result<
      AgentResponsibilityScopePublicationEvidence,
      PublishedResourceBoundaryError
    >
  >;
  evidenceMatchesScope(
    scope: AgentResponsibilityScope,
    evidence: AgentResponsibilityScopePublicationEvidence,
  ): boolean;
}>;

export const responsibilityScopeCommerce =
  definePort<ResponsibilityScopeCommerce>("responsibility_scope_commerce");
