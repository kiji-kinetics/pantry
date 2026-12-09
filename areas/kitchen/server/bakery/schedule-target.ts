import { workcellModelHash } from "@kiji-kinetics/bakery-model/bakery-physics";
import { ROBOT_IDS } from "@kiji-kinetics/bakery-model/bakery-robots";
import type { CompiledScenario } from "@kiji-kinetics/production-simulation";
import { PRODUCTION_EXECUTION_MANIFEST } from "@kiji-kinetics/production-simulation/execution-manifest";
import {
  compileBakeryShift,
  morningShiftRecipeInput,
} from "@kiji-kinetics/production-simulation/recipes/bakery/bakery-shift";
import {
  compileFinancierRecipe,
  financierRecipeInput,
} from "@kiji-kinetics/production-simulation/recipes/bakery/financier-production";
import {
  compileGingerMilkTeaRecipe,
  gingerMilkTeaRecipeInput,
} from "@kiji-kinetics/production-simulation/recipes/bakery/ginger-milk-tea";
import { compileLatte } from "@kiji-kinetics/production-simulation/recipes/bakery/latte";
import {
  compilePieRecipe,
  pieRecipeInput,
} from "@kiji-kinetics/production-simulation/recipes/bakery/pie";
import type { KitchenSchedulePreset } from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/kitchen/services";
import type { Result } from "@kiji-kinetics/kernel/result";

/**
 * The schedules that the server compiles with no open page: the presets of
 * `kitchen_schedule_run`. The recorded executor and a server MuJoCo job
 * (Plan 107, Phase 4) take the same scenario, so a summary that a job stores
 * has the key that the recorded executor reads.
 */

export type CompiledScheduleSource = Readonly<{
  scenario: CompiledScenario;
  source: Readonly<Record<string, unknown>>;
}>;

type PresetOptions = Readonly<{
  pieces: number | null;
  includeNativeCell: boolean | null;
}>;

/** The fixed robot cells of the engine, with the fixture of each persistent cell. */
const CURATED_FIXTURES = [
  { fixture: "rack", physicsCell: "separate", stored: "persistent-rack/1" },
  {
    fixture: "oven-rack",
    physicsCell: "combined",
    stored: "persistent-oven-rack/1",
  },
  {
    fixture: "pan-staging",
    physicsCell: "pan-staging",
    stored: "persistent-pan-staging/1",
  },
  {
    fixture: "spanner-oven-rack",
    physicsCell: "spanner-oven-combined",
    stored: "persistent-spanner-oven-rack/1",
  },
] as const;

type CuratedFixture = (typeof CURATED_FIXTURES)[number];

/**
 * A cell definition as the pinned browser bundle defines it. The model hash
 * comes from the rule of the engine (`workcellModelHash`), so it follows each
 * release of the model assets. A hand-written hash names the assets of one
 * release only: a summary of a later release never has its key.
 */
async function pinnedCell(
  curated: CuratedFixture,
  cellId: string,
  massKg: number,
) {
  const bundle = PRODUCTION_EXECUTION_MANIFEST.bundle;
  return {
    schemaVersion: 1,
    fixture: curated.stored,
    cellId,
    runId: cellId,
    robot: "fairino-fr10",
    ingredients: { massKg, forwardMm: 0, lateralMm: 0 },
    clampForceN: 100,
    timestep: 0.002,
    modelHash: await workcellModelHash("fairino-fr10", curated.physicsCell),
    execution: {
      backend: "browser",
      controllerSourceHash: bundle.controllerSourceHash,
      controllerHash: bundle.controllerHash,
      runtimeHash: bundle.runtimeHash,
    },
  } as const;
}

function refused<T>(message: string): Result<T, string> {
  return { ok: false, error: message };
}

