import type { RequestAuthority } from "@kiji-kinetics/contracts";
import type {
  CommerceEntityPlaneClient,
  CommerceEntityPlanePlannedQueryResponse,
} from "@kiji-kinetics/commerce-client";
import type {
  AttributeValueAssignment,
  CommerceEntityPlaneError,
  CommerceEntityRef,
  CommerceGraphQuery,
  CommerceGraphQueryPlanRequest,
  CommerceGraphQueryResult,
  CommerceQueryCapabilityProfile,
  CommerceQueryProjection,
  CommerceReadWatermark,
  CommerceSensitivity,
  CommerceSnapshotRevision,
  MerchantExtensionSchemaRevision,
  PantryCommerceReadAuthority,
  SystemCommerceEntityRef,
} from "@kiji-kinetics/commerce-contracts";
import type { AccessGrant } from "@kiji-kinetics/authority/authorization/access-grants/types";
import type { CommerceSystemError } from "@kiji-kinetics/connections/data/organisation-commerce-system";
import type { MemberReader } from "@kiji-kinetics/control/worker/authorization";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { Result } from "@kiji-kinetics/kernel/result";
import type {
  CommerceContextAssemblyError,
  CommerceGraphReaderError,
  CommerceGraphSourceError,
} from "./read-errors";

type CommerceGraphSourceValue = Omit<
  CommerceGraphQueryResult,
  "merchantRevision"
> &
  Readonly<{
    merchantRevision: CommerceSnapshotRevision | null;
  }>;

export type CommerceGraphCapabilityMetadata = Readonly<{
  organisationId: string;
  merchantId: string;
  merchantRevision: CommerceSnapshotRevision;
  watermark: CommerceReadWatermark;
  capabilities: CommerceQueryCapabilityProfile;
  projection: CommerceQueryProjection;
}>;

export type CommerceGraphRelationshipStepInput = Readonly<{
  planRequest: CommerceGraphQueryPlanRequest;
  plan: import("@kiji-kinetics/commerce-contracts").CommerceQueryPlan;
  frontier: readonly CommerceEntityRef[];
  remaining: number;
}>;

export type CommerceGraphRelationshipStepError =
  | CommerceGraphSourceError
  | Readonly<{
      code: "commerce_cursor_mismatch";
      reason: import("@kiji-kinetics/commerce-contracts").CommerceCursorMismatchReason;
    }>
  | Readonly<{
      code: "commerce_cursor_stale";
      expected: CommerceReadWatermark;
      received: CommerceReadWatermark;
    }>
  | Readonly<{
      code: "commerce_query_unsupported";
      capability: import("@kiji-kinetics/commerce-contracts").CommerceQueryPlanErrorCapability;
    }>
  | Readonly<{ code: "invalid_query" }>;

export type CommerceGraphRelationshipStepResult = Result<
  CommerceGraphSourceValue,
  CommerceGraphRelationshipStepError
>;

export type CommerceGraphPlannedSourceResult = Result<
  CommerceEntityPlanePlannedQueryResponse,
  CommerceGraphSourceError
>;

export type CommerceGraphSourceQueryOptions = Readonly<{
  sensitivityCeiling: CommerceSensitivity;
}>;

export type CommerceGraphHydrationResult = Readonly<{
  merchantRevision: CommerceSnapshotRevision;
  sidecars: readonly CommerceGraphEntityExtensionSidecar[];
}>;

export type CommerceGraphEntityExtensionSidecar = Readonly<{
  entityRef: SystemCommerceEntityRef;
  attributes: readonly AttributeValueAssignment[];
  extensionSchemaRevision: MerchantExtensionSchemaRevision | null;
}>;

export type CommerceGraphSource = Readonly<{
  readonly source: "commerce";
  readonly readRelationshipStep?: (
    input: CommerceGraphRelationshipStepInput,
    options?: CommerceGraphSourceQueryOptions,
  ) => Promise<CommerceGraphRelationshipStepResult>;
  readonly hydrateEntityExtensions?: (
    references: readonly CommerceEntityRef[],
    options?: CommerceGraphSourceQueryOptions,
  ) => Promise<Result<CommerceGraphHydrationResult, CommerceGraphSourceError>>;
  readonly readSnapshotRevision?: () => Promise<
    Result<CommerceSnapshotRevision, CommerceGraphSourceError>
  >;
  readonly readCapabilityMetadata?: (
    query: CommerceGraphQuery,
  ) => Promise<
    Result<CommerceGraphCapabilityMetadata, CommerceGraphSourceError>
  >;
}>;

export type CommerceSourceOptions = Readonly<{
  organisationId: string;
  merchantId: string;
  integrationAccountId: string;
  client: CommerceEntityPlaneClient;
}>;

