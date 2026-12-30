import type { SqlStorage } from "@cloudflare/workers-types";

import {
  readWhatsAppSendAuthority,
  recordWhatsAppMessageReceipt,
  type WhatsAppSendRefusal,
} from "../data/whatsapp";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  newRequestId,
  parseIntegrationAccountId,
  parseOrganisationId,
} from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { isActorExecutionActive } from "@kiji-kinetics/actor-runtime/actors/actor-execution-quiescence";
import { resolveWhatsAppOrganisationCredential } from "../whatsapp/credential";
import { sendWhatsAppText } from "@kiji-kinetics/connections/whatsapp/graph";
import {
  appendWhatsAppEnvelopeEntry,
  claimWhatsAppProposalForSend,
  latestWhatsAppProposal,
  openWhatsAppProposals,
  pauseWhatsAppRuntime,
  readWhatsAppCase,
  readWhatsAppRuntime,
  recordWhatsAppProposal,
  WHATSAPP_DISPOSAL_EVENTS,
  type WhatsAppProposalRow,
} from "./connector-whatsapp";
import type { WhatsAppContentCipher } from "./whatsapp-active-content";
import {
  advanceWhatsAppProposal,
  WHATSAPP_SEND_ATTEMPT_LEASE_MS,
} from "./whatsapp-reply-proposal-transition";

type WhatsAppProposalError = { readonly code: string };

type WhatsAppProposalPreview = {
  readonly proposalId: string;
  readonly version: number;
  readonly caseId: string;
  readonly customerWaId: string;
  readonly author: "agent" | "human";
  readonly body: string;
  readonly bodyDigest: string;
  readonly state: WhatsAppProposalRow["state"];
  readonly serviceWindowExpiresAt: number;
  readonly expiresAt: number;
};

export type WhatsAppProposalPreviewOutcome =
  | { readonly kind: "current"; readonly preview: WhatsAppProposalPreview }
  | { readonly kind: "proposal_missing" }
  | { readonly kind: "expired" }
  | { readonly kind: "send_indeterminate"; readonly version: number };

export async function previewWhatsAppProposal(
  input: Readonly<{
    sql: SqlStorage;
    scope: OrganisationExecutionScope;
    cipher: WhatsAppContentCipher;
    proposalId: string;
    now: number;
  }>,
): Promise<Result<WhatsAppProposalPreviewOutcome, WhatsAppProposalError>> {
  if (!(await isActorExecutionActive(input.sql, input.scope)))
    return { ok: false, error: { code: "connector_placement_conflict" } };
  const runtime = readWhatsAppRuntime(input.sql);
  if (runtime === null || runtime.organisationId !== input.scope.organisationId)
    return {
      ok: false,
      error: { code: "connector_whatsapp_identity_invalid" },
    };
  const proposal = latestWhatsAppProposal(input.sql, input.proposalId);
  if (proposal === null)
    return { ok: true, value: { kind: "proposal_missing" } };
  if (proposal.state === "send_indeterminate") {
    return {
      ok: true,
      value: { kind: "send_indeterminate", version: proposal.version },
    };
  }
  if (proposal.state === "expired") {
    return { ok: true, value: { kind: "expired" } };
  }
  if (proposal.state !== "awaiting_approval" && proposal.state !== "sending") {
    return { ok: true, value: { kind: "proposal_missing" } };
  }
  if (
    proposal.state === "awaiting_approval" &&
    (input.now > proposal.expiresAt ||
      input.now > proposal.serviceWindowExpiresAt)
  ) {
    advanceWhatsAppProposal(
      input.sql,
      proposal,
      { event: "expire" },
      input.now,
    );
    return { ok: true, value: { kind: "expired" } };
  }
  if (proposal.nonceB64 === null || proposal.ciphertextB64 === null) {
    return { ok: true, value: { kind: "proposal_missing" } };
  }
  const opened = await input.cipher.open(
    proposal.caseId,
    {
      kind: "proposal",
      proposalId: proposal.proposalId,
      version: proposal.version,
    },
    { nonceB64: proposal.nonceB64, ciphertextB64: proposal.ciphertextB64 },
  );
  if (!opened.ok) return { ok: false, error: { code: opened.error.code } };
  if (!(await isActorExecutionActive(input.sql, input.scope)))
    return { ok: false, error: { code: "connector_placement_conflict" } };
  return {
    ok: true,
    value: {
      kind: "current",
      preview: {
        proposalId: proposal.proposalId,
        version: proposal.version,
        caseId: proposal.caseId,
        customerWaId: proposal.customerWaId,
        author: proposal.author,
        body: opened.value,
        bodyDigest: proposal.bodyDigest,
        state: proposal.state,
        serviceWindowExpiresAt: proposal.serviceWindowExpiresAt,
        expiresAt: proposal.expiresAt,
      },
    },
  };
}

