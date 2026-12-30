// A capture with no order (Refactor 15, refactor 10, spec section 12). The
// provider took the buyer's money and Commerce could not place the order:
// the checkout had ended, or the capture or the placement was refused.
// Commerce does not refund it by itself (decision 4). The capture is a staff
// item until staff record what they did, through UNPLACED_CAPTURE_MACHINE.
//
// A refund with no answer for a day is a staff item in the same list. Its id
// is the refund attempt's and its reason is UNANSWERED_REFUND_REASON. Its
// payment has an order, so it is no money that the shop owes: the shop day
// and the buyer's checkout do not read it.
import type {
  CommerceMutationErrorV1,
  CommerceMutationResultV1,
} from "@kiji-kinetics/commerce-client";
import { commerceTransition } from "@kiji-kinetics/commerce-contracts";
import {
  parseResolveCommerceUnplacedCaptureV1,
  parseCommerceUnplacedCaptureV1,
  UNANSWERED_REFUND_REASON,
  type CommerceUnplacedCaptureV1,
  type CommerceUnplacedCapturesV1,
} from "@kiji-kinetics/commerce-contracts/records/api-unplaced-captures";

import type { CommerceDatabase } from "../database.ts";
import { textKeyRange, type InstantWindow } from "../instant-window.ts";

const LIST_LIMIT = 200;

const IS_UNANSWERED_REFUND = `json_extract(capture_json, '$.reason') = '${UNANSWERED_REFUND_REASON}'`;

type OpenedUnplacedCapture = Omit<
  CommerceUnplacedCaptureV1,
  "revision" | "lifecycle"
>;

/**
 * Records a capture with no order, once for each payment attempt. A second
 * call for the same attempt keeps the first record.
 */
export function openUnplacedCapture(
  database: CommerceDatabase,
  merchantId: string,
  opened: OpenedUnplacedCapture,
): CommerceUnplacedCaptureV1 {
  const capture = parseCommerceUnplacedCaptureV1({
    ...opened,
    revision: 1,
    lifecycle: { state: "capture_unplaced" },
  });
  if (!capture.ok) throw new Error("An unplaced capture is not valid");
  database
    .prepare(
      `INSERT OR IGNORE INTO checkout_capture_unplaced (
         merchant_id, payment_attempt_id, checkout_id, revision,
         lifecycle_state, opened_at, capture_json
       ) VALUES (?, ?, ?, 1, 'capture_unplaced', ?, ?)`,
    )
    .run(
      merchantId,
      opened.paymentAttemptId,
      opened.checkoutId,
      opened.openedAt,
      JSON.stringify(capture.value),
    );
  const stored = readUnplacedCapture(
    database,
    merchantId,
    opened.paymentAttemptId,
  );
  if (stored === undefined) throw new Error("An unplaced capture was lost");
  return stored;
}

/** Leaves a refund with no answer to staff, once for each refund attempt. */
export function openUnansweredRefund(
  database: CommerceDatabase,
  merchantId: string,
  {
    refundAttemptId,
    ...refund
  }: Omit<OpenedUnplacedCapture, "paymentAttemptId" | "reason"> &
    Readonly<{ refundAttemptId: string }>,
): void {
  openUnplacedCapture(database, merchantId, {
    ...refund,
    paymentAttemptId: refundAttemptId,
    reason: UNANSWERED_REFUND_REASON,
  });
}

/** The provider answered the refund before staff did: nothing is left to do. */
export function closeUnansweredRefund(
  database: CommerceDatabase,
  merchantId: string,
  refundAttemptId: string,
): void {
  database
    .prepare(
      `DELETE FROM checkout_capture_unplaced
       WHERE merchant_id = ? AND payment_attempt_id = ?
         AND lifecycle_state = 'capture_unplaced' AND ${IS_UNANSWERED_REFUND}`,
    )
    .run(merchantId, refundAttemptId);
}

export function readUnplacedCapture(
  database: CommerceDatabase,
  merchantId: string,
  paymentAttemptId: string,
): CommerceUnplacedCaptureV1 | undefined {
  const row = database
    .prepare(
      `SELECT capture_json AS captureJson FROM checkout_capture_unplaced
       WHERE merchant_id = ? AND payment_attempt_id = ?`,
    )
    .get<Readonly<{ captureJson: string }>>(merchantId, paymentAttemptId);
  return row === undefined ? undefined : storedCapture(row.captureJson);
}

/** Whether money of this checkout waits for staff. */
export function checkoutHasUnplacedCapture(
  database: CommerceDatabase,
  merchantId: string,
  checkoutId: string,
): boolean {
  return (
    database
      .prepare(
        `SELECT 1 AS found FROM checkout_capture_unplaced
         WHERE merchant_id = ? AND checkout_id = ?
           AND lifecycle_state = 'capture_unplaced'
           AND NOT ${IS_UNANSWERED_REFUND}`,
      )
      .get(merchantId, checkoutId) !== undefined
  );
}

