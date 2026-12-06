import type { StrictUnion } from "@kiji-kinetics/type-utils";
import { assertNever, canonicalJson, sha256Hex } from "@kiji-kinetics/std";
import type {
  HostIdentity,
  HostView,
} from "@kiji-kinetics/production-simulation";
import {
  createBakerySurfaceAttachment,
  type BakeryPersistentSurface,
  type BakeryProductionSnapshotSurface,
  type BakerySurfaceContextV1,
  type BakeryControlRefusal,
  type BakeryProductionControl,
  type BakeryProductionReview,
  type BakeryProductionTarget,
  type BakerySurfaceCommandResultV1,
  type BakerySurfaceEffectV1,
  type ExecutableBakerySurfaceEffectV1,
} from "@kiji-kinetics/bakery-model/bakery-surface";
import {
  bakerySurfaceEffectIsPending,
  bakerySurfaceConversationId,
  bakerySurfaceConversationIsCurrent,
} from "../bakery-surface-effect-bridge";
import {
  registerBakerySurface,
  notifySurfaceListeners,
  type MountedBakerySurface,
} from "@kiji-kinetics/area-kitchen-contract/ui/features/bakery-surface-registry";
import {
  APPLIANCE_FOOTPRINTS,
  isApplianceId,
} from "@kiji-kinetics/production-simulation/floor/appliance-catalogue";

type ExecutionOwner = Readonly<{
  kind: "execution";
  identity: HostIdentity;
  bundleId: string;
  observe(): HostView | null;
  live(): boolean;
  faultedAppliances?(): Readonly<
    Record<
      string,
      Readonly<{
        code: string;
        checkpointDigest: string;
        restored: boolean;
      }>
    >
  >;
  /** The page refuses the control at once, or it starts the control. */
  apply(control: BakeryProductionControl): ControlStart;
}>;
type Owner = Readonly<{ organisationId: string; changed(): void }> &
  StrictUnion<
    | ExecutionOwner
    | Readonly<{ kind: "snapshot"; snapshot: BakeryProductionSnapshotSurface }>
  >;

/**
 * A control that the page or the engine refused. `message` is for the agent;
 * `notice` is the same refusal in the language of the person.
 */
export type ControlRefused = Readonly<{
  kind: "refused";
  message: string;
  notice: string;
}>;
/** The result of a control after the engine answers. */
export type ControlOutcome = StrictUnion<
  Readonly<{ kind: "applied" }> | ControlRefused
>;
/** The page refuses a control at once, or it starts the control. */
export type ControlStart = StrictUnion<
  ControlRefused | Readonly<{ kind: "started"; done: Promise<ControlOutcome> }>
>;

type Pending = Readonly<{
  review: BakeryProductionReview;
  conversationId: string;
  source: "effect" | "local";
}>;
/** A control that the chat or the page proposes, before a person confirms it. */
type Proposal = StrictUnion<
  | Readonly<{ kind: "none" | "closed" }>
  | Readonly<{ kind: "preparing"; effectId: string }>
  | (Readonly<{ kind: "pending" }> & Pending)
>;
type ProposalEvent = StrictUnion<
  | Readonly<{ kind: "prepare" | "cancel"; effectId: string }>
  /** `effectId` is the effect that prepared it; a local proposal has none. */
  | Readonly<{ kind: "propose"; effectId: string | null; pending: Pending }>
  /** A person discards it, or the page applies it. */
  | Readonly<{ kind: "discard" | "applied" | "close" }>
  /** It expired, or the run changed so that it can never apply. */
  | Readonly<{ kind: "expire" | "outdated"; digest: string }>
>;
const NO_PROPOSAL: Proposal = { kind: "none" };