type WhatsAppProposalEditOutcome =
  | {
      readonly kind: "versioned";
      readonly version: number;
      readonly bodyDigest: string;
    }
  | { readonly kind: "proposal_missing" }
  | { readonly kind: "expired" };

export async function editWhatsAppProposal(
  input: Readonly<{
    sql: SqlStorage;
    authorizeExecution: () => Promise<boolean>;
    cipher: WhatsAppContentCipher;
    proposalId: string;
    body: string;
    maxReplyChars: number;
    now: number;
  }>,
): Promise<Result<WhatsAppProposalEditOutcome, WhatsAppProposalError>> {
  if (!(await input.authorizeExecution()))
    return {
      ok: false,
      error: { code: "session_execution_authority_inactive" },
    };
  const proposal = latestWhatsAppProposal(input.sql, input.proposalId);
  if (proposal === null || proposal.state !== "awaiting_approval") {
    return { ok: true, value: { kind: "proposal_missing" } };
  }
  if (
    input.now > proposal.expiresAt ||
    input.now > proposal.serviceWindowExpiresAt
  ) {
    advanceWhatsAppProposal(
      input.sql,
      proposal,
      { event: "expire" },
      input.now,
    );
    return { ok: true, value: { kind: "expired" } };
  }
  const body = input.body.trim();
  if (body.length === 0 || body.length > input.maxReplyChars) {
    return { ok: false, error: { code: "whatsapp_proposal_body_invalid" } };
  }
  const version = proposal.version + 1;
  const bodyDigest = await input.cipher.digest(body);
  const sealed = await input.cipher.seal(
    proposal.caseId,
    { kind: "proposal", proposalId: proposal.proposalId, version },
    body,
  );
  if (!(await input.authorizeExecution()))
    return {
      ok: false,
      error: { code: "session_execution_authority_inactive" },
    };
  recordWhatsAppProposal(input.sql, {
    proposalId: proposal.proposalId,
    version,
    caseId: proposal.caseId,
    customerWaId: proposal.customerWaId,
    author: proposal.author,
    bodyDigest,
    nonceB64: sealed.nonceB64,
    ciphertextB64: sealed.ciphertextB64,
    policyVersion: proposal.policyVersion,
    credentialGeneration: proposal.credentialGeneration,
    serviceWindowExpiresAt: proposal.serviceWindowExpiresAt,
    expiresAt: proposal.expiresAt,
    now: input.now,
  });
  return { ok: true, value: { kind: "versioned", version, bodyDigest } };
}

export type WhatsAppDispatchOutcome =
  | {
      readonly kind: "sent";
      readonly whatsappMessageId: string;
      readonly version: number;
      readonly bodyDigest: string;
    }
  | {
      readonly kind: "stale_approval";
      readonly currentVersion: number;
      readonly currentBodyDigest: string;
    }
  | { readonly kind: "proposal_missing" }
  | { readonly kind: "expired" }
  | { readonly kind: "service_window_closed" }
  | {
      readonly kind: "refused";
      readonly reason:
        WhatsAppSendRefusal | "ownership_conflict" | "authority_moved";
    }
  | { readonly kind: "rejected"; readonly providerCode: string | null }
  | { readonly kind: "send_indeterminate"; readonly reason: string };

