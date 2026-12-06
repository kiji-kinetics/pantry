import type {
  BakeryWorkflowDocument,
  StepBody,
} from "@kiji-kinetics/bakery-workflow";
import {
  outputCeiling,
  type TickDuration,
} from "@kiji-kinetics/production-simulation";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import {
  readAppliedWorkflowHead,
  readWorkflowDocument,
} from "../bakery/workflow-revisions";
import { listKitchenProductWorkflows } from "../scenarios/product-workflows";
import { bakeParts } from "./parts";
import { BAKE_CAPABILITY } from "./run-start";

/**
 * The oven check of the bake plan (Plan 106 D10, phase 3): do the counter
 * stock levels of a day fit the oven? A product with a workflow binding
 * (`kitchen_product_workflow`, Plan 107) bakes by the applied revision of its
 * recipe workflow (Plan 84). The `bake` step of that revision gives the bake
 * time of one batch and the pieces that it makes, and the resource that the
 * step holds is the oven: its capacity, and the units that one batch takes.
 * The enrolled oven of the location (Plan 85) names it, as on a bake
 * proposal. A product whose revision lacks one of these values stays out of
 * the check with its reason: Pantry does not guess. A hand bake has no
 * binding, so it has no oven time. The read writes nothing, and the two
 * checks are pure.
 */

type RecipeOven = Readonly<{
  /** The capacity of the resource that the `bake` step holds. */
  ovenTrays: number;
  /** The units of that resource that one batch holds. */
  traysPerBatch: number;
  piecesPerBatch: number;
  bakeMinutesPerBatch: number;
}>;

export type OvenProfile = RecipeOven &
  Readonly<{
    inventoryItemId: string;
    locationId: string;
    workflowId: string;
    /** The enrolled oven's device id, else `${locationId}:bake`. */
    ovenKey: string;
    /** The enrolled oven's name, else the location. */
    ovenName: string;
  }>;

/** Why a product with a binding has no oven profile. */
type OvenGap =
  /** The recipe workflow has no applied revision. */
  | "recipe_not_applied"
  /** The applied revision is missing or damaged in storage. */
  | "recipe_unreadable"
  /** No `bake` step with a declared or attended time. */
  | "bake_step_missing"
  /** The `bake` step holds no resource other than a worker. */
  | "oven_missing"
  /** The `bake` step holds more than one resource. */
  | "oven_ambiguous"
  /** One batch takes more of the oven than the oven has. */
  | "oven_too_small"
  /** The `bake` step makes no counted pieces. */
  | "pieces_missing"
  /** The `bake` step makes more than one counted product. */
  | "pieces_ambiguous"
  /** The `bake` step measures its pieces only when it runs. */
  | "pieces_measured";

type OvenUnknown = Readonly<{
  inventoryItemId: string;
  locationId: string;
  workflowId: string;
  reason: OvenGap;
}>;

export type OvenProfiles = Readonly<{
  profiles: readonly OvenProfile[];
  unknown: readonly OvenUnknown[];
}>;

export async function readOvenProfiles(
  env: Pick<Env, "ARCHIVE">,
  db: OrganisationDatabase,
  organisationId: OrganisationId,
): Promise<OvenProfiles> {
  const bindings = await listKitchenProductWorkflows(db, organisationId);
  const heads = await readEach(
    bindings.map((binding) => binding.workflowId),
    (workflowId) => readAppliedWorkflowHead(db, organisationId, workflowId),
  );
  const recipes = await readEach(
    [...heads.values()].flatMap((head) => (head === null ? [] : [head.digest])),
    (digest) => recipeOvenOf(env, organisationId, digest),
  );
  const recipeOf = (workflowId: string): RecipeOven | OvenGap => {
    const head = heads.get(workflowId) ?? null;
    if (head === null) return "recipe_not_applied";
    return recipes.get(head.digest) ?? "recipe_unreadable";
  };
  const devices = bakeParts.use().devices;
  const ovens = await readEach(
    bindings.flatMap((binding) =>
      typeof recipeOf(binding.workflowId) === "string"
        ? []
        : [binding.locationId],
    ),
    (locationId) =>
      devices.findActiveDeviceWithCapability(db, organisationId, {
        capabilityId: BAKE_CAPABILITY,
        locationId,
      }),
  );
  const profiles: OvenProfile[] = [];
  const unknown: OvenUnknown[] = [];
  for (const binding of bindings) {
    const { inventoryItemId, locationId, workflowId } = binding;
    const recipe = recipeOf(workflowId);
    if (typeof recipe === "string") {
      unknown.push({ inventoryItemId, locationId, workflowId, reason: recipe });
      continue;
    }
    const oven = ovens.get(locationId) ?? null;
    profiles.push({
      inventoryItemId,
      locationId,
      workflowId,
      ovenKey: oven?.deviceId ?? `${locationId}:bake`,
      ovenName: oven?.name ?? locationId,
      ...recipe,
    });
  }
  return { profiles, unknown };
}