function nextProposal(proposal: Proposal, event: ProposalEvent): Proposal {
  if (proposal.kind === "closed") return proposal;
  switch (event.kind) {
    case "close":
      return { kind: "closed" };
    case "prepare":
      return proposal.kind === "none"
        ? { kind: "preparing", effectId: event.effectId }
        : proposal;
    case "cancel":
      return proposal.kind === "preparing" &&
        proposal.effectId === event.effectId
        ? NO_PROPOSAL
        : proposal;
    case "propose":
      return (event.effectId === null && proposal.kind === "none") ||
        (proposal.kind === "preparing" && proposal.effectId === event.effectId)
        ? { kind: "pending", ...event.pending }
        : proposal;
    case "discard":
    case "applied":
      return proposal.kind === "pending" ? NO_PROPOSAL : proposal;
    case "expire":
    case "outdated":
      return proposal.kind === "pending" &&
        proposal.review.digest === event.digest
        ? NO_PROPOSAL
        : proposal;
    default:
      return assertNever(event);
  }
}

const EXPIRED = "The proposal expired before a person confirmed it.";
/** The longest delay of `setTimeout`; a proposal expires in minutes. */
const MAX_TIMER_MS = 2_147_483_647;
const OUTDATED =
  "The execution changed after the proposal. Prepare a new proposal.";

/** This registration lives exactly as long as its owning execution worker. */
export class PersistentProductionSurface implements MountedBakerySurface {
  readonly organisationId: string;
  readonly owner: Owner;
  private readonly sessionId = crypto.randomUUID();
  private readonly unregister: () => void;
  private proposal: Proposal = NO_PROPOSAL;
  private expiry: ReturnType<typeof setTimeout> | null = null;
  /** The last refusal of a confirmed control, or of an expired proposal. */
  private refusal: BakeryControlRefusal | null = null;

