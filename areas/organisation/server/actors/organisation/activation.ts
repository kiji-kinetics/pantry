import type { OrganisationModuleHost } from "@kiji-kinetics/tenancy/actors/organisation/module-host";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { Env } from "@kiji-kinetics/kernel/env";
import { faultInjectionEnabled } from "@kiji-kinetics/kernel/fault-injection-auth";
import {
  activatePendingIntegrationAccounts,
  beginOnboardingActivation,
  checkpointActivationStep,
  completeOnboardingActivation,
  failOnboardingActivation,
  type ActivationContext,
  type ActivationFailureReceipt,
  type ActivationReceipt,
  type OnboardingActivationInput,
} from "../../data/activation";
import {
  newRequestId,
  parseThreadKey,
  type ChannelId,
  type OrganisationId,
  type ThreadKey,
  type WorkspaceId,
} from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import { compilePublishAndActivateOrganisationPolicy } from "@kiji-kinetics/authority/policy-snapshot";
import {
  compileAndStoreCueSnapshot,
  writeTierOneCommerceSubscription,
} from "@kiji-kinetics/agent/cues/engine";
import type { Result } from "@kiji-kinetics/kernel/result";
import { errorMessage } from "@kiji-kinetics/std";
import {
  armOnboardingActivationAcceptanceFault,
  clearOnboardingActivationAcceptanceFault,
  consumeOnboardingActivationAcceptanceFault,
  inspectOnboardingActivationAcceptanceFault,
  type OnboardingActivationAcceptanceFaultError,
  type OnboardingActivationAcceptanceFaultInput,
  type OnboardingActivationAcceptanceFaultInspection,
  type OnboardingActivationAcceptanceFaultRecord,
} from "../../contract/onboarding-activation-acceptance-fault";
import type {
  ActivationExecutionFailure,
  OnboardingActivationError,
} from "../../contract/activation-types";

async function ensureActivationReadinessStep(
  db: OrganisationDatabase,
  context: ActivationContext,
  now: number,
): Promise<void> {
  if (context.completedSteps.has("readiness")) {
    return;
  }
  await checkpointActivationStep({
    db,
    context,
    step: "readiness",
    receipt: {
      readinessVersion: context.readinessVersion,
      readinessHash: context.readinessHash,
    },
    now,
  });
}

/** The one method of the Organisation actor that the placement step calls. */
type OrganisationRecordWriter = Readonly<{
  ensureOrganisation(
    input: Readonly<{
      organisationId: OrganisationId;
      name: string;
      plan: "beta";
      status: "active";
      createdAt: number;
    }>,
  ): Promise<unknown>;
}>;

async function ensureActivationPlacementStep(
  organisation: OrganisationRecordWriter,
  db: OrganisationDatabase,
  context: ActivationContext,
  now: number,
): Promise<void> {
  if (context.completedSteps.has("placement")) {
    return;
  }
  await organisation.ensureOrganisation({
    organisationId: context.organisationId,
    name: context.organisationName,
    plan: "beta",
    status: "active",
    createdAt: now,
  });
  await checkpointActivationStep({
    db,
    context,
    step: "placement",
    receipt: { actor: "organisation", status: "active" },
    now,
  });
}

async function ensureActivationPolicyStep(
  organisation: Parameters<
    typeof compilePublishAndActivateOrganisationPolicy
  >[0]["organisation"],
  env: Env,
  scope: OrganisationExecutionScope,
  context: ActivationContext,
  now: number,
): Promise<Result<null, { readonly code: "activation_policy_failed" }>> {
  if (context.completedSteps.has("policy")) {
    return { ok: true, value: null };
  }
  const published = await compilePublishAndActivateOrganisationPolicy({
    bindings: {
      db: scope.database,
      kv: env.POLICY_KV,
    },
    organisationId: context.organisationId,
    organisation,
    now,
  });
  if (!published.ok) {
    return { ok: false, error: { code: "activation_policy_failed" } };
  }
  await checkpointActivationStep({
    db: scope.database,
    context,
    step: "policy",
    receipt: {
      setupSnapshotId: context.policySnapshotId,
      policyVersion: published.value.snapshot.version,
    },
    now,
  });
  return { ok: true, value: null };
}