/** One read for each distinct key, at the same time. */
async function readEach<T>(
  keys: readonly string[],
  read: (key: string) => Promise<T>,
): Promise<ReadonlyMap<string, T>> {
  return new Map(
    await Promise.all(
      [...new Set(keys)].map(async (key) => [key, await read(key)] as const),
    ),
  );
}

/**
 * The oven of each recipe revision that a check named. A revision never
 * changes, so its document is read from R2 one time in an isolate.
 */
const recipeOvens = new Map<string, RecipeOven | OvenGap>();
const RECIPE_OVENS_LIMIT = 200;

async function recipeOvenOf(
  env: Pick<Env, "ARCHIVE">,
  organisationId: OrganisationId,
  digest: string,
): Promise<RecipeOven | OvenGap> {
  const key = `${organisationId}:${digest}`;
  const known = recipeOvens.get(key);
  if (known !== undefined) return known;
  let document: BakeryWorkflowDocument | null;
  try {
    document = await readWorkflowDocument(env, organisationId, digest);
  } catch {
    // A damaged revision or a failed read; the next check reads it again.
    return "recipe_unreadable";
  }
  if (document === null) return "recipe_unreadable";
  const oven = recipeOvenIn(document);
  if (recipeOvens.size >= RECIPE_OVENS_LIMIT) recipeOvens.clear();
  recipeOvens.set(key, oven);
  return oven;
}

const BAKE_STEP: string = "bake";
const MICROSECONDS_PER_MINUTE = 60_000_000;

/**
 * The first `bake` step with a declared or attended time: the step that a
 * bake run takes its oven program from (`recipeTimesOf` in `run-ports.ts`).
 */
/**
 * The first step with this id that has a declared or attended time. The
 * oven check reads the `bake` step; a bake run reads it and `examine-bake`
 * (`recipeTimesOf` in `run-ports.ts`).
 */
export function timedStepOf(
  document: BakeryWorkflowDocument,
  id: string,
): Readonly<{ step: StepBody; duration: TickDuration }> | null {
  for (const workflow of document.workflows)
    for (const node of workflow.nodes) {
      const executor = node.body.executor;
      if (
        node.id === id &&
        (executor.kind === "declared" || executor.kind === "attended")
      )
        return { step: node.body, duration: executor.duration };
    }
  return null;
}

function bakeStepOf(
  document: BakeryWorkflowDocument,
): Readonly<{ step: StepBody; duration: TickDuration }> | null {
  return timedStepOf(document, BAKE_STEP);
}

/** The oven, the batch and the pieces of the revision's `bake` step. */
function recipeOvenIn(document: BakeryWorkflowDocument): RecipeOven | OvenGap {
  const bake = bakeStepOf(document);
  if (bake === null || bake.duration <= 0) return "bake_step_missing";
  const held = bake.step.claims.flatMap((claim) => {
    const resource = document.world.resources.find(
      (candidate) => candidate.id === claim.resource,
    );
    return resource === undefined || resource.kind === "worker"
      ? []
      : [{ units: claim.units, capacity: resource.capacity }];
  });
  const [oven, ...otherResources] = held;
  if (oven === undefined) return "oven_missing";
  if (otherResources.length > 0) return "oven_ambiguous";
  if (oven.units < 1 || oven.units > oven.capacity) return "oven_too_small";
  const counted = bake.step.outputs.filter(
    (output) => outputCeiling(output).unit === "each",
  );
  const [pieces, ...otherPieces] = counted;
  if (pieces === undefined) return "pieces_missing";
  if (otherPieces.length > 0) return "pieces_ambiguous";
  if (pieces.quantity === undefined) return "pieces_measured";
  if (pieces.quantity.amount < 1) return "pieces_missing";
  return {
    ovenTrays: oven.capacity,
    traysPerBatch: oven.units,
    piecesPerBatch: pieces.quantity.amount,
    bakeMinutesPerBatch: bake.duration / MICROSECONDS_PER_MINUTE,
  };
}

/** The counter stock level of a product on one day. */
export type OvenLevel = Readonly<{
  inventoryItemId: string;
  pieces: number;
  /**
   * The location of the binding. Without it, a product with bindings at
   * more than one location is in no load.
   */
  locationId?: string;
}>;

type OvenLoadItem = Readonly<{
  inventoryItemId: string;
  pieces: number;
  batches: number;
  minutes: number;
}>;

export type OvenLoad = Readonly<{
  ovenKey: string;
  ovenName: string;
  usedMinutes: number;
  capacityMinutes: number;
  /** A whole number; above 100 when the levels do not fit. */
  percent: number;
  items: readonly OvenLoadItem[];
}>;

/**
 * The oven minutes of the levels of a day for each oven, against the minutes
 * of the window. A product with no profile is in no load.
 */
