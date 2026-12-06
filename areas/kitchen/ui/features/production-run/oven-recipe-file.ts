import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import {
  compileCafeShift,
  parseCafeShiftRecipe,
} from "@kiji-kinetics/production-simulation/recipes/bakery/cafe-shift";
import {
  compileEspresso,
  parseEspressoRecipe,
} from "@kiji-kinetics/production-simulation/recipes/bakery/espresso";
import {
  compilePourOver,
  parsePourOverRecipe,
} from "@kiji-kinetics/production-simulation/recipes/bakery/pour-over";
import {
  compileGantryBake,
  parseGantryBakeRecipe,
} from "@kiji-kinetics/production-simulation/recipes/bakery/gantry-bake";
import {
  compileTwoArmBake,
  parseTwoArmBakeRecipe,
} from "@kiji-kinetics/production-simulation/recipes/bakery/two-arm-bake";
import {
  compileLooseTin,
  parseLooseTinRecipe,
} from "@kiji-kinetics/production-simulation/recipes/bakery/loose-tin";
import { parseNativeCell } from "@kiji-kinetics/production-simulation/native/cell-adapter";
import {
  MAX_DOCUMENT_BYTES,
  MAX_REFERENCED_BYTES,
  err,
  ok,
  type Result,
  type CompiledScenario,
} from "@kiji-kinetics/production-simulation";
import { assertNever, isRecord, parseJsonOrNull } from "@kiji-kinetics/std";
import {
  parsePersistentCell,
  type PersistentPanCell,
} from "@kiji-kinetics/bakery-model/bakery-physics";
import { parseProductionScenario } from "@kiji-kinetics/bakery-model/bakery-production-scenario";
import { compileGingerBlackTeaRecipe } from "@kiji-kinetics/production-simulation/recipes/bakery/ginger-black-tea";
import { compileGingerMilkTeaRecipe } from "@kiji-kinetics/production-simulation/recipes/bakery/ginger-milk-tea";
import { compileMixedTeaRecipe } from "@kiji-kinetics/production-simulation/recipes/bakery/mixed-tea";
import { compileBakeryShift } from "@kiji-kinetics/production-simulation/recipes/bakery/bakery-shift";
import { compileFinancierRecipe } from "@kiji-kinetics/production-simulation/recipes/bakery/financier";
import { compileBlackSesameRecipe } from "@kiji-kinetics/production-simulation/recipes/bakery/black-sesame";
import { openExecutionWorker } from "./execution-client";
import { readSavedRunFile } from "@kiji-kinetics/production-simulation/runs/run-file-reader";
import {
  readOvenSave,
  prepareOvenDefinition,
  prepareFinancierRecipe,
  prepareBlackSesameRecipe,
  prepareGingerBlackTeaRecipe,
  type OvenRunSource,
} from "@kiji-kinetics/production-simulation/runs/oven-run-file";
import type { Variant } from "@kiji-kinetics/type-utils";

/*
 * The names of the prepared runs, which the workspace shows as its title,
 * and the reasons that a person reads when a recipe cannot run (Plan 101).
 */