export async function dispatchWhatsAppReply(
  input: Readonly<{
    sql: SqlStorage;
    authorizeExecution: () => Promise<boolean>;
    scope: OrganisationExecutionScope;
    cipher: WhatsAppContentCipher;
    env: Env;
    proposalId: string;
    approvedVersion: number;
    approvedBodyDigest: string;
    approvedBy: string;
    now: number;
    fetcher: typeof fetch;
    armAlarm?: () => Promise<unknown>;
  }>,
): Promise<Result<WhatsAppDispatchOutcome, WhatsAppProposalError>> {
  if (!(await input.authorizeExecution()))
    return {
      ok: false,
      error: { code: "session_execution_authority_inactive" },
    };
  if (!(await isActorExecutionActive(input.sql, input.scope)))
    return { ok: false, error: { code: "connector_placement_conflict" } };
  const runtime = readWhatsAppRuntime(input.sql);
  if (runtime === null || runtime.disabledAt !== null) {
    return { ok: false, error: { code: "connector_whatsapp_runtime_missing" } };
  }
  if (runtime.organisationId !== input.scope.organisationId)
    return {
      ok: false,
      error: { code: "connector_whatsapp_identity_invalid" },
    };
  if (
    runtime.processing.kind === "paused" &&
    runtime.processing.reason.kind === "send_indeterminate"
  ) {
    return { ok: false, error: { code: "connector_whatsapp_case_fenced" } };
  }
  const proposal = latestWhatsAppProposal(input.sql, input.proposalId);
  if (proposal === null)
    return { ok: true, value: { kind: "proposal_missing" } };
  if (proposal.state === "sent") {
    return proposal.sentMessageId === null
      ? { ok: false, error: { code: "whatsapp_proposal_sent_without_receipt" } }
      : {
          ok: true,
          value: {
            kind: "sent",
            whatsappMessageId: proposal.sentMessageId,
            version: proposal.version,
            bodyDigest: proposal.bodyDigest,
          },
        };
  }
  if (proposal.state === "send_indeterminate") {
    return {
      ok: true,
      value: { kind: "send_indeterminate", reason: "already_indeterminate" },
    };
  }
  if (proposal.state === "expired") {
    return { ok: true, value: { kind: "expired" } };
  }
  if (proposal.state === "sending") {
    if (abandonSendAttempt(input.sql, proposal, input.now))
      return fencedIndeterminate(
        input.sql,
        proposal,
        "whatsapp_send_attempt_unfinished",
        input.now,
      );
    return {
      ok: true,
      value: {
        kind: "stale_approval",
        currentVersion: proposal.version,
        currentBodyDigest: proposal.bodyDigest,
      },
    };
  }
  if (proposal.state !== "awaiting_approval") {
    return { ok: true, value: { kind: "proposal_missing" } };
  }
  if (
    proposal.version !== input.approvedVersion ||
    proposal.bodyDigest !== input.approvedBodyDigest
  ) {
    return {
      ok: true,
      value: {
        kind: "stale_approval",
        currentVersion: proposal.version,
        currentBodyDigest: proposal.bodyDigest,
      },
    };
  }
  if (input.now > proposal.expiresAt) {
    advanceWhatsAppProposal(
      input.sql,
      proposal,
      { event: "expire" },
      input.now,
    );
    return { ok: true, value: { kind: "expired" } };
  }
  if (input.now >= proposal.serviceWindowExpiresAt) {
    advanceWhatsAppProposal(
      input.sql,
      proposal,
      { event: "expire" },
      input.now,
    );
    return { ok: true, value: { kind: "service_window_closed" } };
  }
  const organisationId = parseOrganisationId(runtime.organisationId);
  const integrationAccountId = parseIntegrationAccountId(
    runtime.integrationAccountId,
  );
  if (!organisationId.ok || !integrationAccountId.ok) {
    return {
      ok: false,
      error: { code: "connector_whatsapp_identity_invalid" },
    };
  }
  const authority = await readWhatsAppSendAuthority({
    db: input.scope.database,
    organisationId: organisationId.value,
    integrationAccountId: integrationAccountId.value,
    caseId: proposal.caseId,
  });
  if (!(await isActorExecutionActive(input.sql, input.scope)))
    return { ok: false, error: { code: "connector_placement_conflict" } };
  if (authority.kind === "unauthorized") {
    return { ok: true, value: { kind: "refused", reason: authority.reason } };
  }
  if (
    authority.customerWaId !== proposal.customerWaId ||
    authority.policyVersion !== proposal.policyVersion ||
    authority.credentialGeneration !== proposal.credentialGeneration ||
    authority.supportBindingId !== runtime.supportBindingId ||
    authority.bindingRevision !== runtime.bindingRevision
  ) {
    return { ok: true, value: { kind: "refused", reason: "authority_moved" } };
  }
  const ownershipAllowsSend =
    proposal.author === "agent"
      ? authority.ownership.kind === "agent_active" &&
        authority.handoffRequestedAt === null
      : authority.ownership.kind === "human_owned";
  if (!ownershipAllowsSend) {
    return {
      ok: true,
      value: { kind: "refused", reason: "ownership_conflict" },
    };
  }
  if (proposal.nonceB64 === null || proposal.ciphertextB64 === null) {
    return { ok: true, value: { kind: "proposal_missing" } };
  }
  const opened = await input.cipher.open(
    proposal.caseId,
    {
      kind: "proposal",
      proposalId: proposal.proposalId,
      version: proposal.version,
    },
    { nonceB64: proposal.nonceB64, ciphertextB64: proposal.ciphertextB64 },
  );
  if (!opened.ok) return { ok: false, error: { code: opened.error.code } };
  const frozenDigest = await input.cipher.digest(opened.value);
  if (frozenDigest !== proposal.bodyDigest) {
    return {
      ok: false,
      error: { code: "whatsapp_proposal_body_digest_mismatch" },
    };
  }
  if (!(await isActorExecutionActive(input.sql, input.scope)))
    return { ok: false, error: { code: "connector_placement_conflict" } };
  const credential = await resolveWhatsAppOrganisationCredential({
    env: input.env,
    scope: input.scope,
    integrationAccountId: integrationAccountId.value,
    now: input.now,
  });
  if (!credential.ok)
    return { ok: false, error: { code: credential.error.code } };
  if (credential.value.credentialGeneration !== proposal.credentialGeneration) {
    return { ok: true, value: { kind: "refused", reason: "authority_moved" } };
  }
  if (!(await isActorExecutionActive(input.sql, input.scope)))
    return { ok: false, error: { code: "connector_placement_conflict" } };
  if (!(await input.authorizeExecution()))
    return {
      ok: false,
      error: { code: "session_execution_authority_inactive" },
    };
  const claim = claimWhatsAppProposalForSend(input.sql, {
    proposalId: proposal.proposalId,
    version: proposal.version,
    bodyDigest: proposal.bodyDigest,
    now: input.now,
  });
  if (claim.kind === "already_sent") {
    return {
      ok: true,
      value: {
        kind: "sent",
        whatsappMessageId: claim.whatsappMessageId,
        version: proposal.version,
        bodyDigest: proposal.bodyDigest,
      },
    };
  }
  if (claim.kind !== "claimed") {
    return {
      ok: true,
      value: {
        kind: "stale_approval",
        currentVersion: proposal.version,
        currentBodyDigest: proposal.bodyDigest,
      },
    };
  }
  const attempt = claim.proposal;
  try {
    await input.armAlarm?.();
  } catch {
    traceWarn("connector.whatsapp_send_alarm_failed", {
      requestId: newRequestId(),
    });
  }
  const outcome = await sendWhatsAppText({
    phoneNumberId: authority.phoneNumberId,
    recipientWaId: authority.customerWaId,
    body: opened.value,
    accessToken: credential.value.accessToken,
    fetcher: input.fetcher,
  });
  if (outcome.kind === "indeterminate") {
    traceWarn("connector.whatsapp_send_indeterminate", {
      requestId: newRequestId(),
      reason: outcome.reason,
    });
    if (
      !advanceWhatsAppProposal(
        input.sql,
        attempt,
        { event: "outcome_unknown" },
        input.now,
      ).ok
    )
      return settledElsewhere(input.sql, attempt, outcome.kind);
    return fencedIndeterminate(input.sql, attempt, outcome.reason, input.now);
  }
  if (outcome.kind === "rejected") {
    const current = latestWhatsAppProposal(input.sql, attempt.proposalId);
    const deadlinesOpen =
      current !== null &&
      input.now <= current.expiresAt &&
      input.now < current.serviceWindowExpiresAt;
    const returned = deadlinesOpen
      ? advanceWhatsAppProposal(
          input.sql,
          attempt,
          { event: "provider_rejected" },
          input.now,
          { deadlines_open: () => deadlinesOpen },
        )
      : advanceWhatsAppProposal(
          input.sql,
          attempt,
          { event: "provider_rejected_late" },
          input.now,
          { deadlines_passed: () => !deadlinesOpen },
        );
    if (!returned.ok) return settledElsewhere(input.sql, attempt, outcome.kind);
    return returned.value === "expired"
      ? { ok: true, value: { kind: "expired" } }
      : {
          ok: true,
          value: { kind: "rejected", providerCode: outcome.error.providerCode },
        };
  }
  const sealedOutbound = await input.cipher.seal(
    proposal.caseId,
    { kind: "message", providerMessageId: outcome.whatsappMessageId },
    opened.value,
  );
  if (
    !advanceWhatsAppProposal(
      input.sql,
      attempt,
      {
        event: "provider_accepted",
        sentMessageId: outcome.whatsappMessageId,
      },
      input.now,
    ).ok
  )
    return settledElsewhere(input.sql, attempt, outcome.kind);
  if (readWhatsAppCase(input.sql, proposal.caseId)?.closedAt === null)
    appendWhatsAppEnvelopeEntry(input.sql, {
      caseId: proposal.caseId,
      direction: "outbound",
      providerMessageId: outcome.whatsappMessageId,
      nonceB64: sealedOutbound.nonceB64,
      ciphertextB64: sealedOutbound.ciphertextB64,
      bytes: sealedOutbound.bytes,
      occurredAt: input.now,
      limits: runtime.limits,
    });
  await recordWhatsAppMessageReceipt({
    db: input.scope.database,
    organisationId: organisationId.value,
    integrationAccountId: integrationAccountId.value,
    providerMessageId: outcome.whatsappMessageId,
    customerWaId: authority.customerWaId,
    caseId: proposal.caseId,
    direction: "outbound",
    bodyDigest: await input.cipher.digest(opened.value),
    bodyBytes: sealedOutbound.bytes,
    policyVersion: proposal.policyVersion,
    providerTimestamp: input.now,
    now: input.now,
  });
  return {
    ok: true,
    value: {
      kind: "sent",
      whatsappMessageId: outcome.whatsappMessageId,
      version: proposal.version,
      bodyDigest: proposal.bodyDigest,
    },
  };
}

