import {
  CODE_MODE_PILOT_BUDGET,
  CODE_MODE_PRICE_BOOK_REVISION_V2,
  WORKSPACE_EXECUTOR_ALLOCATION_PROFILE,
  type CodeModeCapabilityAbandonInput,
  type CodeModeCapabilityClaimInput,
  type CodeModeCapabilityCompleteInput,
  type CodeModeLeaseBinding,
  type CodeModeLeaseRebindInput,
  type CodeModeOrganisationCancelInput,
  type CodeModeOrganisationReconcileInput,
  type CodeModeOrganisationReserveInput,
  type CodeModeOrganisationSettleInput,
  type WorkspaceExecutorAllocationCancelInput,
  type WorkspaceExecutorAllocationParent,
  type WorkspaceExecutorAllocationReserveInput,
  type WorkspaceExecutorAllocationSettleInput,
} from "@kiji-kinetics/agent/actors/code-mode-budget";
import { releaseCodeModeReservation } from "@kiji-kinetics/agent/actors/code-mode-execution-release";
import type { CodeModePlatformAdmissionControlInput } from "@kiji-kinetics/agent/actors/code-mode-platform-governor";
import { parseRequestId } from "@kiji-kinetics/kernel/ids";
import type {
  SeededRandom,
  SimulatedActor,
} from "@kiji-kinetics/std/simulation";

import { HOUR, MINUTE } from "../support";
import {
  MALFORMED,
  ORGANISATION,
  PLATFORM,
  executionsIn,
  moneyLeft,
  type CodeModeRules,
} from "./code-mode";
import { change, hold, malformed, entryKey, rowsIn } from "./judge";
import { altered, broken, digest, send, untilRush } from "./requests";
import {
  required,
  type AgentSession,
  type Bakery,
  type BudgetsWorld,
  type Governor,
} from "./world";

const LEASE_GRACE_MS = 5_000;
const ENGINE_COST = 1_000;
const WORKSPACE_COST = 250;
const MOST_IN_A_MINUTE = PLATFORM.minuteCost;

type Inputs = Readonly<{
  reserve: CodeModeOrganisationReserveInput;
  settle: CodeModeOrganisationSettleInput;
  cancel: CodeModeOrganisationCancelInput;
  rebind: CodeModeLeaseRebindInput;
  reconcile: CodeModeOrganisationReconcileInput;
  reserveAllocation: WorkspaceExecutorAllocationReserveInput;
  settleAllocation: WorkspaceExecutorAllocationSettleInput;
  cancelAllocation: WorkspaceExecutorAllocationCancelInput;
  claim: CodeModeCapabilityClaimInput;
  complete: CodeModeCapabilityCompleteInput;
  abandon: CodeModeCapabilityAbandonInput;
}>;
type Answer = Readonly<
  | { ok: true; value: unknown }
  | { ok: false; error: Readonly<{ code: string }> }
>;
type Method = (input: never) => Promise<Answer>;

const PLATFORM_METHODS = {
  reserve: "reserve",
  settle: "settle",
  cancel: "cancel",
  rebind: "rebindLease",
  reconcile: "reconcile",
  reserveAllocation: "reserveWorkspaceAllocation",
  settleAllocation: "settleWorkspaceAllocation",
  cancelAllocation: "cancelWorkspaceAllocation",
} as const;
const BAKERY_METHODS = {
  reserve: "reserveCodeModeBudget",
  settle: "settleCodeModeBudget",
  cancel: "cancelCodeModeBudget",
  rebind: "rebindCodeModeLease",
  reconcile: "reconcileCodeModeBudget",
  reserveAllocation: "reserveWorkspaceExecutorAllocation",
  settleAllocation: "settleWorkspaceExecutorAllocation",
  cancelAllocation: "cancelWorkspaceExecutorAllocation",
  claim: "claimCodeModeCapability",
  complete: "completeCodeModeCapability",
  abandon: "abandonCodeModeCapabilityCalls",
} as const;
const FIXED_FIELDS: Readonly<Partial<Record<keyof Inputs, readonly string[]>>> =
  {
    reserve: ["customerDisposition"],
    reserveAllocation: ["priceBookRevision", "reservedCostMicros"],
    claim: ["callId"],
    abandon: ["now"],
  };

