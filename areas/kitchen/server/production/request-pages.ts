import {
  parseAttributeDefinitionId,
  parseAttributeOptionId,
  parseCommerceGraphQuery,
  type CommerceEntityPlaneClient,
} from "@kiji-kinetics/commerce-client";
import type { CommerceFilter } from "@kiji-kinetics/commerce-contracts";
import type { PRODUCTION_REQUEST_STATUSES } from "@kiji-kinetics/commerce-contracts/records/lifecycle-states";

export const PRODUCTION_LIST = "production_requests";

type Status = (typeof PRODUCTION_REQUEST_STATUSES)[number];

export type RequestPlane = Readonly<{
  merchantId: string;
  plane: Pick<CommerceEntityPlaneClient, "query">;
}>;

export function inStatus(status: Status): CommerceFilter {
  return {
    kind: "attribute",
    filter: {
      operator: "equals",
      attributeId: parseAttributeDefinitionId("status"),
      value: { kind: "status", value: parseAttributeOptionId(status) },
    },
  };
}

export function atLocation(
  locationId: string,
  statuses: readonly Status[],
): CommerceFilter {
  const location: CommerceFilter = {
    kind: "attribute",
    filter: {
      operator: "equals",
      attributeId: parseAttributeDefinitionId("location_id"),
      value: { kind: "short_text", value: locationId },
    },
  };
  return {
    kind: "not",
    filter: {
      kind: "any",
      filters: [
        { kind: "not", filter: location },
        {
          kind: "not",
          filter: { kind: "any", filters: statuses.map(inStatus) },
        },
      ],
    },
  };
}

export async function requestPage(
  { merchantId, plane }: RequestPlane,
  filter: CommerceFilter,
  limit: number,
) {
  const page = await plane.query(
    merchantId,
    parseCommerceGraphQuery({
      kind: "commerce_list_page",
      listId: PRODUCTION_LIST,
      filter,
      sorts: [
        {
          field: { kind: "attribute", attributeId: "needed_by" },
          direction: "ascending",
        },
      ],
      pagination: { limit, cursor: null },
    }),
  );
  return page.ok ? page.value : null;
}