function settledElsewhere(
  sql: SqlStorage,
  attempt: WhatsAppProposalRow,
  providerOutcome: string,
): Result<WhatsAppDispatchOutcome, WhatsAppProposalError> {
  const current = latestWhatsAppProposal(sql, attempt.proposalId);
  traceWarn("connector.whatsapp_send_settled_after_move", {
    requestId: newRequestId(),
    reason: providerOutcome,
    state: current?.state ?? "missing",
  });
  if (current === null || current.version !== attempt.version)
    return { ok: true, value: { kind: "proposal_missing" } };
  switch (current.state) {
    case "sent":
      return current.sentMessageId === null
        ? {
            ok: false,
            error: { code: "whatsapp_proposal_sent_without_receipt" },
          }
        : {
            ok: true,
            value: {
              kind: "sent",
              whatsappMessageId: current.sentMessageId,
              version: current.version,
              bodyDigest: current.bodyDigest,
            },
          };
    case "send_indeterminate":
      return {
        ok: true,
        value: { kind: "send_indeterminate", reason: "already_indeterminate" },
      };
    case "expired":
      return { ok: true, value: { kind: "expired" } };
    default:
      return { ok: true, value: { kind: "proposal_missing" } };
  }
}

function abandonSendAttempt(
  sql: SqlStorage,
  attempt: WhatsAppProposalRow,
  now: number,
): boolean {
  const leaseEnded = now >= attempt.updatedAt + WHATSAPP_SEND_ATTEMPT_LEASE_MS;
  return (
    leaseEnded &&
    advanceWhatsAppProposal(sql, attempt, { event: "abandon" }, now, {
      attempt_lease_ended: () => leaseEnded,
    }).ok
  );
}