type PlatformKind = keyof typeof PLATFORM_METHODS;
type Kind = keyof typeof BAKERY_METHODS;
type Teller<Kinds extends Kind> = <Chosen extends Kinds>(
  kind: Chosen,
  input: Inputs[Chosen],
) => Promise<Answer | undefined>;
type Desk = Readonly<{
  random: SeededRandom;
  now: () => number;
  requestId: () => CodeModeOrganisationReserveInput["requestId"];
  platform: Teller<PlatformKind>;
  bakery: Teller<Kind>;
}>;

function openDesk(
  world: BudgetsWorld,
  bakery: Bakery,
  { name, random }: SimulatedActor,
): Desk {
  const { simulation, governor } = world;
  const ask = (
    ledger: Governor | Bakery,
    methods: Readonly<Partial<Record<Kind, string>>>,
    invoke: (instance: never, method: string, input: object) => Promise<Answer>,
  ): Teller<Kind> => {
    const deliver = (
      kind: Kind,
      input: object,
      changed = "",
      brokenField?: string,
    ) =>
      send(
        world,
        ledger as Governor,
        `${kind} of ${name}${changed}`,
        (rules, before) =>
          brokenField === undefined
            ? (
                rules[kind] as (
                  this: CodeModeRules,
                  ...args: unknown[]
                ) => ReturnType<CodeModeRules["reserve"]>
              ).call(rules, input, before)
            : rules.malformed(
                kind,
                input as { organisationId: string },
                brokenField,
                before,
              ),
        (instance) => invoke(instance as never, String(methods[kind]), input),
      );
    return async (kind, input) => {
      const isRepeated = random.chance(0.15);
      const [answer] = await Promise.all([
        deliver(kind, input),
        ...(isRepeated ? [deliver(kind, input)] : []),
      ]);
      if (answer?.ok === true && random.chance(0.2)) {
        const isBroken = random.chance(0.4);
        const probe = isBroken
          ? broken(random, input, ["organisationId"])
          : altered(random, input, FIXED_FIELDS[kind]);
        simulation.spawn(simulation.nextId(`${name}:probe`), async () => {
          await deliver(
            kind,
            probe.input,
            ` with ${isBroken ? "a wrong" : "another"} ${probe.field}`,
            isBroken ? probe.field : undefined,
          );
        });
      }
      return answer;
    };
  };
  return {
    random,
    now: simulation.nowMs,
    requestId: () =>
      required(parseRequestId(simulation.nextId("request").replace(":", "_"))),
    platform: ask(governor, PLATFORM_METHODS, (instance, method, input) =>
      (instance as Record<string, Method>)[method]!.call(
        instance,
        input as never,
      ),
    ),
    bakery: ask(bakery, BAKERY_METHODS, (instance, method, input) => {
      const { codeMode } = instance as { codeMode: Record<string, Method> };
      return codeMode[method]!.call(codeMode, input as never);
    }),
  };
}

const isOk = (answer: Answer | undefined) => answer?.ok === true;

export async function runCodeModeTurns(
  world: BudgetsWorld,
  session: AgentSession,
  actor: SimulatedActor,
): Promise<void> {
  const desk = openDesk(world, session.bakery, actor);
  for (let turn = 1; await untilRush(world, actor, 6 * HOUR); turn += 1) {
    const execution = new Execution(
      world,
      session.bakery,
      desk,
      session.sessionId,
      `turn_${turn}`,
    );
    await Promise.all([
      execution.run(
        actor.random.pick([ENGINE_COST, ENGINE_COST + WORKSPACE_COST]),
      ),
      ...(actor.random.chance(0.5) ? [execution.prepareAttachment()] : []),
    ]);
  }
}

