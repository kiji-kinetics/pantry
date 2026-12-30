import type { RequestId } from "@kiji-kinetics/kernel/ids";

export type { PublishedResourceBoundaryError } from "@kiji-kinetics/agent/data/agent-operations/scope-commerce";

export type CafeCommerceAcceptanceFaultRecord = Readonly<{
  schemaVersion: 1;
  requestId: RequestId;
  merchantId: string;
  armedAt: number;
  queueConsumedAt: number | null;
}>;

declare module "@kiji-kinetics/contracts/commerce-parts" {
  interface ContractCommerceParts {
    authorityScope: import("@kiji-kinetics/commerce-contracts").CommerceAuthorityScope;
    readGrantScope: import("@kiji-kinetics/type-utils").Variant<
      import("@kiji-kinetics/commerce-contracts").CommerceAuthorityScope,
      "entity_type" | "commerce_list" | "saved_selector"
    >;
    mutationTarget: import("@kiji-kinetics/commerce-contracts").CommerceMutationTarget;
    entityPlaneProposal: import("@kiji-kinetics/commerce-contracts").CommerceEntityPlaneProposal;
    sourceProvenance: import("@kiji-kinetics/commerce-contracts").SourceProvenance;
  }
}

declare module "@kiji-kinetics/kernel/commerce-type-parts" {
  interface CommerceTypeParts {
    entityPlaneEffect: import("@kiji-kinetics/commerce-contracts").CommerceEntityPlaneEffect;
    relationshipRef: import("@kiji-kinetics/commerce-contracts").CommerceRelationshipRef;
    listEntryRef: import("@kiji-kinetics/commerce-contracts").CommerceListEntryRef;
    graphQuery: import("@kiji-kinetics/commerce-contracts").CommerceGraphQuery;
    entityTypeId: import("@kiji-kinetics/commerce-contracts").CommerceEntityTypeId;
    listId: import("@kiji-kinetics/commerce-contracts").CommerceListId;
    publishedSelector: import("@kiji-kinetics/commerce-contracts").PublishedCommerceSelector;
    entityPlaneObservation: import("@kiji-kinetics/commerce-client").CommerceEntityPlaneObservationV1;
    publishedResourceMetadata: import("@kiji-kinetics/commerce-client").CommerceEntityPlanePublishedResourceMetadataResponse;
  }
}