/** One preset as a scenario, or the words of its refusal. */
export async function compileSchedulePreset(
  preset: KitchenSchedulePreset,
  options: PresetOptions,
): Promise<Result<CompiledScheduleSource, string>> {
  switch (preset) {
    case "financier": {
      // Load 0 uses 1 cavity as the QC sample, so N 8-cavity loads yield
      // 8 * N - 1 packed financiers.
      const pieces = options.pieces ?? 16;
      const totalLoads = Math.max(1, Math.ceil((pieces + 1) / 8));
      const waves = Math.max(1, Math.ceil(totalLoads / 12));
      const loadCount = Math.min(
        12,
        Math.max(1, Math.ceil(totalLoads / waves)),
      );
      const includeNativeCell = options.includeNativeCell !== false;
      const compiled = await compileFinancierRecipe(
        financierRecipeInput(loadCount, 2, 900, { waves }),
        includeNativeCell
          ? await pinnedCell(CURATED_FIXTURES[0], "cold-rack-cell", 1)
          : undefined,
      );
      if (!compiled.ok)
        return refused(
          `Could not compile financier preset: ${compiled.error.code}.`,
        );
      return {
        ok: true,
        value: {
          scenario: compiled.value,
          source: {
            kind: "preset",
            preset,
            piecesRequested: pieces,
            loadsPerWave: loadCount,
            waves,
            nativeCellIncluded: includeNativeCell,
          },
        },
      };
    }
    case "pie": {
      const compiled = await compilePieRecipe(pieRecipeInput());
      if (!compiled.ok)
        return refused(`Could not compile pie preset: ${compiled.error.code}.`);
      return {
        ok: true,
        value: { scenario: compiled.value, source: { kind: "preset", preset } },
      };
    }
    case "ginger-milk-tea": {
      const compiled = await compileGingerMilkTeaRecipe(
        gingerMilkTeaRecipeInput(),
        await pinnedCell(CURATED_FIXTURES[2], "pan-staging-cell", 0),
      );
      if (!compiled.ok)
        return refused(
          `Could not compile ginger-milk-tea preset: ${compiled.error.code}.`,
        );
      return {
        ok: true,
        value: { scenario: compiled.value, source: { kind: "preset", preset } },
      };
    }
    case "latte":
      return {
        ok: true,
        value: {
          scenario: await compileLatte({ revision: 1, milkG: 180 }),
          source: { kind: "preset", preset },
        },
      };
    case "bakery-shift": {
      const compiled = await compileBakeryShift(
        morningShiftRecipeInput({ nativeColdHandling: false }),
        undefined,
      );
      if (!compiled.ok)
        return refused(
          `Could not compile bakery-shift preset: ${compiled.error.code}.`,
        );
      return {
        ok: true,
        value: { scenario: compiled.value, source: { kind: "preset", preset } },
      };
    }
  }
}

/** A cell configuration for the engine's `define` command. */
export type CuratedCellConfiguration = Readonly<{
  fixture: CuratedFixture["fixture"];
  cell: string;
  robot: (typeof ROBOT_IDS)[number];
}>;

/**
 * The configuration of each cell of a scenario, for a server job (Plan 107,
 * D11). The server knows a cell by its model hash: one of the fixed robot
 * cells of the engine, with one of its robots and the default load. A cell of
 * another model is an error with the cell's name: no client sends a cell
 * definition to the server.
 */
export async function curatedCellConfigurations(
  scenario: CompiledScenario,
): Promise<Result<readonly CuratedCellConfiguration[], string>> {
  const known = new Map<string, Omit<CuratedCellConfiguration, "cell">>();
  for (const robot of ROBOT_IDS)
    for (const curated of CURATED_FIXTURES)
      known.set(await workcellModelHash(robot, curated.physicsCell), {
        fixture: curated.fixture,
        robot,
      });
  const cells: CuratedCellConfiguration[] = [];
  for (const cell of scenario.cells) {
    const match = known.get(cell.modelHash);
    if (match === undefined) return { ok: false, error: String(cell.id) };
    cells.push({ ...match, cell: String(cell.id) });
  }
  return { ok: true, value: cells };
}
