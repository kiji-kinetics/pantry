import * as d from "../../document-values.ts";
import { authoredId } from "../../identity.ts";
import type {
  CompiledScenario,
  MaterialInput,
  MaterialOutput,
} from "../../scenario.ts";
import { ZERO_DURATION, modelTimestep } from "../../time.ts";
import { claim } from "./tea-process.ts";

type ScenarioCell = CompiledScenario["cells"][number];
type ScenarioWorkflow = CompiledScenario["workflows"][number];

export type StationCellIdentity = Readonly<{
  cellId: ScenarioCell["id"];
  modelHash: ScenarioCell["modelHash"];
  controllerSourceHash: ScenarioCell["controllerSourceHash"];
}>;

/** The 2 ms persistent native cell entry shared by station recipes. */
export function stationCellDefinition(cell: StationCellIdentity): ScenarioCell {
  return {
    id: cell.cellId,
    modelHash: cell.modelHash,
    controllerSourceHash: cell.controllerSourceHash,
    timestepMicroseconds: d.value(modelTimestep(0.002)),
    carrierSlots: 0,
    holdModel: null,
  };
}

/** One single-task order workflow bound to a persistent station cell. */
export function singleStationWorkflow(options: {
  workflow: ScenarioWorkflow["id"];
  revision: ScenarioWorkflow["revision"];
  taskKey: string;
  claims: readonly string[];
  cell: StationCellIdentity;
  skill: string;
  inputs: readonly MaterialInput[];
  outputs: readonly MaterialOutput[];
}): ScenarioWorkflow {
  return {
    id: options.workflow,
    revision: options.revision,
    demand: "order",
    tasks: [
      {
        key: authoredId("task-key", options.taskKey),
        priority: 0,
        releaseAfter: ZERO_DURATION,
        prerequisites: [],
        claims: options.claims.map(claim),
        executor: {
          kind: "native",
          operation: {
            cell: options.cell.cellId,
            skill: authoredId("skill", options.skill),
            parameters: options.cell.modelHash,
          },
        },
        inputs: options.inputs,
        outputs: options.outputs,
        releases: [],
        carriers: [],
      },
    ],
  };
}