const MESSAGES = defineMessages({
  en: {
    tooLarge: "This run file exceeds the import size limit.",
    unreadable: "The run file cannot be read.",
    cannotPrepare: (code: string) => `Cannot prepare this recipe: ${code}.`,
    invalidEspresso: "Invalid espresso recipe.",
    invalidPourOver: "Invalid pour-over recipe.",
    financierCold:
      "Hazelnut financiers: preparation to packing · FR10 cold cell",
    sesameCold: "Black sesame milk: concentrate to service · FR10 cold cell",
    espresso: "Espresso service",
    cafeShift: "Café shift: hazelnut financiers and espresso",
    pourOver: (water: number, reduced: boolean, gripFault: boolean) =>
      `Pour-over · ${water} g kettle${reduced ? " · reduced drainage" : ""}${gripFault ? " · grip fault" : ""}`,
    sixHourShift:
      "6-hour shift: multi-wave financiers, pies, tea waves, coffee and relief breaks",
    morningShift:
      "Morning shift: financiers, sesame milk, tea, espresso and pour-over",
    bakeryShift: "Bakery shift: financiers and milk tea",
    mixedTea: "Black tea and milk tea: shared station",
    gingerBlackTea: "Ginger black tea: pan staging to service",
    gingerMilkTea: "Ginger milk tea: pan staging to service",
  },
  ja: {
    tooLarge: "この実行ファイルは、取り込めるサイズを超えています。",
    unreadable: "実行ファイルを読み込めません。",
    cannotPrepare: (code) => `このレシピを準備できません: ${code}。`,
    invalidEspresso: "エスプレッソのレシピが正しくありません。",
    invalidPourOver: "ハンドドリップのレシピが正しくありません。",
    financierCold:
      "ヘーゼルナッツのフィナンシェ: 準備から包装まで · FR10 冷蔵セル",
    sesameCold: "黒ごまミルク: ペーストから提供まで · FR10 冷蔵セル",
    espresso: "エスプレッソの提供",
    cafeShift: "カフェのシフト: ヘーゼルナッツのフィナンシェとエスプレッソ",
    pourOver: (water, reduced, gripFault) =>
      `ハンドドリップ · ケトル ${water} g${reduced ? " · 排水を絞る" : ""}${gripFault ? " · つかみの不具合" : ""}`,
    sixHourShift:
      "6時間のシフト: フィナンシェを複数回、パイ、紅茶を数回、コーヒー、交代休憩",
    morningShift:
      "朝のシフト: フィナンシェ、ごまミルク、紅茶、エスプレッソ、ハンドドリップ",
    bakeryShift: "ベーカリーのシフト: フィナンシェとミルクティー",
    mixedTea: "紅茶とミルクティー: 共有のステーション",
    gingerBlackTea: "ジンジャー紅茶: 鍋の用意から提供まで",
    gingerMilkTea: "ジンジャーミルクティー: 鍋の用意から提供まで",
  },
});

function text(): (typeof MESSAGES)["en"] {
  return MESSAGES[portalLanguage()];
}

/** A file contains either the shared definition or the host's saved reply. */
export async function readOvenRunFile(
  file: File,
): Promise<Result<OvenRunSource, string>> {
  if (file.size > MAX_DOCUMENT_BYTES + MAX_REFERENCED_BYTES * 2)
    return err(text().tooLarge);
  if (file.size > MAX_DOCUMENT_BYTES) {
    try {
      const saved = await readSavedRunFile(file);
      return readOvenSave(saved.raw, saved.artifacts);
    } catch (error) {
      return err(error instanceof Error ? error.message : text().unreadable);
    }
  }
  const raw = parseJsonOrNull(await file.text());
  if (isRecord(raw) && raw.kind === "cafe-shift-recipe")
    return prepareNativeRecipe({ kind: "cafe-shift", input: raw.recipe });
  if (isRecord(raw) && raw.kind === "espresso-recipe")
    return prepareNativeRecipe({ kind: "espresso", input: raw.recipe });
  if (isRecord(raw) && raw.kind === "pour-over-recipe")
    return preparePourOverRecipe(raw.recipe);
  if (isRecord(raw) && raw.kind === "gantry-bake-recipe")
    return prepareGantryBakeRecipe(raw.recipe);
  if (isRecord(raw) && raw.kind === "two-arm-bake-recipe")
    return prepareTwoArmBakeRecipe(raw.recipe);
  if (isRecord(raw) && raw.kind === "loose-tin-recipe")
    return prepareLooseTinRecipe(raw.recipe);
  if (isRecord(raw) && raw.kind === "financier-native-recipe")
    return prepareNativeRecipe({ kind: "financier", input: raw.recipe });
  if (isRecord(raw) && raw.kind === "financier-recipe")
    return raw.coldHandling === "fairino-fr10"
      ? prepareNativeRecipe({ kind: "financier", input: raw.recipe })
      : prepareFinancierRecipe(raw.recipe);
  if (isRecord(raw) && raw.kind === "black-sesame-native-recipe")
    return prepareNativeRecipe({ kind: "black-sesame", input: raw.recipe });
  if (isRecord(raw) && raw.kind === "black-sesame-recipe")
    return raw.coldHandling === "fairino-fr10"
      ? prepareNativeRecipe({ kind: "black-sesame", input: raw.recipe })
      : prepareBlackSesameRecipe(raw.recipe);
  if (isRecord(raw) && raw.kind === "ginger-black-tea-native-recipe")
    return prepareNativeRecipe({ kind: "ginger-black-tea", input: raw.recipe });
  if (isRecord(raw) && raw.kind === "ginger-black-tea-recipe")
    return raw.panStaging === "fairino-fr10"
      ? prepareNativeRecipe({ kind: "ginger-black-tea", input: raw.recipe })
      : prepareGingerBlackTeaRecipe(raw.recipe);
  if (isRecord(raw) && raw.kind === "ginger-milk-tea-recipe")
    return prepareNativeRecipe({
      kind: "ginger-milk-tea",
      input: raw.recipe,
    });
  if (isRecord(raw) && raw.kind === "mixed-tea-recipe")
    return prepareNativeRecipe({ kind: "mixed-tea", input: raw.recipe });
  if (isRecord(raw) && raw.kind === "bakery-shift-recipe")
    return prepareNativeRecipe({ kind: "bakery-shift", input: raw.recipe });
  const definition = parseProductionScenario(raw);
  if (definition?.route === "oven-rack")
    return prepareOvenDefinition(definition);
  return readOvenSave(raw, new Map());
}