export interface CommerceEngineGraphSource {
  readonly source: "commerce";
  queryPlanned(
    request: CommerceGraphQueryPlanRequest,
  ): Promise<CommerceGraphPlannedSourceResult>;
  readCapabilityMetadata(
    query: CommerceGraphQuery,
  ): Promise<Result<CommerceGraphCapabilityMetadata, CommerceGraphSourceError>>;
  readRelationshipStep(
    input: CommerceGraphRelationshipStepInput,
    options?: CommerceGraphSourceQueryOptions,
  ): Promise<CommerceGraphRelationshipStepResult>;
  hydrateEntityExtensions(
    references: readonly CommerceEntityRef[],
    options?: CommerceGraphSourceQueryOptions,
  ): Promise<Result<CommerceGraphHydrationResult, CommerceGraphSourceError>>;
  readSnapshotRevision(): Promise<
    Result<CommerceSnapshotRevision, CommerceGraphSourceError>
  >;
}

export type CommerceGraphReadAuthority = PantryCommerceReadAuthority;

export type CommerceGraphReadInput = Readonly<{
  query: CommerceGraphQuery;
  authority: CommerceGraphReadAuthority;
  now: string;
}>;

export interface CommerceGraphQueryReader {
  query(
    input: CommerceGraphReadInput,
  ): Promise<Result<CommerceGraphQueryResult, CommerceGraphReaderError>>;
  read(
    input: CommerceGraphReadInput,
  ): Promise<Result<CommerceGraphQueryResult, CommerceGraphReaderError>>;
}

export type ControlCommerceGraph = Readonly<{
  reader: CommerceGraphQueryReader;
  merchantId: string;
}>;

export type ControlCommerceGraphError = Readonly<{
  code:
    | CommerceSystemError["code"]
    | "organisation_not_found"
    | "commerce_binding_missing"
    | "commerce_binding_mismatch"
    | "commerce_unavailable";
  status: 404 | 503;
}>;

type SelectNamedCommerceQuerySourceGrant = (
  input: Readonly<{
    organisationId: string;
    merchantId: string;
    grants: readonly AccessGrant[];
    requestAuthority: RequestAuthority;
    causationId: string;
    query: CommerceGraphQuery;
    allowedSensitivity: CommerceSensitivity;
    now: string;
  }>,
) => Result<AccessGrant, CommerceContextAssemblyError>;

export type ReadNamedCommerceQuery = (
  input: Readonly<{
    readonly organisationId: string;
    readonly merchantId: string;
    readonly grants: readonly AccessGrant[];
    readonly requestAuthority: RequestAuthority;
    readonly causationId: string;
    readonly query: CommerceGraphQuery;
    readonly allowedSensitivity: CommerceSensitivity;
    readonly reader: CommerceGraphQueryReader;
    readonly now: string;
  }>,
) => Promise<Result<CommerceGraphQueryResult, CommerceContextAssemblyError>>;

type CreateCommerceGraphReader = (
  input: Readonly<{
    organisationId: OrganisationId;
    merchantId: string;
    commerce: CommerceEngineGraphSource;
  }>,
) => CommerceGraphQueryReader;

type CommerceGraphControlAuthority = (
  input: Readonly<{
    organisationId: OrganisationId;
    merchantId: string;
    principalId: string;
    sensitivityCeiling: CommerceSensitivity;
    query: CommerceGraphQuery;
    now: number;
  }>,
) => Result<CommerceGraphReadAuthority, CommerceEntityPlaneError>;

type SavedSelectorCommerceReadAuthority = (
  input: Readonly<{
    organisationId: string;
    merchantId: string;
    principalId: string;
    sensitivityCeiling: CommerceSensitivity;
    expiresAt: string;
    commandId: string;
    selectorId: string;
    selectorRevision: number;
    query: CommerceGraphQuery;
  }>,
) => Result<CommerceGraphReadAuthority, CommerceEntityPlaneError>;

export type CommerceGraphReads = Readonly<{
  selectNamedCommerceQuerySourceGrant: SelectNamedCommerceQuerySourceGrant;
  readNamedCommerceQuery: ReadNamedCommerceQuery;
  createCommerceEngineSource(
    options: CommerceSourceOptions,
  ): CommerceEngineGraphSource;
  createCommerceGraphReader: CreateCommerceGraphReader;
  openControlCommerceGraph(
    env: Env,
    reader: Pick<
      MemberReader,
      "organisationId" | "executionScope" | "membership"
    >,
  ): Promise<Result<ControlCommerceGraph, ControlCommerceGraphError>>;
  commerceGraphControlAuthority: CommerceGraphControlAuthority;
  buildSavedSelectorCommerceReadAuthority: SavedSelectorCommerceReadAuthority;
  controlCommerceSensitivityCeiling(
    reader: Pick<MemberReader, "membership">,
  ): CommerceSensitivity;
}>;

export const commerceGraphReads = definePort<CommerceGraphReads>(
  "commerce_graph_reads",
);
