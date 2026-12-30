import type { CommerceEntity } from "@kiji-kinetics/commerce-contracts";
import { SUPPLIER_DIRECTORY_LIST_ID } from "@kiji-kinetics/commerce-client";
import { commerceRecordLabel } from "./presentation";
import type { CommerceEntityPlaneRouteProps } from "./entity-plane-types";
import type { CommerceGraphPage } from "./route";

export const COMMERCE_TAB_PARAMETER = "tab";

export function backToCommerceCollection(
  onBack: CommerceEntityPlaneRouteProps["onBack"],
  page: CommerceGraphPage,
): void {
  onBack(
    page === "suppliers"
      ? `${COMMERCE_TAB_PARAMETER}=${SUPPLIER_DIRECTORY_LIST_ID}`
      : "",
  );
}

export function unchangedCommerceWatchCleanup(): void {}

export function incrementCommerceRefreshRevision(revision: number): number {
  return revision + 1;
}

export function commerceEntityName(entity: CommerceEntity): string {
  return commerceRecordLabel(entity.displayName);
}
