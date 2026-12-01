import {
  bakeryFingerprint,
  type Settings,
} from "@kiji-kinetics/bakery-model/bakery";
import { parsePersistentCell } from "@kiji-kinetics/bakery-model/bakery-physics";
import {
  parseProductionScenario,
  productionDefinitionFingerprint,
  type ProductionManualTask,
} from "@kiji-kinetics/bakery-model/bakery-production-scenario";
import {
  ROBOTS,
  type RobotModel,
} from "@kiji-kinetics/bakery-model/bakery-robots";
import { err, ok, type Result } from "@kiji-kinetics/production-simulation";
import {
  prepareOvenDefinition,
  type OvenRunSource,
} from "@kiji-kinetics/production-simulation/runs/oven-run-file";
import { isRecord } from "@kiji-kinetics/std";
import type { VariantBy } from "@kiji-kinetics/type-utils";
import { openExecutionWorker, type ExecutionWorker } from "./execution-client";

export type SpannerRobotModel =
  "fairino-fr10" | "universal-robots-ur5e" | "fanuc-crx10ial";

export type SpannerRunMode = "transfer" | "oven-cycle" | "rack-cycle";

export type SpannerScenario = "nominal" | "blocked" | "closed-door" | "slip";

export type OvenRouteFixture = "oven-rack" | "spanner-oven-rack";

export type SpannerLaunchRequest = Readonly<{
  robot: SpannerRobotModel;
  mode: SpannerRunMode;
  scenario: SpannerScenario;
}>;

export type OvenDefinitionSource = VariantBy<
  OvenRunSource,
  "kind",
  "definition"
>;

export const SPANNER_ROBOT_IDS: readonly SpannerRobotModel[] = [
  "fairino-fr10",
  "universal-robots-ur5e",
  "fanuc-crx10ial",
];

export const SPANNER_ROBOT_ITEMS: readonly Readonly<{
  value: SpannerRobotModel;
  label: string;
}>[] = SPANNER_ROBOT_IDS.map((robot) => ({
  value: robot,
  label: ROBOTS[robot].label,
}));

export const SPANNER_MODE_ITEMS: readonly Readonly<{
  value: SpannerRunMode;
  label: string;
}>[] = [
  {
    value: "rack-cycle",
    label: "Oven → table → cooling rack (3-leg cycle)",
  },
  {
    value: "oven-cycle",
    label: "Oven load and retrieve cycle (2-leg)",
  },
  {
    value: "transfer",
    label: "Oven load to Rail #2 (single transfer)",
  },
];

export const SPANNER_SCENARIO_ITEMS: readonly Readonly<{
  value: SpannerScenario;
  label: string;
}>[] = [
  { value: "nominal", label: "Nominal" },
  { value: "blocked", label: "Blocked destination" },
  { value: "closed-door", label: "Closed door" },
  { value: "slip", label: "Slip (lost grasp)" },
];

export const OVEN_FIXTURE_ITEMS: readonly Readonly<{
  value: OvenRouteFixture;
  label: string;
}>[] = [
  { value: "oven-rack", label: "Standard oven cell · fork clamp (UR5e)" },
  {
    value: "spanner-oven-rack",
    label: "MBCO-4ME spanner oven · overhead spanner",
  },
];

export function isSpannerRobot(
  value: string | null,
): value is SpannerRobotModel {
  return (
    value === "fairino-fr10" ||
    value === "universal-robots-ur5e" ||
    value === "fanuc-crx10ial"
  );
}

export function spannerRobotShortLabel(robot: SpannerRobotModel): string {
  switch (robot) {
    case "fairino-fr10":
      return "FR10";
    case "universal-robots-ur5e":
      return "UR5e";
    case "fanuc-crx10ial":
      return "CRX-10iA/L";
  }
}

export type PersistentOvenRouteInput = Readonly<{
  id: string;
  name: string;
  note: string;
  procedureId: string;
  sourceRevisionKey: string;
  settings: Settings;
  variant: "normal" | "outage";
  manualTasks: readonly ProductionManualTask[];
  cellId: string;
  fixture: OvenRouteFixture;
  robot: RobotModel;
}>;

/**
 * Defines a persistent oven cell in the pinned execution worker and compiles
 * its ProductionScenario for OvenWorkspace.
 */
export async function preparePersistentOvenRoute(
  input: PersistentOvenRouteInput,
): Promise<Result<OvenDefinitionSource, string>> {
  let worker: ExecutionWorker | null = null;
  try {
    const opened = await openExecutionWorker();
    if (!opened.ok)
      return err(`Cannot prepare the oven cell: ${opened.error.code}.`);
    worker = opened.value;
    const reply = await worker.request({
      kind: "define",
      cell: input.cellId,
      fixture: input.fixture,
      robot: input.robot,
    });
    if (!isRecord(reply) || reply.kind !== "defined")
      return err("The oven cell could not be prepared.");
    const expectedFixture =
      input.fixture === "spanner-oven-rack"
        ? "persistent-spanner-oven-rack/1"
        : "persistent-oven-rack/1";
    const cell = parsePersistentCell(reply.definition);
    if (cell === null || cell.fixture !== expectedFixture)
      return err("The prepared oven cell is invalid.");
    const route = {
      route: "oven-rack" as const,
      cell,
      executionBundleId: worker.manifest.bundle.id,
    };
    const sourceFingerprint = await bakeryFingerprint(input.sourceRevisionKey);
    const definition = parseProductionScenario({
      id: input.id,
      name: input.name.trim(),
      note: input.note.trim(),
      procedureId: input.procedureId,
      sourceFingerprint,
      definitionFingerprint: await productionDefinitionFingerprint(
        sourceFingerprint,
        input.settings,
        input.variant,
        [],
        input.manualTasks,
        route,
      ),
      settings: input.settings,
      variant: input.variant,
      assignments: [],
      manualTasks: input.manualTasks,
      presentation: {},
      route: route.route,
      cell,
      executionBundleId: route.executionBundleId,
    });
    if (definition?.route !== "oven-rack")
      return err("Enter a name and note for this route.");
    const prepared = await prepareOvenDefinition(definition);
    if (!prepared.ok) return err(prepared.error);
    return ok(prepared.value);
  } catch (error) {
    return err(
      error instanceof Error ? error.message : "Route preparation failed.",
    );
  } finally {
    worker?.terminate();
  }
}