  constructor(owner: Owner) {
    this.owner = owner;
    this.organisationId = owner.organisationId;
    this.unregister = registerBakerySurface(this);
  }
  surfaceSessionId(): string {
    return this.sessionId;
  }
  surfaceEpoch(): number {
    return 0;
  }
  get review(): BakeryProductionReview | null {
    return this.proposal.review ?? null;
  }
  private get closed(): boolean {
    return this.proposal.kind === "closed";
  }
  /** A read after an await: the proposal may have changed. */
  private proposalKind(): Proposal["kind"] {
    return this.proposal.kind;
  }
  /** Each change of the proposal goes through `nextProposal`. */
  private move(event: ProposalEvent): boolean {
    const next = nextProposal(this.proposal, event);
    if (next === this.proposal) return false;
    if (this.expiry !== null) clearTimeout(this.expiry);
    this.expiry = null;
    this.proposal = next;
    if (next.kind === "pending") this.arm(next.review);
    return true;
  }
  private arm(review: BakeryProductionReview): void {
    this.expiry = setTimeout(
      this.expire.bind(this, review),
      Math.min(Math.max(0, review.expiresAt - Date.now()), MAX_TIMER_MS),
    );
  }
  private expire(review: BakeryProductionReview): void {
    if (this.proposal.review !== review) return;
    if (review.expiresAt > Date.now()) {
      this.arm(review);
      return;
    }
    const digest = review.digest;
    if (this.move({ kind: "expire", digest }))
      this.publish({ digest, message: EXPIRED });
  }
  /** The person and the agent see the change of the proposal. */
  private publish(refusal: BakeryControlRefusal | null): void {
    this.refusal = refusal;
    this.owner.changed();
    notifySurfaceListeners();
  }
  close(): void {
    this.move({ kind: "close" });
    this.unregister();
  }
  async capture() {
    if (this.closed)
      throw new Error("The production surface is no longer available.");
    const active =
      this.owner.kind === "snapshot"
        ? this.owner.snapshot
        : executionContext(this.owner, this.review, this.refusal);
    return createBakerySurfaceAttachment({
      schemaVersion: 1,
      kind: "bakery-workspace",
      surfaceSessionId: this.sessionId,
      surfaceEpoch: 0,
      capturedAt: Date.now(),
      comparison: null,
      simulation: null,
      runOpenReview: null,
      supportedCommands:
        this.owner.kind === "snapshot"
          ? ["inspect_surface"]
          : ["inspect_surface", "prepare_production_control"],
      active,
    });
  }
  attachFile(): Promise<never> {
    return Promise.reject(new Error("Open production files through Recipes."));
  }
  cancel(effect: BakerySurfaceEffectV1): void {
    this.move({ kind: "cancel", effectId: effect.effectId });
  }
  private current(effect: ExecutableBakerySurfaceEffectV1): boolean {
    return (
      !this.closed &&
      (this.owner.kind === "snapshot" || this.owner.observe() !== null) &&
      effect.deadlineAt > Date.now() &&
      effect.command.target.surfaceSessionId === this.sessionId &&
      effect.command.target.surfaceEpoch === 0
    );
  }
  async execute(
    effect: ExecutableBakerySurfaceEffectV1,
  ): Promise<BakerySurfaceCommandResultV1> {
    const command = effect.command;
    const conversationId = bakerySurfaceConversationId();
    if (conversationId === null)
      return reject(
        command.kind,
        "Select the current chat before proposing a control.",
      );
    if (
      !this.current(effect) ||
      !(await bakerySurfaceEffectIsPending(this.organisationId, effect)) ||
      !this.current(effect)
    )
      return reject(
        command.kind,
        "The execution target or current workspace authority is stale.",
      );
    if (command.kind === "inspect_surface")
      return {
        kind: "succeeded",
        command: command.kind,
        surface: await this.capture(),
        output: { kind: "surface" },
      };
    if (
      command.kind !== "prepare_production_control" ||
      this.owner.kind === "snapshot"
    )
      return {
        kind: "rejected",
        command: command.kind,
        code: "unsupported_command",
        message: "Use persistent production controls for this execution.",
      };
    const view = this.owner.observe();
    if (
      view === null ||
      !this.owner.live() ||
      canonicalJson(productionTarget(this.owner, view)) !==
        canonicalJson(command.production)
    )
      return reject(
        command.kind,
        "Return to the live execution and capture its current control revision.",
      );
    const problem = controlProblem(command.control, view, this.owner);
    if (problem !== null)
      return {
        kind: "rejected",
        command: command.kind,
        code: "invalid_edit",
        message: problem,
      };
    if (!this.move({ kind: "prepare", effectId: effect.effectId }))
      return reject(
        command.kind,
        "Confirm or discard the current proposal before preparing another control.",
      );
    const digest = await sha256Hex(
      canonicalJson({
        target: command.production,
        control: command.control,
        expiresAt: effect.deadlineAt,
      }),
    );
    if (!this.current(effect) || this.proposal.effectId !== effect.effectId) {
      this.move({ kind: "cancel", effectId: effect.effectId });
      return reject(
        command.kind,
        "The proposal expired or was cancelled during preparation.",
      );
    }
    const updated = this.owner.observe();
    if (
      updated === null ||
      canonicalJson(productionTarget(this.owner, updated)) !==
        canonicalJson(command.production)
    ) {
      this.move({ kind: "cancel", effectId: effect.effectId });
      return reject(
        command.kind,
        "The control revision changed during preparation.",
      );
    }
    this.move({
      kind: "propose",
      effectId: effect.effectId,
      pending: {
        conversationId,
        source: "effect",
        review: {
          digest,
          target: command.production,
          control: command.control,
          expiresAt: effect.deadlineAt,
        },
      },
    });
    this.publish(null);
    return {
      kind: "succeeded",
      command: command.kind,
      surface: await this.capture(),
      output: { kind: "surface" },
    };
  }
  async proposeLocalControl(
    control: BakeryProductionControl,
  ): Promise<BakeryProductionReview> {
    if (this.closed || this.owner.kind === "snapshot")
      throw new Error("Use persistent production controls for this execution.");
    const view = this.owner.observe();
    if (view === null || !this.owner.live())
      throw new Error(
        "Return to the live execution and capture its current control revision.",
      );
    const problem = controlProblem(control, view, this.owner);
    if (problem !== null) throw new Error(problem);
    if (this.proposal.kind !== "none")
      throw new Error(
        "Confirm or discard the current proposal before preparing another control.",
      );
    const target = productionTarget(this.owner, view);
    const expiresAt = Date.now() + 300_000;
    const digest = await sha256Hex(
      canonicalJson({
        target,
        control,
        expiresAt,
      }),
    );
    const review: BakeryProductionReview = {
      digest,
      target,
      control,
      expiresAt,
    };
    if (this.proposal.kind !== "none")
      throw new Error(
        "Confirm or discard the current proposal before preparing another control.",
      );
    this.move({
      kind: "propose",
      effectId: null,
      pending: {
        conversationId: bakerySurfaceConversationId() ?? "morning-shift-chat",
        source: "local",
        review,
      },
    });
    this.publish(null);
    return review;
  }
  discard(): void {
    if (this.move({ kind: "discard" })) this.publish(null);
  }
  /**
   * A person confirms the proposal. The proposal goes away only when the
   * page starts the control, or when it expired or can never apply. Each
   * refusal is a message for the person and for the agent.
   */
  async confirm(): Promise<ControlOutcome> {
    const pending = this.proposal;
    if (this.owner.kind !== "execution" || pending.kind !== "pending")
      return refusedControl("The production proposal is no longer available.");
    const owner = this.owner;
    const digest = pending.review.digest;
    const refuse = (
      message: string,
      notice: string = message,
    ): ControlRefused => {
      if (this.proposal === pending || this.proposal.kind === "none")
        this.publish({ digest, message });
      return { kind: "refused", message, notice };
    };
    if (
      pending.source === "effect" &&
      !(await bakerySurfaceConversationIsCurrent(
        this.organisationId,
        pending.conversationId,
      ))
    )
      return refuse(
        "Current workspace and chat authority could not be verified.",
      );
    if (this.proposal !== pending)
      return refuse("The proposal changed during confirmation.");
    const review = pending.review;
    if (review.expiresAt <= Date.now()) {
      this.move({ kind: "expire", digest });
      return refuse(EXPIRED);
    }
    const view = owner.observe();
    if (view === null)
      return refuse("The production proposal is no longer available.");
    if (
      canonicalJson(review.target) !==
      canonicalJson(productionTarget(owner, view))
    ) {
      this.move({ kind: "outdated", digest });
      return refuse(OUTDATED);
    }
    const problem = controlProblem(review.control, view, owner);
    if (problem !== null) return refuse(problem);
    const start = owner.apply(review.control);
    if (start.kind === "refused") return refuse(start.message, start.notice);
    this.move({ kind: "applied" });
    this.publish(null);
    const outcome = await start.done;
    // Another proposal may be pending now; its own refusal stays empty.
    if (outcome.kind === "refused" && this.proposalKind() === "none")
      this.publish({ digest, message: outcome.message });
    return outcome;
  }
}
export function refusedControl(
  message: string,
  notice: string = message,
): ControlRefused {
  return { kind: "refused", message, notice };
}
function reject(
  command: BakerySurfaceCommandResultV1["command"],
  message: string,
): BakerySurfaceCommandResultV1 {
  return { kind: "rejected", command, code: "stale_surface", message };
}
function surfaceStatus(view: HostView): BakeryPersistentSurface["status"] {
  switch (view.status.kind) {
    case "ready":
    case "advancing":
    case "awaiting-execution":
      return "running";
    default:
      return view.status.kind;
  }
}
function controlProblem(
  control: BakeryProductionControl,
  view: HostView,
  owner?: ExecutionOwner,
): string | null {
  if (control.kind === "pause")
    return surfaceStatus(view) === "running"
      ? null
      : "Only a running execution can pause.";
  const settledForLayout =
    (control.kind === "move-equipment" ||
      control.kind === "rotate-equipment") &&
    (view.status.kind === "paused" ||
      view.status.kind === "awaiting-inspection");
  if (!settledForLayout && view.status.kind !== "paused")
    return "Pause the execution before preparing this control.";
  switch (control.kind) {
    case "resume":
      return null;
    case "extend-horizon":
      return control.horizon > view.horizon
        ? null
        : "The new horizon must follow the current horizon.";
    case "close-arrivals":
      if (view.production.kind === "available")
        for (const source of view.production.arrivals)
          if (source.id === control.source && source.kind === "open")
            return null;
      return "The named arrival source is not open.";
    case "withhold-resource":
      if (control.interval.start <= view.time)
        return "The unavailability interval must start in the future.";
      if (view.logistics.kind === "available")
        for (const resource of view.logistics.resources)
          if (resource.id === control.resource) return null;
      return "The named resource does not belong to this execution.";
    case "recover-appliance-fault": {
      const fault = owner?.faultedAppliances?.()[control.appliance];
      if (fault !== undefined) {
        if (fault.restored)
          return `Appliance ${control.appliance} has already been restored from its checkpoint.`;
        if (fault.checkpointDigest !== control.checkpointDigest)
          return `Checkpoint digest mismatch for ${control.appliance}.`;
        return null;
      }
      return control.appliance.length > 0 &&
        /^[0-9a-f]{8,64}$/i.test(control.checkpointDigest)
        ? null
        : "Specify a faulted appliance and its checkpoint digest.";
    }
    case "move-equipment":
      if (!isApplianceId(control.applianceId))
        return "The named equipment is not on this floor plan.";
      if (
        !Number.isSafeInteger(control.xMm) ||
        control.xMm < -20_000 ||
        control.xMm > 20_000 ||
        !Number.isSafeInteger(control.zMm) ||
        control.zMm < -20_000 ||
        control.zMm > 20_000
      )
        return "Equipment coordinates must be integer millimetres within the shop bounds.";
      return null;
    case "rotate-equipment":
      return isApplianceId(control.applianceId)
        ? null
        : "The named equipment is not on this floor plan.";
  }
}
export function productionControlDescription(
  control: BakeryProductionControl,
): string {
  switch (control.kind) {
    case "pause":
      return "Pause production at a committed physics boundary.";
    case "resume":
      return "Resume this paused production execution.";
    case "close-arrivals":
      return `Close arrivals from ${control.source}. Admitted work continues.`;
    case "extend-horizon":
      return `Extend the horizon to ${control.horizon / 1e6} seconds.`;
    case "withhold-resource":
      return `Make ${control.resource} unavailable for new work from ${control.interval.start / 1e6} to ${control.interval.end / 1e6} seconds.`;
    case "recover-appliance-fault":
      return `Restore faulted appliance ${control.appliance} from checkpoint ${control.checkpointDigest.slice(0, 8)} and release held linked cobot cells.`;
    case "move-equipment": {
      const label = isApplianceId(control.applianceId)
        ? APPLIANCE_FOOTPRINTS[control.applianceId].label
        : control.applianceId;
      return `Move ${label} to (${(control.xMm / 1000).toFixed(2)} m, ${(control.zMm / 1000).toFixed(2)} m) on the floor plan and update future worker walk routes.`;
    }
    case "rotate-equipment": {
      const label = isApplianceId(control.applianceId)
        ? APPLIANCE_FOOTPRINTS[control.applianceId].label
        : control.applianceId;
      return `Rotate ${label} by 90° on the floor plan and update future worker walk routes.`;
    }
  }
}

function productionTarget(
  owner: ExecutionOwner,
  view: HostView,
): BakeryProductionTarget {
  return {
    runId: owner.identity.runId,
    executionId: owner.identity.executionId,
    hostSession: owner.identity.hostSession,
    bundleId: owner.bundleId,
    controlRevision: view.controlRevision,
  };
}
function executionContext(
  owner: ExecutionOwner,
  review: BakeryProductionReview | null,
  refusal: BakeryControlRefusal | null,
): BakerySurfaceContextV1["active"] {
  const view = owner.observe();
  if (view === null)
    throw new Error("The production execution is no longer available.");
  const resources: string[] = [];
  const arrivals: string[] = [];
  if (view.logistics.kind === "available")
    for (const resource of view.logistics.resources)
      resources.push(resource.id);
  if (view.production.kind === "available")
    for (const source of view.production.arrivals)
      if (source.kind === "open") arrivals.push(source.id);
  return {
    kind: "persistent",
    target: productionTarget(owner, view),
    status: surfaceStatus(view),
    time: view.time,
    horizon: view.horizon,
    events: view.events,
    resources,
    arrivals,
    pendingControl: review,
    controlRefusal: refusal,
  };
}