export async function spendMoney(
  world: BudgetsWorld,
  bakery: Bakery,
  actor: SimulatedActor,
): Promise<void> {
  const { simulation, governor } = world;
  const { random } = actor;
  const desk = openDesk(world, bakery, actor);
  const sessionId =
    bakery.organisationId as unknown as AgentSession["sessionId"];
  for (let spend = 1; await untilRush(world, actor, 5 * HOUR); spend += 1) {
    const now = simulation.nowMs();
    const left = Math.min(
      ...Object.values(moneyLeft(ORGANISATION, bakery.judge.entries, now)),
      ...Object.values(moneyLeft(PLATFORM, governor.judge.entries, now)),
    );
    const cost = Math.max(
      1,
      random.pick([left, left, left + 1, Math.floor(left / 2)]),
    );
    const execution = new Execution(
      world,
      bakery,
      desk,
      sessionId,
      `spend_${spend}`,
    );
    await execution.spend(Math.min(cost, MOST_IN_A_MINUTE + 1));
    if (random.chance(0.2)) await execution.prepareAttachment();
  }
}

class Execution {
  readonly #world: BudgetsWorld;
  readonly #bakery: Bakery;
  readonly #desk: Desk;
  readonly #sessionId: AgentSession["sessionId"];
  readonly #turnId: string;
  readonly #id: string;
  readonly #name: string;
  #binding: CodeModeLeaseBinding;
  #intended: CodeModeLeaseBinding | undefined;
  #deadlineAt = 0;

  constructor(
    world: BudgetsWorld,
    bakery: Bakery,
    desk: Desk,
    sessionId: AgentSession["sessionId"],
    turnId: string,
  ) {
    this.#world = world;
    this.#bakery = bakery;
    this.#desk = desk;
    this.#sessionId = sessionId;
    this.#turnId = turnId;
    this.#name = `${bakery.name}/${sessionId}/${turnId}`;
    this.#id = `cmx-${digest(this.#name).slice(0, 32)}`;
    this.#binding = { leaseId: `lease_${turnId}_1`, runtimeGeneration: 1 };
  }

