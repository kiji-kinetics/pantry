import {
  armAlarmAfterFailedSteps,
  runAlarmSteps,
  runAlarmStepsTogether,
} from "@kiji-kinetics/actor-runtime/actors/lifecycle/actor-alarm";
import {
  createWarmActorSlotSchema,
  eraseWarmActorSlots,
  type WarmActorSlot,
} from "@kiji-kinetics/actor-runtime/actors/warm-actor-slots";
import type { ConnectorIdentity } from "@kiji-kinetics/contracts";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import {
  actorExecutionAdmissionOpen,
  createActorExecutionBarrierSchema,
  isActorExecutionActive,
  settleActorExecution,
} from "@kiji-kinetics/actor-runtime/actors/actor-execution-quiescence";
import {
  createActorActivationSchema,
  admitActorRecovery,
} from "@kiji-kinetics/actor-runtime/actors/actor-activation";
import {
  createActorImportSchema,
  readActivationExportSource,
  type ActorExportError,
} from "@kiji-kinetics/actor-runtime/actors/actor-export";
import {
  createConnectorCaseWorkSchema,
  renewRunningConnectorCaseWorkLeases,
} from "../connector-case-work";
import type { Result } from "@kiji-kinetics/kernel/result";
import { PlacedActor } from "@kiji-kinetics/actor-runtime/actors/lifecycle/placed-actor";
import { armConnectorAlarm } from "./alarm";
import {
  acceptIngress,
  claimDelivery,
  createConnectorSchema,
  finalizeDelivery,
} from "./delivery";
import {
  ignoreUnusedCredentialRoute,
  parseDeliveryRequest,
  parseIngressRequest,
} from "./ingress-parsers";
import { type ConnectorAdmission, invalid } from "./support";
import {
  type ConnectorDeliveryRequest,
  type ConnectorDeliveryResult,
  type ConnectorIngressAcceptance,
  type ConnectorResult,
} from "./types";
import { ConnectorCaseWorkDrain } from "./case-work-drain";
import type {
  ChannelAdapter,
  ChannelAlarmDue,
  ChannelAlarmStep,
  ConnectorChannelHost,
  ConnectorModuleHost,
  ConnectorChannels,
} from "./channel-adapter";

function channelAlarmDue(channel: ChannelAdapter): readonly ChannelAlarmDue[] {
  return channel.alarmDue === undefined ? [] : [channel.alarmDue];
}

export abstract class ConnectorActorBase extends PlacedActor<null> {
  protected abstract readonly channels: ConnectorChannels;

  protected activeCaseWorkDrain: Promise<void> | null = null;

  protected caseWorkDrain: ConnectorCaseWorkDrain | null = null;

  protected readonly executions = new Set<
    Promise<Result<null, ActorExportError>>
  >();

  protected executionQuiescence: Promise<
    Result<null, ActorExportError>
  > | null = null;

  protected createSchema(): void {
    createActorActivationSchema(this.ctx.storage.sql);
    createActorImportSchema(this.ctx.storage.sql);
    createActorExecutionBarrierSchema(this.ctx.storage.sql);
    createConnectorSchema(this.ctx.storage.sql);
    this.ctx.storage.transactionSync(
      createConnectorCaseWorkSchema.bind(null, this.ctx.storage.sql),
    );
    for (const channel of this.channels.adapters)
      channel.createSchema(this.ctx.storage);
    createWarmActorSlotSchema(this.ctx.storage.sql);
  }

  protected async eraseFormerWarmActorSlots(
    slots: readonly WarmActorSlot[],
  ): Promise<void> {
    await eraseWarmActorSlots(this.env, slots);
  }

  protected async drainExecution(): Promise<Result<null, ActorExportError>> {
    const executions = [...this.executions];
    const caseWork = this.activeCaseWorkDrain;
    if (caseWork !== null) {
      const settled = await settleActorExecution(caseWork);
      if (!settled.ok) return settled;
    }
    for (const execution of executions) {
      const settled = await execution;
      if (!settled.ok) return settled;
    }
    return { ok: true, value: null };
  }

  protected async trackExecution<Value>(
    start: () => Promise<Value>,
  ): Promise<Value> {
    const work = start();
    const settlement = settleActorExecution(work);
    this.executions.add(settlement);
    try {
      return await work;
    } finally {
      this.executions.delete(settlement);
    }
  }