function fencedIndeterminate(
  sql: SqlStorage,
  proposal: WhatsAppProposalRow,
  reason: string,
  now: number,
): Result<WhatsAppDispatchOutcome, WhatsAppProposalError> {
  pauseWhatsAppRuntime(sql, {
    reason: {
      kind: "send_indeterminate",
      proposalId: proposal.proposalId,
      caseId: proposal.caseId,
    },
    now,
  });
  return { ok: true, value: { kind: "send_indeterminate", reason } };
}

export function fenceAbandonedWhatsAppSends(
  sql: SqlStorage,
  now: number,
): readonly string[] {
  const notices: string[] = [];
  for (const proposal of openWhatsAppProposals(sql, null)) {
    if (proposal.state !== "sending" || !abandonSendAttempt(sql, proposal, now))
      continue;
    traceWarn("connector.whatsapp_send_indeterminate", {
      requestId: newRequestId(),
      reason: "whatsapp_send_attempt_unfinished",
    });
    const paused = pauseWhatsAppRuntime(sql, {
      reason: {
        kind: "send_indeterminate",
        proposalId: proposal.proposalId,
        caseId: proposal.caseId,
      },
      now,
    });
    if (paused.pendingNoticeKey !== null) notices.push(paused.pendingNoticeKey);
  }
  return notices;
}

type WhatsAppDisposalOutcome =
  | { readonly kind: "disposed"; readonly state: WhatsAppProposalRow["state"] }
  | { readonly kind: "proposal_missing" };