async function ensureActivationCueStep(
  env: Env,
  scope: OrganisationExecutionScope,
  context: ActivationContext,
  now: number,
): Promise<Result<null, { readonly code: "activation_cues_failed" }>> {
  if (context.completedSteps.has("cues")) {
    return { ok: true, value: null };
  }
  try {
    await materializeCueSelection(scope.database, context);
    const snapshot = await compileAndStoreCueSnapshot({
      db: scope.database,
      kv: env.POLICY_KV,
      organisationId: context.organisationId,
      now,
    });
    await checkpointActivationStep({
      db: scope.database,
      context,
      step: "cues",
      receipt: {
        setupSnapshotId: context.cueSnapshotId,
        cueVersion: snapshot.version,
        subscriptionCount: snapshot.subscriptions.length,
      },
      now,
    });
    return { ok: true, value: null };
  } catch {
    return { ok: false, error: { code: "activation_cues_failed" } };
  }
}

async function materializeCueSelection(
  db: OrganisationDatabase,
  context: ActivationContext,
): Promise<void> {
  const threadKey = parseThreadKey(
    `slack:${context.cueSelection.workspaceId}:${context.cueSelection.channelId}:channel`,
  );
  if (!threadKey.ok) {
    throw new Error("cue target thread invariant failed");
  }
  await materializeCommerceCues(
    db,
    context.organisationId,
    context.cueSelection.workspaceId,
    context.cueSelection.channelId,
    threadKey.value,
  );
}

async function materializeCommerceCues(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  workspaceId: WorkspaceId,
  channelId: ChannelId,
  threadKey: ThreadKey,
): Promise<void> {
  await writeTierOneCommerceSubscription({
    db,
    organisationId,
    subscriptionId: "onboarding-commerce-inventory-low-stock",
    workspaceId,
    channelId,
    threadKey,
    eventType: "inventory_low_stock",
    template:
      "Inventory crossed the stock policy reorder point. Review the item and propose replenishment.",
    delivery: { kind: "immediate" },
    debounceMs: 30 * 60 * 1000,
    maxPerHour: 6,
  });
}

async function ensureActivationAccountsStep(
  db: OrganisationDatabase,
  context: ActivationContext,
  now: number,
): Promise<void> {
  if (context.completedSteps.has("accounts")) {
    return;
  }
  const activatedAccounts = await activatePendingIntegrationAccounts({
    db,
    organisationId: context.organisationId,
    now,
  });
  await checkpointActivationStep({
    db,
    context,
    step: "accounts",
    receipt: { activatedAccounts },
    now,
  });
}

async function recordActivationFailure(
  db: OrganisationDatabase,
  context: ActivationContext,
  failureCode: ActivationExecutionFailure["code"],
  now: number,
): Promise<ActivationFailureReceipt> {
  return failOnboardingActivation({
    db,
    context,
    failureCode,
    now,
  });
}

function activationExecutionFailure(
  code: ActivationExecutionFailure["code"],
  receipt: ActivationFailureReceipt,
): ActivationExecutionFailure {
  return {
    code,
    correlationId: receipt.correlationId,
    supportReference: receipt.supportReference,
  };
}

/** What an onboarding activation needs from the rest of the Organisation. */
type OnboardingActivationParts = Parameters<
  typeof ensureActivationPlacementStep
>[0] &
  Parameters<typeof ensureActivationPolicyStep>[0];

/**
 * The onboarding activation of the Organisation: the activation steps, and
 * the acceptance fault that interrupts them in a fault journey.
 */
export class OrganisationActivation {
  constructor(
    private readonly host: OrganisationModuleHost,
    /**
     * The two steps of an onboarding activation that other parts of the
     * Organisation own: its record and its policy.
     */
    private readonly organisation: OnboardingActivationParts,
  ) {}

  async activateOnboarding(
    input: OnboardingActivationInput,
  ): Promise<Result<ActivationReceipt, OnboardingActivationError>> {
    return this.host.command(
      input.organisationId,
      this.admittedActivateOnboarding.bind(this, input),
    );
  }