export async function prepareNativeRecipe(
  recipe: NativeRecipeInput,
): Promise<Result<Variant<OvenRunSource, "native-recipe">, string>> {
  const opened = await openExecutionWorker();
  if (!opened.ok) return err(text().cannotPrepare(opened.error.code));
  const worker = opened.value;
  try {
    if (recipe.kind === "financier" || recipe.kind === "black-sesame") {
      const reply = await worker.request({
        kind: "define",
        cell:
          recipe.kind === "financier"
            ? "financier-cold-cell"
            : "sesame-cold-cell",
        fixture: "rack",
        robot: "fairino-fr10",
      });
      const cell =
        isRecord(reply) && reply.kind === "defined"
          ? parsePersistentCell(reply.definition)
          : null;
      if (cell === null || cell.fixture !== "persistent-rack/1")
        return err("The prepared cold rack cell is invalid.");
      const compiled =
        recipe.kind === "financier"
          ? await compileFinancierRecipe(recipe.input, cell)
          : await compileBlackSesameRecipe(recipe.input, cell);
      if (!compiled.ok) return err(text().cannotPrepare(compiled.error.code));
      return ok({
        kind: "native-recipe",
        name:
          recipe.kind === "financier"
            ? text().financierCold
            : text().sesameCold,
        scenario: compiled.value,
        cell,
      });
    }
    const cafe =
      recipe.kind === "cafe-shift" ? parseCafeShiftRecipe(recipe.input) : null;
    const espresso =
      cafe?.espresso ??
      (recipe.kind === "espresso" ? parseEspressoRecipe(recipe.input) : null);
    const reply = await worker.request({
      kind: "define",
      cell: espresso !== null ? "espresso-cell" : "tea-pan-cell",
      fixture: espresso !== null ? "espresso" : "pan-staging",
      ...(espresso === null
        ? { robot: "fairino-fr10" }
        : { appliance: espresso.appliance }),
    });
    const cell =
      isRecord(reply) && reply.kind === "defined"
        ? parsePersistentCell(reply.definition)
        : null;
    if (recipe.kind === "espresso" || recipe.kind === "cafe-shift") {
      if (
        espresso === null ||
        cell === null ||
        cell.fixture !== "persistent-espresso/1" ||
        cell.appliance !== espresso.appliance
      )
        return err("The espresso cell is invalid.");
      const native = parseNativeCell(cell);
      if (!native.ok) return err(native.error);
      try {
        return ok({
          kind: "native-recipe",
          name: `${cafe === null ? text().espresso : text().cafeShift} · ${cell.appliance === "linea" ? "Linea Classic S" : "Eagle One"}`,
          scenario:
            cafe === null
              ? await compileEspresso(espresso, native.value)
              : await compileCafeShift(cafe, native.value),
          cell,
        });
      } catch (error) {
        return err(
          error instanceof Error ? error.message : text().invalidEspresso,
        );
      }
    }
    if (cell === null || cell.fixture !== "persistent-pan-staging/1")
      return err("The prepared pan cell is invalid.");
    const prepared = await compileNativeRecipe(recipe, cell);
    if (!prepared.ok) return prepared;
    return ok({
      kind: "native-recipe",
      name: prepared.value.name,
      scenario: prepared.value.scenario,
      cell,
    });
  } finally {
    worker.terminate();
  }
}

