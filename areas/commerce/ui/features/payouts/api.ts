import { controlRead } from "@kiji-kinetics/control/portal/control-client";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { isNonNegativeInteger } from "@kiji-kinetics/std";
import {
  type DatedSupplierPayout,
  type PayoutAuditEvent,
  type SupplierPayout,
  parseAuditEvent,
  parseDatedPayout,
  parsePayouts,
  requireExactKeys,
  requireObject,
} from "@kiji-kinetics/control-api/portal/payouts";

export type PayoutReadTransport = (path: string) => Promise<unknown>;

type PayoutExceptionPage = Readonly<{
  events: readonly PayoutAuditEvent[];
  nextCursor: number | null;
}>;

/** The work queue: every payout whose outcome Pantry does not yet know. */
export async function readUnresolvedPayouts(
  organisationId: string,
  read: PayoutReadTransport = controlRead,
): Promise<readonly SupplierPayout[]> {
  return parsePayouts(await read(payoutsPath(organisationId)));
}

export async function readSupplierPayouts(
  organisationId: string,
  supplierId: string,
  read: PayoutReadTransport = controlRead,
): Promise<readonly SupplierPayout[]> {
  return parsePayouts(
    await read(
      `${payoutsPath(organisationId)}?supplierId=${encodeURIComponent(supplierId)}`,
    ),
  );
}

/** The payouts that were moving at any time in a window, for the timeline. */
export async function readPayoutsInWindow(
  organisationId: string,
  window: Readonly<{ from: number; to: number }>,
  read: PayoutReadTransport = controlRead,
): Promise<
  Readonly<{ payouts: readonly DatedSupplierPayout[]; truncated: boolean }>
> {
  const raw = requireObject(
    await read(
      `${payoutsPath(organisationId)}?view=timeline&from=${String(window.from)}&to=${String(window.to)}`,
    ),
    "supplier payout timeline",
  );
  if (
    raw.ok !== true ||
    typeof raw.truncated !== "boolean" ||
    !Array.isArray(raw.supplierPayouts)
  )
    throw new Error("The payout timeline is unavailable.");
  return {
    truncated: raw.truncated,
    payouts: raw.supplierPayouts.map(parseDatedPayout),
  };
}

/** Contradictory provider evidence that requires operator investigation. */
export async function readPayoutExceptions(
  organisationId: string,
  after = 0,
  read: PayoutReadTransport = controlRead,
): Promise<PayoutExceptionPage> {
  if (!isNonNegativeInteger(after))
    throw new Error("Supplier payout exception cursor is invalid.");
  const raw = await read(
    `${payoutsPath(organisationId)}?view=exceptions&after=${after}`,
  );
  const object = requireObject(raw, "supplier payout exception response");
  requireExactKeys(
    object,
    ["ok", "events", "nextCursor"],
    "supplier payout exception response",
  );
  if (
    object.ok !== true ||
    !Array.isArray(object.events) ||
    (object.nextCursor !== null && !isNonNegativeInteger(object.nextCursor))
  ) {
    throw new Error("Supplier payout exceptions are unavailable.");
  }
  return {
    events: object.events.map(parseAuditEvent),
    nextCursor: object.nextCursor,
  };
}

/** Viewer-authorized attachment produced by the payout audit route. */
export function supplierPayoutAuditPath(
  organisationId: string,
  payoutId: string,
): string {
  return `${payoutsPath(organisationId)}/${encodeURIComponent(payoutId)}/audit`;
}

/** What an operator should understand about a payout in each state. */
const GUIDANCE = defineMessages<
  Readonly<Record<SupplierPayout["state"], string>>
>({
  en: {
    approval_pending:
      "Waiting for someone other than the proposer to approve it.",
    approved: "Approved and waiting to be sent.",
    submitting: "Being sent. Do not propose another payout for this payable.",
    provider_action_required:
      "The bank needs an action taken on their side before this can proceed.",
    provider_pending: "The provider has it and has not finished.",
    settled: "Sent and confirmed by the provider.",
    return_pending: "The provider is returning this payment.",
    returned: "Returned. The payable is owed again.",
    reversal_pending: "The provider is reversing this payment.",
    reversed: "Reversed. The payable is owed again.",
    failed: "The provider refused it. The held money has been freed.",
    indeterminate:
      "Kiji Pantry does not know whether this was sent. It is being reconciled — do not send it again.",
    cancelled: "Cancelled before anything was sent.",
  },
  ja: {
    approval_pending: "提案した人とは別の人の承認を待っています。",
    approved: "承認済みで、送金を待っています。",
    submitting:
      "送金中です。この支払い対象に別の支払いを提案しないでください。",
    provider_action_required: "先に進むには、銀行側での対応が必要です。",
    provider_pending: "サービスが受け付け、処理しています。",
    settled: "送金し、サービスが確認しました。",
    return_pending: "サービスがこの支払いを返却しています。",
    returned: "返却されました。支払い対象は再び未払いです。",
    reversal_pending: "サービスがこの支払いを取り消しています。",
    reversed: "取り消されました。支払い対象は再び未払いです。",
    failed: "サービスが拒否しました。確保していたお金は解放しました。",
    indeterminate:
      "Kiji Pantry はこの支払いが送金されたかどうかを確認できていません。照合中のため、もう一度送金しないでください。",
    cancelled: "送金する前にキャンセルしました。",
  },
});

/** What an operator should understand about a payout in this state. */
export function payoutGuidance(
  payout: SupplierPayout,
  language: Language = portalLanguage(),
): string {
  return GUIDANCE[language][payout.state];
}

/** Whether this payout is waiting on a person rather than on a provider. */
export function needsOperator(payout: SupplierPayout): boolean {
  return (
    payout.state === "approval_pending" ||
    payout.state === "provider_action_required" ||
    payout.state === "indeterminate"
  );
}

function payoutsPath(organisationId: string): string {
  return `/v1/control/organisations/${encodeURIComponent(organisationId)}/commerce/supplier-payouts`;
}