  private async admittedActivateOnboarding(
    input: OnboardingActivationInput,
    scope: OrganisationExecutionScope,
  ): Promise<Result<ActivationReceipt, OnboardingActivationError>> {
    const started = await beginOnboardingActivation({
      db: scope.database,
      request: input,
      fence: scope,
    });
    if (!started.ok) {
      return started;
    }
    if (started.value.kind === "completed") {
      return { ok: true, value: started.value.receipt };
    }
    const context = started.value.context;
    try {
      await ensureActivationReadinessStep(scope.database, context, input.now);
      await ensureActivationPlacementStep(
        this.organisation,
        scope.database,
        context,
        input.now,
      );
      const interrupted = await this.interruptOnboardingActivationForAcceptance(
        scope,
        context,
        input.now,
      );
      if (interrupted !== null) {
        return { ok: false, error: interrupted };
      }
      const policy = await ensureActivationPolicyStep(
        this.organisation,
        this.host.env,
        scope,
        context,
        input.now,
      );
      if (!policy.ok) {
        const failure = await recordActivationFailure(
          scope.database,
          context,
          policy.error.code,
          input.now,
        );
        return {
          ok: false,
          error: activationExecutionFailure(policy.error.code, failure),
        };
      }
      const cues = await ensureActivationCueStep(
        this.host.env,
        scope,
        context,
        input.now,
      );
      if (!cues.ok) {
        const failure = await recordActivationFailure(
          scope.database,
          context,
          cues.error.code,
          input.now,
        );
        return {
          ok: false,
          error: activationExecutionFailure(cues.error.code, failure),
        };
      }
      await ensureActivationAccountsStep(scope.database, context, input.now);
      await checkpointActivationStep({
        db: scope.database,
        context,
        step: "publish",
        receipt: { activationReadyToFinalize: true },
        now: input.now,
      });
      const receipt = await completeOnboardingActivation({
        db: scope.database,
        context,
        now: input.now,
      });
      return { ok: true, value: receipt };
    } catch (error) {
      const failure = await recordActivationFailure(
        scope.database,
        context,
        "activation_publish_failed",
        input.now,
      );
      traceWarn("organisation.onboarding_activation_failed", {
        requestId: newRequestId(),
        organisation_id: context.organisationId,
        activation_attempt_id: context.attemptId,
        error: errorMessage(error),
      });
      return {
        ok: false,
        error: activationExecutionFailure("activation_publish_failed", failure),
      };
    }
  }

  async armOnboardingActivationAcceptanceFault(
    input: OnboardingActivationAcceptanceFaultInput,
  ): Promise<
    Result<
      OnboardingActivationAcceptanceFaultRecord,
      OnboardingActivationAcceptanceFaultError
    >
  > {
    return armOnboardingActivationAcceptanceFault(this.host.ctx.storage, input);
  }

  async inspectOnboardingActivationAcceptanceFault(): Promise<
    Result<
      OnboardingActivationAcceptanceFaultInspection,
      OnboardingActivationAcceptanceFaultError
    >
  > {
    return inspectOnboardingActivationAcceptanceFault(this.host.ctx.storage);
  }

  async clearOnboardingActivationAcceptanceFault(): Promise<void> {
    await clearOnboardingActivationAcceptanceFault(this.host.ctx.storage);
  }

  private async interruptOnboardingActivationForAcceptance(
    scope: OrganisationExecutionScope,
    context: ActivationContext,
    now: number,
  ): Promise<ActivationExecutionFailure | null> {
    if (!faultInjectionEnabled(this.host.env.PANTRY_FAULT_INJECTION_TOKEN)) {
      return null;
    }
    const consumed = await consumeOnboardingActivationAcceptanceFault(
      this.host.ctx.storage,
      now,
    );
    if (!consumed.ok) {
      throw new Error(consumed.error.code);
    }
    if (consumed.value.kind === "inactive") {
      return null;
    }
    const failure = await recordActivationFailure(
      scope.database,
      context,
      "activation_interrupted",
      now,
    );
    traceWarn("organisation.onboarding_activation_acceptance_interrupted", {
      requestId: consumed.value.fault.requestId,
      organisation_id: context.organisationId,
      activation_attempt_id: context.attemptId,
      activation_phase: consumed.value.fault.phase,
    });
    return activationExecutionFailure("activation_interrupted", failure);
  }
}

/** The RPC methods of this module. The Actor class has one method for each. */
export type OrganisationActivationRpc = Pick<
  OrganisationActivation,
  | "activateOnboarding"
  | "armOnboardingActivationAcceptanceFault"
  | "inspectOnboardingActivationAcceptanceFault"
  | "clearOnboardingActivationAcceptanceFault"
>;
