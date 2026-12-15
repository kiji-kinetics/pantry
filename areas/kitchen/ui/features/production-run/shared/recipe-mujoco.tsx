import React from "react";
import {
  freshApplianceRequest,
  parseApplianceResult,
  type ApplianceAction,
  type ApplianceName,
  type ApplianceSample,
} from "@kiji-kinetics/bakery-model/bakery-appliance-protocol";
import {
  batchSpec,
  blendActions,
  espressoActions,
  grindActions,
  hobPowerActions,
  ovenBakeActions,
  planetaryMixActions,
  weighActions,
} from "@kiji-kinetics/production-simulation/recipes/bakery/appliance-execution";
import { isRecord, sha256Hex } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { openExecutionWorker } from "../execution-client";
import { inductionHobTitle, type InductionHob } from "./induction-hob";

export type RecipeApplianceStage = Readonly<{
  id: string;
  label: string;
  appliance: ApplianceName;
  actions: readonly ApplianceAction[];
}>;

type ExecutedRecipeAppliance = Readonly<{
  id: string;
  label: string;
  appliance: ApplianceName;
  sampleCount: number;
  simulatedSeconds: number;
  checkpointDigest: string;
  summary: string;
}>;

type RecipeMuJoCoProof = Readonly<{
  executionBundleId: string;
  appliances: readonly ExecutedRecipeAppliance[];
  totalSamples: number;
}>;

export type RecipeMuJoCoState =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "ready"; proof: RecipeMuJoCoProof }>
  | Readonly<{ kind: "error"; message: string }>;

const MESSAGES = defineMessages({
  en: {
    solver: "MuJoCo 4.0.0 solver",
    solving: "Running MuJoCo 4.0.0 appliance physics in WASM…",
    failed: "MuJoCo WASM verification unavailable.",
    bundle: "MuJoCo WASM proof",
    bundleLine: (bundle: string, stages: string) =>
      `Bundle ${bundle}… · ${stages}`,
  },
  ja: {
    solver: "MuJoCo 4.0.0 物理",
    solving: "WASM で MuJoCo 4.0.0 機器物理を計算中…",
    failed: "MuJoCo WASM の検証を実行できませんでした。",
    bundle: "MuJoCo WASM 証明",
    bundleLine: (bundle, stages) => `バンドル ${bundle}… · ${stages}`,
  },
});

function hobApplianceName(hob: InductionHob): ApplianceName {
  switch (hob) {
    case "vollrath":
      return "vollrath-59500p";
    case "panasonic-kz-ck1402":
      return "panasonic-kz-ck1402";
    case "rinnai-rsb-150pj":
      return "rinnai-rsb-150pj";
    case "maruzen":
      return "maruzen-mih-02c";
  }
}

function espressoApplianceName(
  appliance: "linea" | "eagle-one",
): ApplianceName {
  return appliance === "linea"
    ? "la-marzocco-linea-classic-s-2g"
    : "victoria-arduino-eagle-one-2g";
}

export function scaleMuJoCoStage(
  id: string,
  label: string,
  batchId: string,
  massKg: number,
  temperatureC = 20,
  specificHeat = 2600,
  densityKgL = 0.88,
): RecipeApplianceStage {
  return {
    id,
    label,
    appliance: "ohaus-ranger-3000",
    actions: weighActions(
      batchSpec(batchId, massKg, temperatureC, specificHeat, densityKgL),
    ),
  };
}

export function hobMuJoCoStage(
  hob: InductionHob,
  batchId: string,
  massKg: number,
  percent: number,
  durationSeconds: number,
  temperatureC = 20,
  specificHeat = 3900,
  densityKgL = 1.0,
): RecipeApplianceStage {
  return {
    id: "hob",
    label: inductionHobTitle(hob).split(" ")[0] ?? "Hob",
    appliance: hobApplianceName(hob),
    actions: hobPowerActions(
      batchSpec(batchId, massKg, temperatureC, specificHeat, densityKgL),
      percent,
      durationSeconds,
    ),
  };
}

