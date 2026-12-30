import {
  resolveActiveCaseActorAtPlacement,
  resolveActiveConnectorActorAtPlacement,
} from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { SlackConnectorActor } from "./actors/slack-connector-rpc";
import type { CaseConnectorRpc } from "@kiji-kinetics/conversation/actors/case/connector-rpc";
import { restoreFlowBinding } from "@kiji-kinetics/conversation/actors/case-walking-path";
import {
  decideHeldOutputRequest,
  HELD_OUTPUT_REQUEST_LIFETIME_MS,
  listHeldOutputReconciliation,
  markHeldOutputRequestReleased,
  type EndedHeldOutputRequest,
  type HeldOutputRequest,
} from "@kiji-kinetics/authority/data/held-output-request";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  newRequestId,
  parseCaseId,
  parseConnectorId,
} from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { approvedOutputDecision } from "@kiji-kinetics/authority/policy/information-flow/index";
import { refreshSlackRequestAuthority } from "@kiji-kinetics/authority/request-authority/index";
import {
  heldEffectDecisionNoticeText,
  heldOutputEndNoticeText,
} from "./held-output-notice";

export async function releaseHeldOutputDecision(
  env: Env,
  scope: OrganisationExecutionScope,
  stored: HeldOutputRequest,
): Promise<boolean> {
  if (stored.status === "pending") return false;
  if (stored.releasedAt !== null) return true;
  const finished = await finishHeldOutput(env, scope, stored).catch(
    () => false,
  );
  if (finished)
    await markHeldOutputRequestReleased(scope, stored.requestId, Date.now());
  return finished;
}

export async function reconcileHeldOutputRequests(
  input: Readonly<{
    env: Env;
    scope: OrganisationExecutionScope;
    now: number;
  }>,
): Promise<void> {
  const due = await listHeldOutputReconciliation(
    input.scope.database,
    input.scope.organisationId,
    input.now,
  );
  for (const stored of due) {
    let current = stored;
    if (stored.status === "pending") {
      if (stored.createdAt + HELD_OUTPUT_REQUEST_LIFETIME_MS > input.now)
        continue;
      const expired = await decideHeldOutputRequest(input.scope, {
        requestId: stored.requestId,
        end: { status: "expired" },
        now: input.now,
      });
      if (!expired.ok) continue;
      current = expired.value;
    }
    await releaseHeldOutputDecision(input.env, input.scope, current);
  }
}

async function finishHeldEffect(
  env: Env,
  scope: OrganisationExecutionScope,
  stored: Extract<EndedHeldOutputRequest, Readonly<{ subject: "effect" }>>,
): Promise<boolean> {
  if (stored.connectorId === null) return true;
  const connectorId = parseConnectorId(stored.connectorId);
  const caseId = parseCaseId(stored.caseId ?? "");
  if (!connectorId.ok || !caseId.ok) return false;
  const now = Date.now();
  const connector =
    await resolveActiveConnectorActorAtPlacement<SlackConnectorActor>({
      env,
      namespace: env.CONNECTOR,
      organisationId: scope.organisationId,
      placement: scope.placement,
      connectorId: connectorId.value,
      now,
    });
  if (!connector.ok) return false;
  let requestAuthority = null;
  if (stored.status === "allowed") {
    const asked = stored.requestAuthority;
    if (
      asked.kind !== "direct_conversation" &&
      asked.kind !== "shared_conversation"
    )
      return false;
    requestAuthority = await refreshSlackRequestAuthority(
      scope.database,
      asked,
    );
    if (requestAuthority === null) return false;
  } else {
    const caseActor = await resolveActiveCaseActorAtPlacement({
      env,
      namespace: env.CASE,
      organisationId: scope.organisationId,
      caseId: caseId.value,
      placement: scope.placement,
      now,
    });
    if (!caseActor.ok) return false;
    const noted = await caseActor.value.noteRefusedEffect({
      requestId: stored.requestId,
      organisationId: scope.organisationId,
      reason: stored.status,
      requestAuthority: stored.requestAuthority,
      authorityPartitionDigest: stored.effect.authorityPartitionDigest,
      notedAt: now,
    });
    if (!noted.ok) return false;
  }
  const decision = stored.status === "allowed" ? "allow" : "deny";
  const released = await connector.value.releaseSlackPermission({
    identity: {
      organisationId: scope.organisationId,
      connectorId: connectorId.value,
    },
    requestId: stored.requestId,
    decision,
    requestAuthority,
    noticeText: heldEffectDecisionNoticeText(
      stored.status === "expired" ? "expired" : decision,
    ),
  });
  return released.ok;
}

