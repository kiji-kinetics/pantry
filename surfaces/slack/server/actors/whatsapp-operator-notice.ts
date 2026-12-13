import { postSlackText, resolveOperationsChannel } from "../operations-post";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { isActorExecutionActive } from "@kiji-kinetics/actor-runtime/actors/actor-execution-quiescence";
import type { SqlStorage } from "@cloudflare/workers-types";

import type { Env } from "@kiji-kinetics/kernel/env";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  whatsAppOperatorNoticeRecords,
  type WhatsAppPauseReason,
} from "@kiji-kinetics/area-inbox-contract/server/whatsapp-operator-notices";

/**
 * The notify half of `pause_and_notify`. When an account stops taking agent
 * work, one operator notice goes to the organisation's already-selected
 * communication destination. Deduplication happens at the pause receipt, so a
 * burst that trips the same limit repeatedly produces one notice, not one per
 * message.
 *
 * The notice is content-free by construction: it names the account, the
 * reason, and the observed counters. Customer text and proposal bodies are
 * never assembled here, so a notice cannot become a second copy of a message.
 */

type WhatsAppNoticeOutcome =
  | { readonly kind: "delivered"; readonly channelId: string }
  | { readonly kind: "suppressed"; readonly reason: "already_notified" }
  | { readonly kind: "undeliverable"; readonly reason: string };

type WhatsAppNoticeError = { readonly code: string };

export async function deliverWhatsAppOperatorNotice(
  input: Readonly<{
    env: Env;
    sql: SqlStorage;
    scope: OrganisationExecutionScope;
    displayPhoneNumber: string;
    noticeKey: string;
    now: number;
    fetcher: typeof fetch;
  }>,
): Promise<Result<WhatsAppNoticeOutcome, WhatsAppNoticeError>> {
  if (!(await isActorExecutionActive(input.sql, input.scope))) {
    return { ok: false, error: { code: "connector_placement_conflict" } };
  }
  const notices = whatsAppOperatorNoticeRecords.use();
  const notice = notices.read(input.sql, input.noticeKey);
  if (notice === null)
    return { ok: false, error: { code: "whatsapp_notice_missing" } };
  if (notice.deliveredAt !== null) {
    return {
      ok: true,
      value: { kind: "suppressed", reason: "already_notified" },
    };
  }
  const channel = await resolveOperationsChannel(
    input.env,
    input.scope.database,
    input.scope.organisationId,
  );
  if (!channel.ok && channel.error === "destination_unavailable")
    return {
      ok: false,
      error: { code: "whatsapp_notice_destination_unavailable" },
    };
  if (!channel.ok)
    return {
      ok: true,
      value: { kind: "undeliverable", reason: channel.error },
    };
  const { token, channelId } = channel.value;
  if (!(await isActorExecutionActive(input.sql, input.scope))) {
    return { ok: false, error: { code: "connector_placement_conflict" } };
  }
  const posted = await postSlackText({
    token,
    channelId,
    text: renderOperatorNotice(input.displayPhoneNumber, notice.reason),
    fetcher: input.fetcher,
  });
  if (!posted.ok) {
    return {
      ok: true,
      value: { kind: "undeliverable", reason: "destination_unreachable" },
    };
  }
  notices.markDelivered(input.sql, input.noticeKey, input.now);
  return {
    ok: true,
    value: { kind: "delivered", channelId },
  };
}

/**
 * Operator-facing copy. It states what stopped, why, and what to do — and
 * never quotes the customer.
 */
function renderOperatorNotice(
  displayPhoneNumber: string,
  reason: WhatsAppPauseReason,
): string {
  const head = `WhatsApp support paused for ${displayPhoneNumber}.`;
  const tail =
    "New customer messages are not being processed. Resume it from the WhatsApp integration page once you have dealt with the cause.";
  switch (reason.kind) {
    case "active_case_limit":
      return `${head} ${reason.observed} open Cases reached the published limit of ${reason.limit}. ${tail}`;
    case "hourly_message_limit":
      return `${head} ${reason.observed} messages this hour reached the published limit of ${reason.limit}. ${tail}`;
    case "daily_token_budget":
      return `${head} The daily agent token budget of ${reason.limit} is exhausted. The agent starts again when the UTC day ends, and answers the customers who wrote in the meantime. To start it sooner, raise the budget, publish the policy and resume it from the WhatsApp integration page.`;
    case "message_too_large":
      return `${head} A message exceeded the published size limit of ${reason.limitBytes} bytes. Skip that message or raise the limit. ${tail}`;
    case "unsupported_message_type":
      return `${head} A customer sent a ${reason.messageType} message, which this integration does not handle. Reply in WhatsApp yourself, then skip that message. ${tail}`;
    case "service_window_expired":
      return `WhatsApp support on ${displayPhoneNumber}: a proposed reply passed WhatsApp's 24-hour service window before it was approved. Kiji Pantry deleted the draft and did not contact the customer. Reply in WhatsApp yourself if the customer still needs an answer.`;
    case "turn_attempts_exhausted":
      return `WhatsApp support on ${displayPhoneNumber}: the agent could not answer a customer after ${reason.attempts} attempts, and it stopped trying. Kiji Pantry sent nothing. Reply in WhatsApp yourself, or wait for the customer's next message, which the agent tries again.`;
    case "send_indeterminate":
      return `${head} WhatsApp did not confirm whether an approved reply was delivered. Kiji Pantry will not retry it: check WhatsApp and record what you find. ${tail}`;
  }
}