/** The open captures first, then the resolved ones; the newest first. */
export function listUnplacedCaptures(
  database: CommerceDatabase,
  merchantId: string,
): CommerceUnplacedCapturesV1 {
  const rows = database
    .prepare(
      `SELECT capture_json AS captureJson FROM checkout_capture_unplaced
       WHERE merchant_id = ?
       ORDER BY lifecycle_state = 'resolved', opened_at DESC, payment_attempt_id
       LIMIT ?`,
    )
    .all<Readonly<{ captureJson: string }>>(merchantId, LIST_LIMIT);
  return {
    schemaVersion: "commerce.unplaced-captures.v1",
    merchantId,
    captures: rows.map((row) => storedCapture(row.captureJson)),
  };
}

/**
 * The captures that opened in a window, by `opened_at`, and those that staff
 * resolved in it, by the `resolvedAt` of `capture_json`; each one time, by
 * payment attempt. The resolved captures of a merchant are few, so their
 * read needs no index of its own.
 */
export function listUnplacedCapturesChangedIn(
  database: CommerceDatabase,
  merchantId: string,
  window: InstantWindow,
): readonly CommerceUnplacedCaptureV1[] {
  const { low, high } = textKeyRange(window);
  return database
    .prepare(
      `SELECT payment_attempt_id AS id, capture_json AS captureJson
       FROM checkout_capture_unplaced
       WHERE merchant_id = ? AND opened_at >= ? AND opened_at < ?
         AND NOT ${IS_UNANSWERED_REFUND}
       UNION
       SELECT payment_attempt_id, capture_json FROM checkout_capture_unplaced
       WHERE merchant_id = ? AND lifecycle_state = 'resolved'
         AND NOT ${IS_UNANSWERED_REFUND}
         AND json_extract(capture_json, '$.lifecycle.resolvedAt') >= ?
         AND json_extract(capture_json, '$.lifecycle.resolvedAt') < ?
       ORDER BY id`,
    )
    .all<Readonly<{ id: string; captureJson: string }>>(
      merchantId,
      low,
      high,
      merchantId,
      low,
      high,
    )
    .map((row) => storedCapture(row.captureJson));
}

export type UnplacedCaptureResolution =
  | Readonly<{ kind: "resolved"; capture: CommerceUnplacedCaptureV1 }>
  | Readonly<{ kind: "invalid"; message: string }>
  | Readonly<{ kind: "not_found" }>
  | Readonly<{ kind: "stale"; capture: CommerceUnplacedCaptureV1 }>
  | Readonly<{
      kind: "refused";
      refusal: CommerceMutationErrorV1;
    }>;

/**
 * Staff record what they did: a refund on the provider, or an order made by
 * hand. The write holds the state and the revision that it read, so two
 * staff who resolve the same capture at once cannot both succeed. For a
 * refund with no answer, `recordRefund` ends the refund attempt first.
 */
export async function resolveUnplacedCapture(
  database: CommerceDatabase,
  merchantId: string,
  paymentAttemptId: string,
  body: unknown,
  resolvedAt: string,
  recordRefund: (refundAttemptId: string) => Promise<CommerceMutationResultV1>,
): Promise<UnplacedCaptureResolution> {
  const command = parseResolveCommerceUnplacedCaptureV1(body);
  if (!command.ok)
    return { kind: "invalid", message: "The resolution is not valid" };
  const capture = readUnplacedCapture(database, merchantId, paymentAttemptId);
  if (capture === undefined) return { kind: "not_found" };
  if (capture.revision !== command.value.expectedRevision)
    return { kind: "stale", capture };
  const move = commerceTransition(
    "unplaced_capture",
    capture.lifecycle,
    "resolve",
  );
  if (!move.allowed) return { kind: "refused", refusal: move.refusal };
  if (capture.reason === UNANSWERED_REFUND_REASON) {
    if (command.value.resolution !== "refunded")
      return {
        kind: "invalid",
        message: "A refund with no answer is resolved as refunded",
      };
    const recorded = await recordRefund(paymentAttemptId);
    if (recorded.outcome === "rejected")
      return { kind: "refused", refusal: recorded.error };
  }
  const resolved = parseCommerceUnplacedCaptureV1({
    ...capture,
    revision: capture.revision + 1,
    lifecycle: {
      state: move.to,
      resolution: command.value.resolution,
      note: command.value.note ?? null,
      resolvedAt,
    },
  });
  if (!resolved.ok) throw new Error("A resolved capture is not valid");
  const written = database
    .prepare(
      `UPDATE checkout_capture_unplaced
       SET lifecycle_state = ?, revision = ?, capture_json = ?
       WHERE merchant_id = ? AND payment_attempt_id = ?
         AND lifecycle_state = ? AND revision = ?`,
    )
    .run(
      move.to,
      resolved.value.revision,
      JSON.stringify(resolved.value),
      merchantId,
      paymentAttemptId,
      move.from.state,
      capture.revision,
    );
  if (written.changes === 0) {
    const current = readUnplacedCapture(database, merchantId, paymentAttemptId);
    return current === undefined
      ? { kind: "not_found" }
      : { kind: "stale", capture: current };
  }
  return { kind: "resolved", capture: resolved.value };
}

function storedCapture(json: string): CommerceUnplacedCaptureV1 {
  const parsed = parseCommerceUnplacedCaptureV1(JSON.parse(json));
  if (!parsed.ok) throw new Error("A stored unplaced capture is not valid");
  return parsed.value;
}