export function mixerMuJoCoStage(
  batchId: string,
  massKg: number,
  setting: 1 | 2 | 3 | 4,
  durationSeconds = 3,
): RecipeApplianceStage {
  return {
    id: "mixer",
    label: "HL200",
    appliance: "hobart-hl200",
    actions: planetaryMixActions(
      batchSpec(batchId, massKg, 38, 2600, 0.88, 0.25),
      setting,
      durationSeconds,
    ),
  };
}

export function grinderMuJoCoStage(
  label: string,
  appliance: ApplianceName,
  batchId: string,
  massKg: number,
  durationSeconds = 2,
): RecipeApplianceStage {
  return {
    id: "grinder",
    label,
    appliance,
    actions: grindActions(
      batchSpec(batchId, massKg, 22, 1850, 0.48, 25),
      durationSeconds,
    ),
  };
}

export function blenderMuJoCoStage(
  batchId: string,
  massKg: number,
  percent = 45,
  durationSeconds = 3,
): RecipeApplianceStage {
  return {
    id: "blender",
    label: "Vitamix",
    appliance: "vitamix-quiet-one",
    actions: blendActions(
      batchSpec(batchId, massKg, 48, 3600, 1.06, 2.5),
      percent,
      durationSeconds,
    ),
  };
}

export function espressoMuJoCoStage(
  appliance: "linea" | "eagle-one",
  batchId: string,
  massKg: number,
  durationSeconds = 6,
): RecipeApplianceStage {
  return {
    id: "espresso",
    label: appliance === "linea" ? "Linea" : "Eagle One",
    appliance: espressoApplianceName(appliance),
    actions: espressoActions(
      batchSpec(batchId, massKg, 93, 4180, 1.0),
      durationSeconds,
    ),
  };
}

export function ovenMuJoCoStage(
  batchId: string,
  massKg: number,
  durationSeconds = 10,
): RecipeApplianceStage {
  return {
    id: "oven",
    label: "MBCO-5E",
    appliance: "maruzen-mbco-5e",
    actions: ovenBakeActions(
      "maruzen-mbco-5e",
      batchSpec(batchId, massKg, 20, 2600, 0.88),
      55,
      durationSeconds,
      {
        continuation: null,
        checkpoint: null,
        previousInstanceBatchTemperatureC: null,
      },
    ),
  };
}