/** One brew on a prepared FR10 pour-over station, defined by this runtime. */
export async function preparePourOverRecipe(
  input: unknown,
): Promise<Result<Variant<OvenRunSource, "native-recipe">, string>> {
  let recipe;
  try {
    recipe = parsePourOverRecipe(input);
  } catch (error) {
    return err(error instanceof Error ? error.message : text().invalidPourOver);
  }
  const opened = await openExecutionWorker();
  if (!opened.ok) return err(text().cannotPrepare(opened.error.code));
  const worker = opened.value;
  try {
    const reply = await worker.request({
      kind: "define",
      cell: "pour-over-cell",
      fixture: "pour-over",
      station: {
        kettleWaterG: recipe.kettleWaterG,
        drainage: recipe.drainage,
        fault: recipe.fault,
      },
    });
    const cell =
      isRecord(reply) && reply.kind === "defined"
        ? parsePersistentCell(reply.definition)
        : null;
    if (cell === null || cell.fixture !== "persistent-pour-over/1")
      return err("The pour-over station is invalid.");
    const native = parseNativeCell(cell);
    if (!native.ok) return err(native.error);
    return ok({
      kind: "native-recipe",
      name: text().pourOver(
        recipe.kettleWaterG,
        recipe.drainage === "reduced",
        recipe.fault === "lost-grip",
      ),
      scenario: await compilePourOver(recipe, native.value),
      cell,
    });
  } catch (error) {
    return err(error instanceof Error ? error.message : text().invalidPourOver);
  } finally {
    worker.terminate();
  }
}

/** One ceiling gantry bake cycle on a prepared FR10 overhead-rail cell. */
export async function prepareGantryBakeRecipe(
  input: unknown,
): Promise<Result<Variant<OvenRunSource, "native-recipe">, string>> {
  let recipe;
  try {
    recipe = parseGantryBakeRecipe(input);
  } catch (error) {
    return err(
      error instanceof Error ? error.message : "Invalid ceiling gantry recipe.",
    );
  }
  const opened = await openExecutionWorker();
  if (!opened.ok)
    return err(`Cannot prepare this recipe: ${opened.error.code}.`);
  const worker = opened.value;
  try {
    const reply = await worker.request({
      kind: "define",
      cell: "gantry-cell",
      fixture: "gantry",
      station: {
        mount: recipe.mount,
        mode: recipe.mode,
        fault: recipe.fault,
        trayCount: recipe.trayCount,
      },
    });
    const cell =
      isRecord(reply) && reply.kind === "defined"
        ? parsePersistentCell(reply.definition)
        : null;
    if (cell === null || cell.fixture !== "persistent-gantry-bake/1")
      return err("The ceiling gantry station is invalid.");
    const native = parseNativeCell(cell);
    if (!native.ok) return err(native.error);
    const mountTag = recipe.mount === "option-a1" ? "Option A1" : "Option A2";
    const modeTag =
      recipe.mode === "full-bake-cycle"
        ? "Full bake"
        : recipe.mode === "load-oven"
          ? "Load oven"
          : "Unload to rack";
    const batchTag =
      recipe.trayCount === 1
        ? ""
        : recipe.trayCount === 4
          ? " · 4-tray shift"
          : ` · ${recipe.trayCount} trays`;
    const faultTag = recipe.fault === "none" ? "" : ` · ${recipe.fault}`;
    return ok({
      kind: "native-recipe",
      name: `Ceiling gantry · ${mountTag} · ${modeTag}${batchTag}${faultTag}`,
      scenario: await compileGantryBake(recipe, native.value),
      cell,
    });
  } catch (error) {
    return err(
      error instanceof Error ? error.message : "Invalid ceiling gantry recipe.",
    );
  } finally {
    worker.terminate();
  }
}

export async function prepareTwoArmBakeRecipe(
  input: unknown,
): Promise<Result<Variant<OvenRunSource, "native-recipe">, string>> {
  const opened = await openExecutionWorker();
  if (!opened.ok) return err(text().cannotPrepare(opened.error.code));
  const worker = opened.value;
  try {
    const recipe = parseTwoArmBakeRecipe(input);
    const reply = await worker.request({
      kind: "define",
      cell: "two-arm-bake-cell",
      fixture: "two-arm",
      station: { mode: recipe.mode },
    });
    const cell =
      isRecord(reply) && reply.kind === "defined"
        ? parsePersistentCell(reply.definition)
        : null;
    if (
      !isRecord(reply) ||
      reply.kind !== "defined" ||
      cell === null ||
      cell.fixture !== "persistent-two-arm-bake/1"
    )
      return err("The prepared two-arm cell is invalid.");
    const native = parseNativeCell(reply.definition);
    if (!native.ok) return err(native.error);
    const modeTag =
      recipe.mode === "overlapped"
        ? "Overlapped swap"
        : recipe.mode === "sequential"
          ? "Sequential baseline"
          : "Interlock off (conflict)";
    return ok({
      kind: "native-recipe",
      name: `Two-arm MBCO-4ME cell · ${modeTag}`,
      scenario: await compileTwoArmBake(recipe, native.value),
      cell,
    });
  } catch (error) {
    return err(
      error instanceof Error ? error.message : "Invalid two-arm bake recipe.",
    );
  } finally {
    worker.terminate();
  }
}