async function finishHeldOutput(
  env: Env,
  scope: OrganisationExecutionScope,
  stored: EndedHeldOutputRequest,
): Promise<boolean> {
  if (stored.subject === "effect") return finishHeldEffect(env, scope, stored);
  const caseId = parseCaseId(stored.caseId ?? "");
  const connectorId = parseConnectorId(stored.connectorId ?? "");
  if (!caseId.ok || !connectorId.ok) return false;
  const now = Date.now();
  const [caseActor, connector] = await Promise.all([
    resolveActiveCaseActorAtPlacement({
      env,
      namespace: env.CASE,
      organisationId: scope.organisationId,
      caseId: caseId.value,
      placement: scope.placement,
      now,
    }),
    resolveActiveConnectorActorAtPlacement<
      SlackConnectorActor & Pick<CaseConnectorRpc, "deliver">
    >({
      env,
      namespace: env.CONNECTOR,
      organisationId: scope.organisationId,
      placement: scope.placement,
      connectorId: connectorId.value,
      now,
    }),
  ]);
  if (!caseActor.ok || !connector.ok) return false;
  const snapshot = await caseActor.value.inspect();
  if (!snapshot.ok) return false;
  const { outputId } = stored;
  const lifecycle = snapshot.value.outputs.find(
    (candidate) => candidate.output.outputId === outputId,
  );
  if (lifecycle === undefined) return false;
  if (lifecycle.kind !== "held" && lifecycle.kind !== "pending") return true;
  const identity = {
    organisationId: scope.organisationId,
    connectorId: connectorId.value,
  };
  if (stored.status === "allowed") {
    const binding = await restoreFlowBinding(lifecycle.output.flowBinding);
    if (!binding.ok) return false;
    const delivered = await connector.value.deliverApprovedOutput({
      identity,
      delivery: lifecycle.output.delivery,
      requestedAt: now,
    });
    if (!delivered.ok || delivered.value.kind === "retry") return false;
    if (delivered.value.kind === "rejected") {
      traceWarn("case.held_output_delivery_rejected", {
        requestId: newRequestId(),
        organisation_id: scope.organisationId,
        request_id: stored.requestId,
        reason: delivered.value.reason,
      });
      const rejected = await caseActor.value.rejectOutput({
        outputId,
        reason: delivered.value.reason,
      });
      return rejected.ok;
    }
    const settled = await caseActor.value.acceptDeliveryReceipt({
      outputId,
      receipt: {
        ...delivered.value.receipt,
        ...(await approvedOutputDecision(binding.value, stored.requestId)),
      },
    });
    if (!settled.ok) return false;
    await connector.value
      .deliver(
        heldOutputEndDelivery(
          identity,
          lifecycle.output.delivery,
          stored.requestId,
          "allowed",
          now,
        ),
      )
      .catch(() => null);
    return true;
  }
  const end = stored.status === "denied" ? "denied" : "expired";
  const dropped = await caseActor.value.dropHeldOutput({
    outputId,
    reason: end,
    requestAuthority: stored.requestAuthority,
    droppedAt: now,
  });
  if (!dropped.ok) return false;
  const notice = await connector.value.deliver(
    heldOutputEndDelivery(
      identity,
      lifecycle.output.delivery,
      stored.requestId,
      end,
      now,
    ),
  );
  return notice.ok && notice.value.kind !== "retry";
}

function heldOutputEndDelivery<Identity, Delivery>(
  identity: Identity,
  delivery: Delivery,
  requestId: string,
  end: "allowed" | "denied" | "expired",
  requestedAt: number,
) {
  return {
    identity,
    delivery: {
      ...delivery,
      deliveryId: `delivery_held_end_${requestId}`,
      content: { kind: "text" as const, text: heldOutputEndNoticeText(end) },
      idempotencyKey: `held_output_end_${requestId}`,
    },
    requestedAt,
  };
}
