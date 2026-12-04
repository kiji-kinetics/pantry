import {
  parseBakeBoard,
  parseBakeRunRead,
  parseSellOutBoard,
  type SellOutBoard,
  parseHandBakeAnswer,
  type BakeAuthorityInput,
  type BakeBoard,
  type BakeHandRecordView,
  type BakeRunActionInput,
  type BakeRunRead,
  type BakeDecisionInput,
  type BakeStockLevelInput,
  type HandBakeInput,
} from "@kiji-kinetics/kitchen-control-api";
import { isRecord } from "@kiji-kinetics/std";

import {
  ControlApiError,
  controlMutation,
  controlRead,
} from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { BAKES_MESSAGES } from "./bakes-messages";

/**
 * The Bakes page's calls to the Platform (Plan 24 S1). The read is for
 * `useLatestRead`, and each write for `useMutation`; a refused write fails
 * with the Platform's reason.
 */

export async function readBakes(
  organisationId: string,
  signal: AbortSignal,
): Promise<BakeBoard> {
  return parseBakeBoard(
    await controlRead(controlPath(organisationId, "bakes"), signal),
  );
}

/** Plan 106: the sell-outs of the last days, in the shop's time zone. */
export async function readSellOuts(
  organisationId: string,
  days: number,
  signal: AbortSignal,
): Promise<SellOutBoard> {
  const query = new URLSearchParams({
    days: String(days),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
  return parseSellOutBoard(
    await controlRead(
      `${controlPath(organisationId, "bakes/sell-outs")}?${query.toString()}`,
      signal,
    ),
  );
}

/** Plan 106: Close the day discards the pieces left on the counter as waste. */
export async function discardLeftovers(
  organisationId: string,
  inventoryItemId: string,
  pieces: number,
  idempotencyKey: string,
): Promise<void> {
  await controlMutation(
    controlPath(organisationId, "bakes/close-day"),
    "POST",
    { inventoryItemId, pieces },
    undefined,
    { kind: "prepared", idempotencyKey },
  );
}

export async function saveBakeLevel(
  organisationId: string,
  level: BakeStockLevelInput,
  idempotencyKey: string,
): Promise<void> {
  await controlMutation(
    controlPath(organisationId, "bakes/levels"),
    "PUT",
    level,
    undefined,
    { kind: "prepared", idempotencyKey },
  );
}

/** Plan 24 S5: an admin sets the shadow or approval mode of a kitchen. */
export async function saveBakeAuthority(
  organisationId: string,
  authority: BakeAuthorityInput,
  idempotencyKey: string,
): Promise<void> {
  await controlMutation(
    controlPath(organisationId, "bakes/authority"),
    "PUT",
    authority,
    undefined,
    { kind: "prepared", idempotencyKey },
  );
}

export async function decideBake(
  organisationId: string,
  proposalId: string,
  decision: BakeDecisionInput,
  idempotencyKey: string,
): Promise<void> {
  await controlMutation(
    controlPath(
      organisationId,
      `bakes/proposals/${encodeURIComponent(proposalId)}/decision`,
    ),
    "POST",
    decision,
    undefined,
    { kind: "prepared", idempotencyKey },
  );
}

/**
 * One record, correction or undo of a hand bake (Plan 24). The same record id
 * and revision again finish the same write. It goes out when the page closes.
 */
export async function saveHandBake(
  organisationId: string,
  recordId: string,
  input: HandBakeInput,
  idempotencyKey: string,
): Promise<BakeHandRecordView> {
  return parseHandBakeAnswer(
    await controlMutation(
      controlPath(
        organisationId,
        `bakes/hand-records/${encodeURIComponent(recordId)}`,
      ),
      "POST",
      input,
      undefined,
      { kind: "prepared", idempotencyKey, keepalive: true },
    ),
  );
}

/** Plan 24 S4: the one read of a proposal's bake run. */
export async function readBakeRun(
  organisationId: string,
  proposalId: string,
  signal: AbortSignal,
): Promise<BakeRunRead> {
  return parseBakeRunRead(
    await controlRead(
      controlPath(
        organisationId,
        `bakes/proposals/${encodeURIComponent(proposalId)}/run`,
      ),
      signal,
    ),
  );
}

export async function actOnBakeRun(
  organisationId: string,
  proposalId: string,
  action: BakeRunActionInput,
  idempotencyKey: string,
): Promise<void> {
  await controlMutation(
    controlPath(
      organisationId,
      `bakes/proposals/${encodeURIComponent(proposalId)}/run`,
    ),
    "POST",
    action,
    undefined,
    { kind: "prepared", idempotencyKey },
  );
}

/**
 * True when nobody knows if the write reached the stock: no answer, or an
 * answer that says so. The same write again finishes it. A refusal changed
 * nothing, and the same write again gets the same refusal.
 */
export function endIsUnknown(error: unknown): boolean {
  return !(
    error instanceof ControlApiError &&
    error.status !== null &&
    error.status < 500 &&
    isRecord(error.details) &&
    error.details.error !== "bake_stock_unavailable"
  );
}

/** The Platform's words for a refused write, or a general sentence. */
export function refusalText(
  error: unknown,
  general = BAKES_MESSAGES[portalLanguage()].notSavedTryAgain,
): string {
  return error instanceof ControlApiError &&
    isRecord(error.details) &&
    typeof error.details.message === "string"
    ? error.details.message
    : general;
}
