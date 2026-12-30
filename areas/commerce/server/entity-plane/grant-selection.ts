import { parseSystemEntityRef } from "@kiji-kinetics/commerce-client";
import type {
  CommerceGrantSelection,
  CommerceGrantSelectionError,
} from "@kiji-kinetics/authority/authorization/access-grants/commerce-grant-selection";
import type { AccessGrant } from "@kiji-kinetics/authority/authorization/access-grants/types";
import {
  requestableReadScope,
  type RequestableEntityTypeRead,
} from "@kiji-kinetics/authority/authorization/requestable-capabilities";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { CommerceContextAssemblyError } from "@kiji-kinetics/area-commerce-contract/server/read-errors";
import { selectNamedCommerceQuerySourceGrant } from "./context-read";
import { parseCommerceGraphQuery } from "./routes";

export const COMMERCE_GRANT_SELECTION: CommerceGrantSelection = {
  selectRequestableReadGrant({ read, ...input }) {
    const query = parseCommerceGraphQuery(requestableReadQuery(read));
    if (!query.ok) return { ok: false, error: { code: "unavailable" } };
    return selected(
      selectNamedCommerceQuerySourceGrant({
        ...input,
        query: query.value,
        allowedSensitivity: "internal",
      }),
    );
  },
  selectRecordGrant({ recordType, recordId, ...input }) {
    return selected(
      selectNamedCommerceQuerySourceGrant({
        ...input,
        query: {
          kind: "entity_by_ref",
          reference: parseSystemEntityRef(recordType, recordId),
          traversal: { maxDepth: 0, resultLimit: 1 },
          filter: null,
        },
        allowedSensitivity: "public",
      }),
    );
  },
};

function selected(
  result: Result<AccessGrant, CommerceContextAssemblyError>,
): Result<AccessGrant, CommerceGrantSelectionError> {
  if (result.ok) return result;
  return {
    ok: false,
    error: {
      code:
        result.error.code === "commerce_context_authority_denied"
          ? "denied"
          : "unavailable",
    },
  };
}

function requestableReadQuery(read: RequestableEntityTypeRead): unknown {
  const scope = requestableReadScope(read);
  switch (scope.kind) {
    case "entity_type":
      return {
        kind: "entity_type_page",
        entityTypeId: { origin: "system", typeId: scope.typeId },
        filter: { kind: "all" },
        sorts: [],
        pagination: { limit: 1, cursor: null },
        traversal: { maxDepth: 0, resultLimit: 1 },
      };
    case "commerce_list":
      return {
        kind: "commerce_list_page",
        listId: scope.listId,
        filter: { kind: "all" },
        sorts: [],
        pagination: { limit: 1, cursor: null },
      };
  }
}
