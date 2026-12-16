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
import type { RobotModel } from "@kiji-kinetics/bakery-model/bakery-robots";
import { err, ok, type Result } from "@kiji-kinetics/production-simulation";
import {
  prepareOvenDefinition,
  type OvenRunSource,
} from "@kiji-kinetics/production-simulation/runs/oven-run-file";
import { isRecord } from "@kiji-kinetics/std";
import type { VariantBy } from "@kiji-kinetics/type-utils";
import { openExecutionWorker, type ExecutionWorker } from "./execution-client";

import { ovenRouteText, type OvenRouteFixture } from "./spanner-oven-cobot";
export type OvenDefinitionSource = VariantBy<
  OvenRunSource,
  "kind",
  "definition"
>;

type PersistentOvenRouteInput = Readonly<{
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
      return err(ovenRouteText().cannotPrepare(opened.error.code));
    worker = opened.value;
    const reply = await worker.request({
      kind: "define",
      cell: input.cellId,
      fixture: input.fixture,
      robot: input.robot,
    });
    if (!isRecord(reply) || reply.kind !== "defined")
      return err(ovenRouteText().notPrepared);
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
      return err(ovenRouteText().nameAndNote);
    const prepared = await prepareOvenDefinition(definition);
    if (!prepared.ok) return err(prepared.error);
    return ok(prepared.value);
  } catch (error) {
    return err(error instanceof Error ? error.message : ovenRouteText().failed);
  } finally {
    worker?.terminate();
  }
}
