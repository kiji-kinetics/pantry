import type {
  CommerceCommandId,
  CommerceEntityAuthority,
  CommerceEntityPlaneError,
  CommerceMutationReceiptV1,
} from "@kiji-kinetics/commerce-contracts";
import {
  REPLENISHMENT_QUEUE_LIST_ID,
  SUPPLIER_DIRECTORY_LIST_ID,
} from "@kiji-kinetics/commerce-client";
import type { CommerceEntityPlaneClient } from "@kiji-kinetics/commerce-client";

import type { Result } from "@kiji-kinetics/kernel/result";
import { resolvePublishedResponsibilityScope } from "./published-resources";
import { type PublishedResourceBoundaryError } from "@kiji-kinetics/area-commerce-contract/server/types";
import type { CommerceListEntryPatchCommand } from "./routes";
import type { Variant } from "@kiji-kinetics/type-utils";

export function isPurchasingList(listId: string): boolean {
  return (
    listId === REPLENISHMENT_QUEUE_LIST_ID ||
    listId === SUPPLIER_DIRECTORY_LIST_ID
  );
}

type ListEntryMutationClient = Pick<
  CommerceEntityPlaneClient,
  "command" | "publishedResourceMetadata"
>;

export type CommerceListEntryPatchError =
  | PublishedResourceBoundaryError
  | Readonly<{ code: "command_rejected"; error: CommerceEntityPlaneError }>
  | Readonly<{ code: "receipt_mismatch" }>
  | Readonly<{ code: "unavailable" }>;

export async function patchPublishedCommerceListEntry(
  input: Readonly<{
    client: ListEntryMutationClient;
    organisationId: string;
    merchantId: string;
    commandId: CommerceCommandId;
    authority: Variant<CommerceEntityAuthority, "commerce_list_entry_command">;
    command: CommerceListEntryPatchCommand;
  }>,
): Promise<Result<CommerceMutationReceiptV1, CommerceListEntryPatchError>> {
  const target = input.command.command.target;
  const published = await resolvePublishedResponsibilityScope({
    client: input.client,
    organisationId: input.organisationId,
    merchantId: input.merchantId,
    scope: { kind: "commerce_list_entry", entry: target.entry },
  });
  if (!published.ok) return published;

  const request: Parameters<CommerceEntityPlaneClient["command"]>[0] = {
    organisationId: input.organisationId,
    merchantId: input.merchantId,
    commandId: input.commandId,
    expectedMerchantRevision: published.value.merchantRevision,
    authority: input.authority,
    command: input.command,
  };

  let result: Awaited<ReturnType<CommerceEntityPlaneClient["command"]>>;
  try {
    result = await input.client.command(request);
  } catch {
    return { ok: false, error: { code: "unavailable" } };
  }
  if (!result.ok) return { ok: false, error: { code: "unavailable" } };
  if (result.value.status === "rejected") {
    return {
      ok: false,
      error: { code: "command_rejected", error: result.value.error },
    };
  }
  return receiptMatchesPatch(input, result.value.receipt)
    ? { ok: true, value: result.value.receipt }
    : { ok: false, error: { code: "receipt_mismatch" } };
}

function receiptMatchesPatch(
  input: Readonly<{
    commandId: CommerceCommandId;
    command: CommerceListEntryPatchCommand;
  }>,
  receipt: CommerceMutationReceiptV1,
): boolean {
  const target = input.command.command.target.entry;
  return (
    receipt.commandId === input.commandId &&
    receipt.target.kind === "commerce_list_entry" &&
    receipt.target.entry.entryId === target.entryId &&
    receipt.target.entry.listId === target.listId &&
    Number(receipt.target.entry.revision) === Number(target.revision) + 1 &&
    receipt.target.revision === receipt.target.entry.revision
  );
}