export function registerMuJoCoStage(): RecipeApplianceStage {
  return {
    id: "counter-release",
    label: "Register",
    appliance: "square-register-2g",
    actions: [{ kind: "inspect" }, { kind: "advance", seconds: 2 }],
  };
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function parseController(
  sample: ApplianceSample | undefined,
): Readonly<Record<string, unknown>> | null {
  if (sample === undefined) return null;
  try {
    const parsed: unknown = JSON.parse(sample.telemetryText);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function summarizeSamples(samples: readonly ApplianceSample[]): string {
  const controllers = samples
    .map((sample) => parseController(sample))
    .filter(
      (entry): entry is Readonly<Record<string, unknown>> => entry !== null,
    );
  const last = controllers.at(-1);
  if (last === undefined) return `${samples.length} steps`;
  if (isRecord(last.hob)) {
    let peakPanC = 22;
    let peakInputJ = 0;
    for (const c of controllers) {
      if (!isRecord(c.hob)) continue;
      peakPanC = Math.max(peakPanC, numberOr(c.hob.pan_c, 22));
      peakInputJ = Math.max(peakInputJ, numberOr(c.hob.input_j, 0));
    }
    return `${peakPanC.toFixed(1)} °C · ${(peakInputJ / 1000).toFixed(1)} kJ`;
  }
  if (isRecord(last.oven)) {
    let peakChamberC = 22;
    let peakInputJ = 0;
    for (const c of controllers) {
      if (!isRecord(c.oven)) continue;
      peakChamberC = Math.max(peakChamberC, numberOr(c.oven.chamber_c, 22));
      peakInputJ = Math.max(peakInputJ, numberOr(c.oven.input_j, 0));
    }
    return `${peakChamberC.toFixed(1)} °C · ${(peakInputJ / 1000).toFixed(1)} kJ`;
  }
  if (isRecord(last.scale)) {
    let peakGrams = 0;
    for (const c of controllers) {
      if (!isRecord(c.scale)) continue;
      peakGrams = Math.max(peakGrams, numberOr(c.scale.grams, 0));
    }
    return `${peakGrams.toFixed(1)} g`;
  }
  if (isRecord(last.espresso)) {
    let peakCoffeeC = 22;
    let peakSteamC = 22;
    let peakInputJ = 0;
    for (const c of controllers) {
      if (!isRecord(c.espresso)) continue;
      peakCoffeeC = Math.max(peakCoffeeC, numberOr(c.espresso.coffee_c, 22));
      peakSteamC = Math.max(peakSteamC, numberOr(c.espresso.steam_c, 22));
      peakInputJ = Math.max(peakInputJ, numberOr(c.espresso.input_j, 0));
    }
    return `${peakCoffeeC.toFixed(0)}/${peakSteamC.toFixed(0)} °C · ${(peakInputJ / 1000).toFixed(1)} kJ`;
  }
  if (typeof last.jug_c === "number") {
    let peakJugC = 22;
    let peakInputJ = 0;
    for (const c of controllers) {
      peakJugC = Math.max(peakJugC, numberOr(c.jug_c, 22));
      peakInputJ = Math.max(peakInputJ, numberOr(c.input_j, 0));
    }
    return `${peakJugC.toFixed(1)} °C · ${(peakInputJ / 1000).toFixed(1)} kJ`;
  }
  if (isRecord(last.motor)) {
    let peakTurns = 0;
    let peakWorkJ = 0;
    for (const c of controllers) {
      if (!isRecord(c.motor)) continue;
      peakTurns = Math.max(peakTurns, Math.abs(numberOr(c.motor.turns, 0)));
      peakWorkJ = Math.max(peakWorkJ, numberOr(c.motor.work_j, 0));
    }
    return `${peakTurns.toFixed(0)} rev · ${(peakWorkJ / 1000).toFixed(2)} kJ`;
  }
  if (isRecord(last.refrigerator)) {
    const cabinetC = numberOr(last.refrigerator.cabinet_c, 3);
    const electricKJ = numberOr(last.refrigerator.electric_j, 0) / 1000;
    return `${cabinetC.toFixed(1)} °C · ${electricKJ.toFixed(2)} kJ`;
  }
  if (isRecord(last.ice_maker)) {
    const iceKg = numberOr(last.ice_maker.bin_ice_kg, 0);
    const binC = numberOr(last.ice_maker.bin_c, 0);
    return `${iceKg.toFixed(2)} kg · ${binC.toFixed(1)} °C`;
  }
  if (isRecord(last.fixture)) {
    const watts = numberOr(last.fixture.standby_w, 0);
    const joules = numberOr(last.fixture.electric_j, 0);
    return `${watts.toFixed(0)} W · ${joules.toFixed(0)} J`;
  }
  return `${samples.length} steps`;
}

/**
 * Runs a list of real MuJoCo 4.0.0 appliance programs in one browser WASM
 * execution worker session and returns verified telemetry and digests.
 */
export async function executeRecipeMuJoCo(
  prefix: string,
  stages: readonly RecipeApplianceStage[],
  signal?: AbortSignal,
): Promise<RecipeMuJoCoProof> {
  const opened = await openExecutionWorker(signal);
  if (!opened.ok) {
    throw new Error(`MuJoCo worker unavailable (${opened.error.code}).`);
  }
  const worker = opened.value;
  try {
    const executed: ExecutedRecipeAppliance[] = [];
    let totalSamples = 0;
    const session = crypto.randomUUID().slice(0, 8);
    for (const stage of stages) {
      if (signal?.aborted) {
        throw new Error("MuJoCo execution aborted.");
      }
      const request = freshApplianceRequest(
        stage.appliance,
        `${prefix}-${stage.id}-${session}`,
        `run-${stage.id}-${session}`,
        { kind: "empty" },
        stage.actions,
      );
      const reply = await worker.request({
        kind: "appliance-run",
        file: request.file,
      });
      if (
        !isRecord(reply) ||
        reply.kind !== "appliance-result" ||
        typeof reply.file !== "string"
      ) {
        throw new Error(`MuJoCo ${stage.appliance} run did not complete.`);
      }
      const result = parseApplianceResult(reply.file, request);
      if (result.outcome.kind === "rejected") {
        throw new Error(
          `MuJoCo ${stage.appliance} rejected action ${result.outcome.action}: ${result.outcome.message}`,
        );
      }
      const raw: unknown = JSON.parse(reply.file);
      const checkpointDigest =
        isRecord(raw) && isRecord(raw.continuation)
          ? await sha256Hex(
              new TextEncoder().encode(JSON.stringify(raw.continuation)),
            )
          : "none";
      const lastSample = result.samples.at(-1);
      totalSamples += result.samples.length;
      executed.push({
        id: stage.id,
        label: stage.label,
        appliance: stage.appliance,
        sampleCount: result.samples.length,
        simulatedSeconds: lastSample?.timeSeconds ?? 0,
        checkpointDigest,
        summary: summarizeSamples(result.samples),
      });
    }
    return {
      executionBundleId: worker.manifest.bundle.id,
      appliances: executed,
      totalSamples,
    };
  } finally {
    worker.terminate();
  }
}

/** Runs real MuJoCo 4.0.0 WASM appliance physics whenever `key` changes. */
export function useRecipeMuJoCo(
  prefix: string,
  key: string,
  buildStages: () => readonly RecipeApplianceStage[],
): RecipeMuJoCoState {
  const [state, setState] = React.useState<RecipeMuJoCoState>({
    kind: "loading",
  });
  const buildRef = React.useRef(buildStages);
  buildRef.current = buildStages;

  React.useEffect(() => {
    const abort = new AbortController();
    let cancelled = false;
    setState({ kind: "loading" });
    void executeRecipeMuJoCo(prefix, buildRef.current(), abort.signal).then(
      (proof) => {
        if (!cancelled) setState({ kind: "ready", proof });
      },
      (error: unknown) => {
        if (!cancelled) {
          setState({
            kind: "error",
            message:
              error instanceof Error ? error.message : MESSAGES.en.failed,
          });
        }
      },
    );
    return () => {
      cancelled = true;
      abort.abort();
    };
  }, [prefix, key]);

  return state;
}

export function RecipeMuJoCoKpiRows(
  props: Readonly<{ state: RecipeMuJoCoState }>,
): React.ReactNode {
  const { state } = props;
  const m = useMessages(MESSAGES);
  return (
    <>
      <dt>{m.solver}</dt>
      <dd
        data-mujoco-status={state.kind}
        title={state.kind === "error" ? state.message : undefined}
      >
        {state.kind === "loading"
          ? m.solving
          : state.kind === "error"
            ? m.failed
            : state.proof.appliances
                .map((item) => `${item.label} ${item.summary}`)
                .join(" · ")}
      </dd>
    </>
  );
}

export function RecipeMuJoCoLedgerRows(
  props: Readonly<{ state: RecipeMuJoCoState }>,
): React.ReactNode {
  const { state } = props;
  const m = useMessages(MESSAGES);
  if (state.kind !== "ready") return null;
  const stages = state.proof.appliances
    .map((item) => `${item.label} ${item.checkpointDigest.slice(0, 10)}…`)
    .join(" · ");
  return (
    <>
      <dt>{m.bundle}</dt>
      <dd data-mujoco-bundle={state.proof.executionBundleId}>
        {m.bundleLine(state.proof.executionBundleId.slice(0, 12), stages)}
      </dd>
    </>
  );
}
