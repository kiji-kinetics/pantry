import {
  ControlApiError,
  controlMutation,
  controlRead,
} from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";

/**
 * Plan 106: the Register's calls for the customers who ask for a sold-out
 * product. The count is the asks of today in the shop's time zone.
 */

export async function readAsksToday(
  organisationId: string,
  variantId: string,
  signal: AbortSignal,
): Promise<number> {
  const query = new URLSearchParams({ timeZone: shopTimeZone() });
  return asksToday(
    await controlRead(
      `${asksPath(organisationId, variantId)}?${query.toString()}`,
      signal,
    ),
  );
}

/**
 * One tap is one ask. The ask id comes from the idempotency key of the tap,
 * so that a retry of the same tap counts once.
 */
export async function recordAsk(
  organisationId: string,
  variantId: string,
  idempotencyKey: string,
): Promise<string> {
  const askId = `ask_${idempotencyKey.replace(/[^A-Za-z0-9_-]/gu, "")}`;
  asksToday(
    await controlMutation(
      asksPath(organisationId, variantId),
      "POST",
      { askId, timeZone: shopTimeZone() },
      undefined,
      { kind: "prepared", idempotencyKey },
    ),
  );
  return askId;
}

/** Undo takes one ask back. */
export async function withdrawAsk(
  organisationId: string,
  variantId: string,
  askId: string,
  idempotencyKey: string,
): Promise<void> {
  asksToday(
    await controlMutation(
      `${asksPath(organisationId, variantId)}/${encodeURIComponent(askId)}/withdraw`,
      "POST",
      { timeZone: shopTimeZone() },
      undefined,
      { kind: "prepared", idempotencyKey },
    ),
  );
}

/** True when the engine refused the ask because the product is on sale. */
export function askOnSale(error: unknown): boolean {
  return (
    error instanceof ControlApiError &&
    typeof error.details === "object" &&
    error.details !== null &&
    (error.details as { error?: unknown }).error === "sell_out_ask_on_sale"
  );
}

function asksPath(organisationId: string, variantId: string): string {
  return controlPath(
    organisationId,
    `commerce/sold-out/${encodeURIComponent(variantId)}/asks`,
  );
}

function shopTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

function asksToday(value: unknown): number {
  const asks =
    typeof value === "object" && value !== null
      ? (value as { asksToday?: unknown }).asksToday
      : undefined;
  if (typeof asks === "number" && Number.isInteger(asks) && asks >= 0)
    return asks;
  throw new Error("The asks answer could not be read.");
}
