import type { CommerceSnapshotRevision } from "@kiji-kinetics/commerce-contracts";
import type {
  CommerceEntityPlaneChange,
  CommerceEntityPlaneChangeResource,
  CommerceEntityPlaneChanges,
  CommerceEntityPlaneCommandRequest,
  CommerceEntityPlaneQueryRequest,
  CommerceEntityPlaneSystemExtensionRequest,
  CommerceEntityPlaneSystemExtensionResponse,
} from "@kiji-kinetics/commerce-client";

export type EntityPlaneQueryRequest = CommerceEntityPlaneQueryRequest;
export type EntityPlaneCommandRequest = CommerceEntityPlaneCommandRequest;

export type EntityPlaneChangeOperation =
  CommerceEntityPlaneChange["operation"];
export type EntityPlaneChangeResource = CommerceEntityPlaneChangeResource;
export type EntityPlaneChange = CommerceEntityPlaneChange;

export type EntityPlaneChangeRequest = Readonly<{
  merchantId: string;
  afterMerchantRevision: CommerceSnapshotRevision;
  limit: number;
}>;

export type EntityPlaneChangeResponse = CommerceEntityPlaneChanges;

export type EntityPlaneSystemExtensionRequest =
  CommerceEntityPlaneSystemExtensionRequest;
export type EntityPlaneSystemExtensionResponse =
  CommerceEntityPlaneSystemExtensionResponse;