  protected async admitExecution(
    identity: ConnectorIdentity,
  ): Promise<OrganisationExecutionScope | null> {
    const scope = await this.admitRecoveredIdentity(identity);
    return scope !== null && actorExecutionAdmissionOpen(this.ctx.storage.sql)
      ? scope
      : null;
  }

  protected async admitAtScope(
    scope: OrganisationExecutionScope,
    identity: ConnectorIdentity,
  ): Promise<OrganisationExecutionScope | null> {
    const activation = readActivationExportSource(this.ctx.storage.sql);
    if (
      !activation.ok ||
      activation.value.identity.objectKind !== "connector" ||
      activation.value.identity.organisationId !== identity.organisationId ||
      activation.value.identity.logicalObjectId !== identity.connectorId ||
      scope.organisationId !== identity.organisationId
    )
      return null;
    return (await isActorExecutionActive(this.ctx.storage.sql, scope))
      ? scope
      : null;
  }

  protected async admitRecoveredIdentity(
    identity: ConnectorIdentity,
  ): Promise<OrganisationExecutionScope | null> {
    if (!actorExecutionAdmissionOpen(this.ctx.storage.sql)) return null;
    const admission = await admitActorRecovery(this.env, this.ctx.storage);
    if (admission.kind !== "admitted") return null;
    const activation = readActivationExportSource(this.ctx.storage.sql);
    if (
      !activation.ok ||
      activation.value.identity.objectKind !== "connector" ||
      activation.value.identity.organisationId !== identity.organisationId ||
      activation.value.identity.logicalObjectId !== identity.connectorId
    )
      return null;
    return admission.scope;
  }

  protected acceptIngressAtScope(
    scope: OrganisationExecutionScope,
    raw: unknown,
  ): Promise<ConnectorIngressAcceptance> {
    return this.acceptAdmittedIngress(this.admitAtScope.bind(this, scope), raw);
  }

  protected async acceptAdmittedIngress(
    admit: ConnectorAdmission,
    raw: unknown,
  ): Promise<ConnectorIngressAcceptance> {
    const input = parseIngressRequest(raw);
    if (input === null) return invalid("connector_ingress_invalid");
    if ((await admit(input.identity)) === null)
      return invalid("connector_placement_conflict");
    return this.ctx.storage.transactionSync(
      acceptIngress.bind(null, this.ctx.storage.sql, input),
    );
  }

  protected deliverAtScope(
    scope: OrganisationExecutionScope,
    raw: unknown,
  ): Promise<ConnectorResult<ConnectorDeliveryResult>> {
    return this.trackExecution(
      this.deliverAdmittedOutput.bind(
        this,
        this.admitAtScope.bind(this, scope),
        scope,
        raw,
      ),
    );
  }

  protected async deliverAdmittedOutput(
    admit: ConnectorAdmission,
    heldScope: OrganisationExecutionScope | null,
    raw: unknown,
  ): Promise<ConnectorResult<ConnectorDeliveryResult>> {
    const input = parseDeliveryRequest(raw);
    if (input === null) return invalid("connector_delivery_invalid");
    const channel = this.channels.delivery;
    const startedRead =
      heldScope !== null &&
      heldScope.organisationId === input.identity.organisationId
        ? channel.startRead(input)
        : null;
    void startedRead?.catch(ignoreUnusedCredentialRoute);
    const scope = await admit(input.identity);
    if (scope === null) return invalid("connector_placement_conflict");
    const claim = this.ctx.storage.transactionSync(
      claimDelivery.bind(null, this.ctx.storage.sql, input),
    );
    if (!claim.ok) return claim;
    if (claim.value.kind !== "claimed") return { ok: true, value: claim.value };
    const claimedInput: ConnectorDeliveryRequest = {
      identity: input.identity,
      delivery: claim.value.delivery,
      requestedAt: input.requestedAt,
    };
    const delivered = await channel.send(
      claimedInput,
      scope,
      scope === heldScope &&
        JSON.stringify(claimedInput.delivery.address) ===
          JSON.stringify(input.delivery.address)
        ? startedRead
        : null,
    );
    return this.ctx.storage.transactionSync(
      finalizeDelivery.bind(
        null,
        this.ctx.storage.sql,
        claimedInput,
        claim.value.attempt,
        delivered,
        channel,
      ),
    );
  }