export function disposeWhatsAppProposal(
  input: Readonly<{
    sql: SqlStorage;
    proposalId: string;
    state: Extract<
      WhatsAppProposalRow["state"],
      "rejected" | "taken_over" | "revoked" | "expired"
    >;
    now: number;
  }>,
): WhatsAppDisposalOutcome {
  const proposal = latestWhatsAppProposal(input.sql, input.proposalId);
  if (proposal === null) return { kind: "proposal_missing" };
  const moved = advanceWhatsAppProposal(
    input.sql,
    proposal,
    { event: WHATSAPP_DISPOSAL_EVENTS[input.state] },
    input.now,
  );
  return moved.ok
    ? { kind: "disposed", state: moved.value }
    : { kind: "proposal_missing" };
}

export type WhatsAppIndeterminateResolution =
  | { readonly kind: "delivered"; readonly whatsappMessageId: string }
  | { readonly kind: "not_delivered" };

export function resolveWhatsAppIndeterminateSend(
  input: Readonly<{
    sql: SqlStorage;
    proposalId: string;
    resolution: WhatsAppIndeterminateResolution;
    now: number;
  }>,
): Result<
  { readonly kind: "resolved"; readonly state: WhatsAppProposalRow["state"] },
  WhatsAppProposalError
> {
  const proposal = latestWhatsAppProposal(input.sql, input.proposalId);
  if (proposal === null || proposal.state !== "send_indeterminate") {
    return {
      ok: false,
      error: { code: "whatsapp_proposal_not_indeterminate" },
    };
  }
  const resolved =
    input.resolution.kind === "delivered"
      ? advanceWhatsAppProposal(
          input.sql,
          proposal,
          {
            event: "operator_saw_delivery",
            sentMessageId: input.resolution.whatsappMessageId,
          },
          input.now,
        )
      : advanceWhatsAppProposal(
          input.sql,
          proposal,
          { event: "operator_saw_no_delivery" },
          input.now,
        );
  if (!resolved.ok)
    return {
      ok: false,
      error: { code: "whatsapp_proposal_not_indeterminate" },
    };
  return { ok: true, value: { kind: "resolved", state: resolved.value } };
}

export async function composeWhatsAppHumanReply(
  input: Readonly<{
    sql: SqlStorage;
    authorizeExecution: () => Promise<boolean>;
    cipher: WhatsAppContentCipher;
    caseId: string;
    proposalId: string;
    body: string;
    maxReplyChars: number;
    now: number;
    expiresAt: number;
  }>,
): Promise<
  Result<
    {
      readonly proposalId: string;
      readonly version: number;
      readonly bodyDigest: string;
    },
    WhatsAppProposalError
  >
> {
  if (!(await input.authorizeExecution()))
    return {
      ok: false,
      error: { code: "session_execution_authority_inactive" },
    };
  const runtime = readWhatsAppRuntime(input.sql);
  const supportCase = readWhatsAppCase(input.sql, input.caseId);
  if (
    runtime === null ||
    runtime.disabledAt !== null ||
    supportCase === null ||
    supportCase.closedAt !== null
  ) {
    return {
      ok: false,
      error: { code: "connector_whatsapp_case_unavailable" },
    };
  }
  const body = input.body.trim();
  if (body.length === 0 || body.length > input.maxReplyChars) {
    return { ok: false, error: { code: "whatsapp_proposal_body_invalid" } };
  }
  const bodyDigest = await input.cipher.digest(body);
  const sealed = await input.cipher.seal(
    input.caseId,
    { kind: "proposal", proposalId: input.proposalId, version: 1 },
    body,
  );
  if (!(await input.authorizeExecution()))
    return {
      ok: false,
      error: { code: "session_execution_authority_inactive" },
    };
  recordWhatsAppProposal(input.sql, {
    proposalId: input.proposalId,
    version: 1,
    caseId: input.caseId,
    customerWaId: supportCase.customerWaId,
    author: "human",
    bodyDigest,
    nonceB64: sealed.nonceB64,
    ciphertextB64: sealed.ciphertextB64,
    policyVersion: runtime.policyVersion,
    credentialGeneration: runtime.credentialGeneration,
    serviceWindowExpiresAt: supportCase.serviceWindowExpiresAt,
    expiresAt: input.expiresAt,
    now: input.now,
  });
  return {
    ok: true,
    value: { proposalId: input.proposalId, version: 1, bodyDigest },
  };
}