  async spend(cost: number): Promise<void> {
    if (!(await this.#admit(cost))) return;
    const { random } = this.#desk;
    await this.#settle(
      random.pick([cost, cost, cost, cost + 1, Math.floor(cost / 2)]),
    );
  }

  async run(cost: number): Promise<void> {
    const { random } = this.#desk;
    if (!(await this.#admit(cost))) return;
    const calls = random.pick([0, 1, 2, 4, 10]);
    const workers = random.pick([1, 2, 3]);
    await Promise.all([
      ...Array.from({ length: workers }, (_, worker) =>
        this.#call(worker, Math.ceil(calls / workers)),
      ),
      ...(random.chance(0.5)
        ? [
            this.#allocate({
              kind: "code_mode_execution",
              executionId: this.#id,
              leaseId: this.#binding.leaseId,
            }),
          ]
        : []),
    ]);
    if (random.chance(0.2)) await this.#rebind();
    if (random.chance(0.15)) return;
    if (random.chance(0.1))
      await this.#sleepUntil(this.#deadlineAt + LEASE_GRACE_MS);
    if (random.chance(0.2)) await this.#release();
    else await this.#settle(random.pick([ENGINE_COST, cost, cost + 1, 0]));
  }

  async prepareAttachment(): Promise<void> {
    await this.#allocate({
      kind: "attachment_preparation",
      preparationId: `prep-${digest(this.#name)}`,
      leaseId: this.#binding.leaseId,
      sessionId: this.#sessionId,
      turnId: this.#turnId,
      runtimeGeneration: this.#binding.runtimeGeneration,
    });
  }

  async #sleepUntil(atMs: number): Promise<void> {
    const { simulation } = this.#world;
    if (atMs > simulation.nowMs())
      await simulation.sleep(atMs - simulation.nowMs(), this.#name);
  }

  #request() {
    return {
      requestId: this.#desk.requestId(),
      organisationId: this.#bakery.organisationId,
      now: this.#desk.now(),
    };
  }

  #held() {
    return {
      ...this.#request(),
      executionId: this.#id,
      leaseId: this.#binding.leaseId,
    };
  }

  async #admit(cost: number): Promise<boolean> {
    const { random, platform, bakery } = this.#desk;
    const request = this.#request();
    const pinned = (what: string) => digest(`${this.#name}/${what}`);
    this.#deadlineAt = request.now + random.pick([3_000, 15_000, 30_000]);
    const input: CodeModeOrganisationReserveInput = {
      ...request,
      sessionId: this.#sessionId,
      turnId: this.#turnId,
      executionId: this.#id,
      ...this.#binding,
      idempotencyKey: `code-${this.#id}`,
      executionDeadlineAt: this.#deadlineAt,
      leaseExpiresAt: this.#deadlineAt + LEASE_GRACE_MS,
      admissionDigest: pinned("admission"),
      programDigest: pinned("program"),
      requirementsDigest: pinned("requirements"),
      policyDigest: pinned("policy"),
      catalogDigest: pinned("catalog"),
      routerRevision: "router-1",
      runtimeRevision: "runtime-1",
      priceBookRevision: CODE_MODE_PRICE_BOOK_REVISION_V2,
      placement: {
        kind: "cloudflare_sandbox_worker",
        adapterRevision: "adapter-1",
        packageVersion: "1.0.0",
        reason: "generated_javascript_remote_execution",
        evidenceDigest: pinned("evidence"),
      },
      budget: CODE_MODE_PILOT_BUDGET,
      reservedCostMicros: cost,
      customerDisposition: "included_interactive",
    };
    const admitted = await platform("reserve", input);
    if (!isOk(admitted)) return false;
    const reserved = await bakery("reserve", input);
    if (reserved === undefined) return false;
    const compensate = (at: Teller<PlatformKind>) =>
      at("cancel", { ...this.#held(), reason: "admission_compensated" });
    if (reserved.ok && random.chance(0.9)) return true;
    if (reserved.ok) await compensate(bakery);
    await compensate(platform);
    return false;
  }

  async #call(worker: number, calls: number): Promise<void> {
    const { random, bakery } = this.#desk;
    for (let call = 1; call <= calls; call += 1) {
      if (!(await this.#isAdmissionOpen())) return;
      const callId = `call_${worker}_${call}`;
      const claimed = await bakery("claim", {
        ...this.#held(),
        callId,
        inputBytes: random.pick([0, 100, 8_192, 32_768, 65_536]),
      });
      if (!isOk(claimed) || random.chance(0.05)) return;
      await bakery("complete", {
        ...this.#held(),
        callId,
        outputBytes: random.pick([0, 100, 4_096, 12_288, 24_576]),
      });
    }
  }

  async #isAdmissionOpen(): Promise<boolean> {
    const answer = await send(
      this.#world,
      this.#world.governor,
      "a question if the admission is open",
      (rules, before) => rules.admission(before),
      async (governor) => ({
        ok: true as const,
        value: await governor.isAdmissionOpen(),
      }),
    );
    return answer?.value === true;
  }

  async #allocate(parent: WorkspaceExecutorAllocationParent): Promise<void> {
    const { random, platform, bakery } = this.#desk;
    const preparationId =
      parent.preparationId ?? `prep-${digest(`${this.#name}/workspace`)}`;
    const request = this.#request();
    const deadlineAt =
      parent.kind === "code_mode_execution"
        ? this.#deadlineAt + random.pick([0, 0, 0, 0, 1])
        : request.now + 30_000;
    if (deadlineAt <= request.now || deadlineAt > request.now + 30_000) return;
    const identity = {
      organisationId: this.#bakery.organisationId,
      parent,
      allocationId: `wxa-${preparationId}`,
    };
    const input: WorkspaceExecutorAllocationReserveInput = {
      ...request,
      ...identity,
      idempotencyKey: `workspace-allocation-${preparationId}`,
      allocationDigest: digest(preparationId),
      priceBookRevision: CODE_MODE_PRICE_BOOK_REVISION_V2,
      profile: WORKSPACE_EXECUTOR_ALLOCATION_PROFILE,
      reservedCostMicros: WORKSPACE_COST,
      executionDeadlineAt: deadlineAt,
      leaseExpiresAt: deadlineAt + LEASE_GRACE_MS,
    };
    if (!isOk(await platform("reserveAllocation", input))) return;
    const reserved = await bakery("reserveAllocation", input);
    if (reserved === undefined || random.chance(0.05)) return;
    const end = async (
      reason: CodeModeOrganisationCancelInput["reason"],
      tellers: readonly Teller<PlatformKind>[],
    ) => {
      for (const teller of tellers)
        await teller("cancelAllocation", {
          ...this.#request(),
          ...identity,
          reason,
        });
    };
    if (!reserved.ok) {
      await end("admission_compensated", [platform]);
      return;
    }
    await this.#sleepUntil(
      random.chance(0.1)
        ? input.leaseExpiresAt
        : this.#desk.now() + random.between(1, 5_000),
    );
    if (random.chance(0.3)) {
      await end("turn_cancelled", [bakery, platform]);
      return;
    }
    const receipt = {
      ...identity,
      receiptId: `receipt_${preparationId}`,
      receiptDigest: digest(`${preparationId}/receipt`),
      actualCostMicros: random.pick([WORKSPACE_COST, 0, WORKSPACE_COST + 1]),
      inputBytes: random.pick([0, 33_554_432, 33_554_433]),
      outputBytes: random.pick([0, 1_048_576, 1_048_577]),
      durationMs: random.pick([10, 30_000, 30_001]),
      outcome: random.pick(["succeeded", "organisation_failed"] as const),
    };
    await this.#twoReceipts((teller) =>
      teller("settleAllocation", { ...this.#request(), ...receipt }),
    );
    if (random.chance(0.3))
      await this.#twoReceipts((teller) => teller("reserveAllocation", input));
  }

  async #rebind(): Promise<void> {
    const { random, platform, bakery } = this.#desk;
    const next: CodeModeLeaseBinding = {
      leaseId: `lease_${this.#turnId}_2`,
      runtimeGeneration: 2,
    };
    this.#intended = next;
    const input = () => ({
      ...this.#request(),
      executionId: this.#id,
      admissionDigest: digest(`${this.#name}/admission`),
      previous: this.#binding,
      next,
    });
    if (!isOk(await platform("rebind", input()))) return;
    if (random.chance(0.1)) return;
    if (!isOk(await bakery("rebind", input()))) return;
    if (random.chance(0.3))
      await bakery("cancel", { ...this.#held(), reason: "turn_cancelled" });
    this.#binding = next;
    this.#intended = undefined;
  }

  async #release(): Promise<void> {
    const { random, platform, bakery } = this.#desk;
    const cancelAt =
      (teller: Teller<PlatformKind>) =>
      async (input: CodeModeOrganisationCancelInput) => {
        const answer = await teller("cancel", {
          ...input,
          requestId: this.#desk.requestId(),
        });
        if (answer === undefined) throw new Error("No answer came");
        return answer;
      };
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const released = await releaseCodeModeReservation({
        record: {
          executionId: this.#id,
          organisationId: this.#bakery.organisationId,
          admissionDigest: digest(`${this.#name}/admission`),
          priceBookRevision: CODE_MODE_PRICE_BOOK_REVISION_V2,
          reservedCostMicros: ENGINE_COST,
          authority: this.#authority(random),
        },
        organisation: cancelAt(bakery),
        platform: cancelAt(platform),
        now: this.#desk.now(),
      });
      if (released.kind === "deferred") continue;
      const open = [
        ...executionsIn(PLATFORM, this.#world.governor.judge.entries),
        ...executionsIn(ORGANISATION, this.#bakery.judge.entries),
      ].filter(
        ({ execution_id, state }) =>
          execution_id === this.#id && state === "reserved",
      );
      hold(open.length === 0, "released", () => ({ released, open }));
      return;
    }
  }

  #authority(random: SeededRandom) {
    const executionDeadlineAt = this.#deadlineAt;
    if (this.#intended !== undefined)
      return {
        kind: "rebinding",
        binding: this.#binding,
        intended: this.#intended,
        executionDeadlineAt,
      } as const;
    return random.chance(0.5)
      ? ({
          kind: "bound",
          binding: this.#binding,
          executionDeadlineAt,
        } as const)
      : ({
          kind: "generation_unrecorded",
          leaseId: this.#binding.leaseId,
        } as const);
  }

  async #settle(actualCostMicros: number): Promise<void> {
    const { random, bakery } = this.#desk;
    if (random.chance(0.9) && this.#callsInFlight() > 0)
      await bakery("abandon", this.#held());
    const counter = this.#counter();
    const receipt = {
      executionId: this.#id,
      leaseId: this.#binding.leaseId,
      receiptId: `receipt_${this.#id}`,
      receiptDigest: digest(`${this.#id}/receipt`),
      actualCostMicros,
      capabilityCalls: Number(counter?.capability_calls),
      inputBytes: Number(counter?.input_bytes),
      outputBytes: Number(counter?.output_bytes),
      outcome: random.pick(["succeeded", "organisation_failed"] as const),
    };
    const isSettled = await this.#twoReceipts((teller) =>
      teller("settle", { ...this.#request(), ...receipt }),
    );
    if (isSettled && random.chance(0.3))
      await this.#twoReceipts((teller) =>
        teller("reconcile", {
          ...this.#request(),
          executionId: this.#id,
          receiptId: receipt.receiptId,
          providerCostMicros: 900,
        }),
      );
  }

  async #twoReceipts(
    tell: (teller: Teller<PlatformKind>) => Promise<Answer | undefined>,
  ): Promise<boolean> {
    for (const teller of [this.#desk.bakery, this.#desk.platform]) {
      let answer = await tell(teller);
      for (let attempt = 1; answer === undefined && attempt <= 3; attempt += 1)
        answer = await tell(teller);
      if (!isOk(answer)) return false;
    }
    return true;
  }

  #counter() {
    return rowsIn(
      this.#bakery.judge.entries,
      "code_execution_call_counter",
    ).find(({ execution_id }) => execution_id === this.#id);
  }

  #callsInFlight(): number {
    return Number(this.#counter()?.in_flight_calls ?? 0);
  }
}

export async function operatePlatform(
  world: BudgetsWorld,
  actor: SimulatedActor,
): Promise<void> {
  const { name, random } = actor;
  const { simulation, governor } = world;
  const control = (
    input: CodeModePlatformAdmissionControlInput,
    brokenField?: string,
  ) =>
    send(
      world,
      governor,
      input.command,
      (rules, before) =>
        brokenField === undefined
          ? rules.control(input, before)
          : malformed(MALFORMED, brokenField),
      (instance) => instance.controlAdmission(input),
    );
  const inspect = () =>
    send(
      world,
      governor,
      "an inspection of the cutover",
      (rules, before) =>
        rules.inspect(governor.object.memory().alarmAtMs, before),
      (instance) =>
        instance.inspectCutoverQuiescence({ now: simulation.nowMs() }),
    );
  const order = async (
    command: CodeModePlatformAdmissionControlInput["command"],
  ) => {
    const id = simulation.nextId("order").replace(":", "_");
    const input: CodeModePlatformAdmissionControlInput = {
      command,
      requestId: required(parseRequestId(id)),
      idempotencyKey: id,
      requestedBy: name,
      reason: "A new version comes",
      now: simulation.nowMs(),
    };
    await Promise.all([
      control(input),
      ...(random.chance(0.3) ? [control(input)] : []),
    ]);
    if (random.chance(0.3)) await control(altered(random, input).input);
    if (random.chance(0.3)) {
      const wrong = broken(random, input, ["command"]);
      await control(wrong.input, wrong.field);
    }
    await inspect();
  };
  while (await untilRush(world, actor, 12 * HOUR)) {
    await order("freeze_admission");
    await simulation.sleep(random.between(1, 2 * MINUTE), name);
    await inspect();
    await order("open_admission");
  }
}

export async function suspendBakery(
  world: BudgetsWorld,
  bakery: Bakery,
  actor: SimulatedActor,
): Promise<void> {
  const key = entryKey("organisation_meta", bakery.organisationId);
  for (const status of ["suspended", "active", "suspended", "active"]) {
    await untilRush(world, actor, 6 * HOUR);
    for (let attempt = 1; attempt <= 3; attempt += 1)
      await send(
        world,
        bakery,
        `a change of the state to ${status}`,
        () => ({ refusals: {}, changes: change([key, { status }]) }),
        async ({ storage }) => {
          storage.sql.exec("UPDATE organisation_meta SET status = ?", status);
          return { ok: true as const, value: null };
        },
      );
  }
}