  protected async runAlarm(): Promise<void> {
    const admission = await admitActorRecovery(this.env, this.ctx.storage);
    if (
      admission.kind !== "admitted" ||
      !(await isActorExecutionActive(this.ctx.storage.sql, admission.scope))
    )
      return;
    if (this.activeCaseWorkDrain !== null) {
      this.ctx.storage.transactionSync(
        renewRunningConnectorCaseWorkLeases.bind(
          null,
          this.ctx.storage.sql,
          Date.now(),
        ),
      );
    }
    for (const channel of this.channels.adapters)
      await channel.beforeCaseWork?.(admission.scope);
    const active = () =>
      isActorExecutionActive(this.ctx.storage.sql, admission.scope);
    if (!(await active())) return;
    this.startCaseWorkDrain();
    const whenActive = (step: ChannelAlarmStep): ChannelAlarmStep => ({
      name: step.name,
      run: async (): Promise<void> => {
        if (await active()) await step.run();
      },
    });
    const together: ChannelAlarmStep[] = [];
    const inOrder: ChannelAlarmStep[] = [];
    for (const channel of this.channels.adapters) {
      const steps = channel.alarmSteps?.(admission.scope);
      if (steps === undefined) continue;
      together.push(...steps.together.map(whenActive));
      inOrder.push(...steps.inOrder.map(whenActive));
    }
    const failed = [
      ...(await runAlarmStepsTogether("connector", together)),
      ...(await runAlarmSteps("connector", inOrder)),
    ];
    if (!(await active())) return;
    await this.armAlarm();
    await armAlarmAfterFailedSteps(this.ctx.storage, this.alarmRetries, failed);
  }

  private readonly alarmRetries = { failures: 0 };

  protected startCaseWorkDrain(
    admitted: OrganisationExecutionScope | null = null,
  ): void {
    if (!actorExecutionAdmissionOpen(this.ctx.storage.sql)) return;
    if (this.caseWorkDrain !== null && this.caseWorkDrain.accept(admitted))
      return;
    const drain = new ConnectorCaseWorkDrain({
      storage: this.ctx.storage,
      env: this.env,
      channel: this.channels.caseWork,
      alarmDue: this.alarmDue(),
    });
    this.caseWorkDrain = drain;
    this.activeCaseWorkDrain = this.runCaseWorkDrain(drain, admitted);
    this.ctx.waitUntil(this.activeCaseWorkDrain);
  }

  protected alarmDue(): readonly ChannelAlarmDue[] {
    return this.channels.adapters.flatMap(channelAlarmDue);
  }

  protected armAlarm(): Promise<ConnectorResult<null>> {
    return armConnectorAlarm(this.ctx.storage, this.alarmDue());
  }

  protected readonly moduleHost: ConnectorModuleHost = (() => {
    const actor = this;
    return {
      get ctx() {
        return actor.ctx;
      },
      get env() {
        return actor.env;
      },
      admitExecution: (identity) => actor.admitExecution(identity),
      armAlarm: () => actor.armAlarm(),
      trackExecution: (start) => actor.trackExecution(start),
    };
  })();

  protected channelHost(): ConnectorChannelHost {
    return {
      storage: this.ctx.storage,
      env: this.env,
      trackExecution: this.trackExecution.bind(this),
      admitAtScope: this.admitAtScope.bind(this),
      acceptIngressAtScope: this.acceptIngressAtScope.bind(this),
      deliverAtScope: this.deliverAtScope.bind(this),
      wakeCaseWorkDrain: this.wakeCaseWorkDrain.bind(this),
    };
  }

  protected wakeCaseWorkDrain(): void {
    this.caseWorkDrain?.accept(null);
  }

  protected async runCaseWorkDrain(
    drain: ConnectorCaseWorkDrain,
    admitted: OrganisationExecutionScope | null,
  ): Promise<void> {
    try {
      await drain.run(admitted);
    } finally {
      if (this.caseWorkDrain === drain) {
        this.caseWorkDrain = null;
        this.activeCaseWorkDrain = null;
      }
    }
  }
}