export function ovenFit(
  input: Readonly<{
    profiles: readonly OvenProfile[];
    levels: readonly OvenLevel[];
    windowMinutes: number;
  }>,
): readonly OvenLoad[] {
  if (!(input.windowMinutes > 0))
    throw new Error("The oven window needs a positive number of minutes.");
  const loads = new Map<string, { ovenName: string; items: OvenLoadItem[] }>();
  for (const level of input.levels) {
    const matches = input.profiles.filter(
      (profile) =>
        profile.inventoryItemId === level.inventoryItemId &&
        (level.locationId === undefined ||
          profile.locationId === level.locationId),
    );
    const [profile, ...others] = matches;
    if (profile === undefined || others.length > 0) continue;
    const load = loads.get(profile.ovenKey) ?? {
      ovenName: profile.ovenName,
      items: [],
    };
    load.items.push({
      inventoryItemId: level.inventoryItemId,
      pieces: level.pieces,
      ...ovenTime(profile, level.pieces),
    });
    loads.set(profile.ovenKey, load);
  }
  return [...loads].map(([ovenKey, load]) => {
    const usedMinutes = load.items.reduce((sum, item) => sum + item.minutes, 0);
    return {
      ovenKey,
      ovenName: load.ovenName,
      usedMinutes,
      capacityMinutes: input.windowMinutes,
      percent: percentOf(usedMinutes, input.windowMinutes),
      items: load.items,
    };
  });
}

/** A change of the level of one product, in pieces. */
export type OvenLevelChange = Readonly<{
  inventoryItemId: string;
  fromPieces: number;
  toPieces: number;
}>;

/** A product with leftovers, and the pieces of one of its trays. */
export type OvenLeftover = Readonly<{
  inventoryItemId: string;
  levelPieces: number;
  trayPieces: number;
}>;

export type OvenMove =
  | Readonly<{ fits: true; before: number; after: number }>
  | Readonly<{
      fits: true;
      before: number;
      after: number;
      lower: OvenLevelChange;
    }>
  | Readonly<{ fits: false; before: number; after: number }>;

/**
 * A raise of a level on one oven. If the oven stays at 100% or less, the
 * raise fits as it is. If not, the first product of `leftovers` (in the
 * order given) on the same oven that makes room gives it, by the fewest
 * whole trays, and keeps one tray at least. `before` and `after` are the
 * percents of the oven.
 */
export function moveOvenTime(
  input: Readonly<{
    load: OvenLoad;
    raise: OvenLevelChange;
    leftovers: readonly OvenLeftover[];
    profiles: readonly OvenProfile[];
  }>,
): OvenMove {
  const { load, raise } = input;
  const onOven = (inventoryItemId: string): OvenProfile | undefined =>
    input.profiles.find(
      (profile) =>
        profile.ovenKey === load.ovenKey &&
        profile.inventoryItemId === inventoryItemId,
    );
  const minutesChange = (
    profile: OvenProfile | undefined,
    fromPieces: number,
    toPieces: number,
  ): number =>
    profile === undefined
      ? 0
      : ovenTime(profile, toPieces).minutes -
        ovenTime(profile, fromPieces).minutes;
  const raised =
    load.usedMinutes +
    minutesChange(
      onOven(raise.inventoryItemId),
      raise.fromPieces,
      raise.toPieces,
    );
  const before = load.percent;
  const after = percentOf(raised, load.capacityMinutes);
  if (after <= 100) return { fits: true, before, after };
  for (const leftover of input.leftovers) {
    const { inventoryItemId, levelPieces, trayPieces } = leftover;
    const profile = onOven(inventoryItemId);
    if (inventoryItemId === raise.inventoryItemId || profile === undefined)
      continue;
    if (!(trayPieces >= 1))
      throw new Error("A tray of leftovers needs one piece at least.");
    for (
      let toPieces = levelPieces - trayPieces;
      toPieces >= trayPieces;
      toPieces -= trayPieces
    ) {
      const moved = percentOf(
        raised + minutesChange(profile, levelPieces, toPieces),
        load.capacityMinutes,
      );
      if (moved <= 100)
        return {
          fits: true,
          before,
          after: moved,
          lower: { inventoryItemId, fromPieces: levelPieces, toPieces },
        };
    }
  }
  return { fits: false, before, after };
}

/**
 * The batches of the pieces, and their oven minutes: the oven bakes
 * `ovenTrays / traysPerBatch` whole batches at the same time.
 */
function ovenTime(
  profile: OvenProfile,
  pieces: number,
): Readonly<{ batches: number; minutes: number }> {
  const atOnce = Math.floor(profile.ovenTrays / profile.traysPerBatch);
  if (!(atOnce >= 1) || !(profile.piecesPerBatch >= 1))
    throw new Error("An oven profile must hold one whole batch of pieces.");
  const batches = pieces > 0 ? Math.ceil(pieces / profile.piecesPerBatch) : 0;
  return {
    batches,
    minutes: (batches * profile.bakeMinutesPerBatch) / atOnce,
  };
}

function percentOf(usedMinutes: number, capacityMinutes: number): number {
  return Math.round((usedMinutes / capacityMinutes) * 100);
}