export async function prepareLooseTinRecipe(
  input: unknown,
): Promise<Result<Variant<OvenRunSource, "native-recipe">, string>> {
  const opened = await openExecutionWorker();
  if (!opened.ok) return err(text().cannotPrepare(opened.error.code));
  const worker = opened.value;
  try {
    const recipe = parseLooseTinRecipe(input);
    const reply = await worker.request({
      kind: "define",
      cell: "loose-tin-cell",
      fixture: "loose-tin",
      robot: recipe.robot,
      station: {
        regime: recipe.regime,
        tinFriction: recipe.tinFriction,
        speedScale: recipe.speedScale,
      },
    });
    const cell =
      isRecord(reply) && reply.kind === "defined"
        ? parsePersistentCell(reply.definition)
        : null;
    if (
      !isRecord(reply) ||
      reply.kind !== "defined" ||
      cell === null ||
      cell.fixture !== "persistent-loose-tin/1"
    )
      return err("The prepared loose-tin cell is invalid.");
    const native = parseNativeCell(reply.definition);
    if (!native.ok) return err(native.error);
    const robotTag =
      recipe.robot === "fairino-fr10"
        ? "FR10"
        : recipe.robot === "universal-robots-ur5e"
          ? "UR5e"
          : "CRX-10iA/L";
    const regimeTag =
      recipe.regime === "financier" ? "8× financier tins" : "8× tall moulds";
    return ok({
      kind: "native-recipe",
      name: `Loose-tin limits · ${robotTag} · ${regimeTag} · μ=${recipe.tinFriction.toFixed(2)} · ${recipe.speedScale.toFixed(1)}×`,
      scenario: await compileLooseTin(recipe, native.value),
      cell,
    });
  } catch (error) {
    return err(
      error instanceof Error ? error.message : "Invalid loose-tin recipe.",
    );
  } finally {
    worker.terminate();
  }
}

type NativeRecipeInput =
  | Readonly<{ kind: "financier"; input: unknown }>
  | Readonly<{ kind: "black-sesame"; input: unknown }>
  | Readonly<{ kind: "espresso"; input: unknown }>
  | Readonly<{ kind: "cafe-shift"; input: unknown }>
  | Readonly<{
      kind:
        "ginger-black-tea" | "ginger-milk-tea" | "mixed-tea" | "bakery-shift";
      input: unknown;
    }>;
async function compileNativeRecipe(
  recipe: Exclude<
    NativeRecipeInput,
    { kind: "financier" | "black-sesame" | "espresso" | "cafe-shift" }
  >,
  cell: PersistentPanCell,
): Promise<
  Result<Readonly<{ name: string; scenario: CompiledScenario }>, string>
> {
  let name: string;
  let compiled: Result<CompiledScenario, Readonly<{ code: string }>>;
  switch (recipe.kind) {
    case "bakery-shift":
      name =
        isRecord(recipe.input) && recipe.input.kind === "six-hour-shift"
          ? text().sixHourShift
          : isRecord(recipe.input) && "sesameBatches" in recipe.input
            ? text().morningShift
            : text().bakeryShift;
      compiled = await compileBakeryShift(recipe.input, cell);
      break;
    case "mixed-tea":
      name = text().mixedTea;
      compiled = await compileMixedTeaRecipe(recipe.input, cell);
      break;
    case "ginger-black-tea":
      name = text().gingerBlackTea;
      compiled = await compileGingerBlackTeaRecipe(recipe.input, cell);
      break;
    case "ginger-milk-tea":
      name = text().gingerMilkTea;
      compiled = await compileGingerMilkTeaRecipe(recipe.input, cell);
      break;
    default:
      return assertNever(recipe.kind);
  }
  if (!compiled.ok) return err(text().cannotPrepare(compiled.error.code));
  return ok({ name, scenario: compiled.value });
}
