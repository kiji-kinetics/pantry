import React, { useEffect, useRef, useState } from "react";
import type { GantryStation } from "@kiji-kinetics/bakery-model/bakery-cell-definition";
import type { OvenRunSource } from "@kiji-kinetics/production-simulation/runs/oven-run-file";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { prepareGantryBakeRecipe } from "../oven-recipe-file";
import { RECIPE_VIEW_WORDS } from "../recipe-view-words";
import {
  RecipeAuthorForm,
  RecipeChoice,
  type AuthorText,
} from "../shared/recipe-form";

type Props = Readonly<{ prepared(source: OvenRunSource): void }>;

const MESSAGES = defineMessages({
  en: {
    frame: {
      label: "Ceiling gantry bake",
      notes: [
        "Inverted FAIRINO FR10 on an overhead X-rail transfers 1–4 baking trays (400 × 300 mm) between the prep cradle, Maruzen MBCO-4ME Oven Rails #1–#4, and Cooling Speed Rack Slots #5–#8.",
        "Runs live 500 Hz MuJoCo 4.0.0 physics in WebAssembly with independent freejoint tray dynamics, door interlocks, and per-rail settled receipts.",
      ],
      prepare: "Prepare ceiling gantry",
    } as AuthorText,
    mountLabel: "Ceiling mount ",
    batchLabel: "Shift batch ",
    modeLabel: "Operation ",
    mounts: {
      a1: "Option A1 · Direct ceiling rail (0 pillars)",
      a2: "Option A2 · Hidden rear-wall C-frame (lease fallback)",
    },
    batches: {
      one: "1 tray · Oven Rail #2 → Cooling Rack Slot #7",
      two: "2 trays · Oven Rails #1–#2 → Rack Slots #5–#6",
      three: "3 trays · Oven Rails #1–#3 → Rack Slots #5–#7",
      four: "4-tray full oven shift · All 4 rails → Rack Slots #5–#8",
    },
    modes: {
      scheduled: "Production schedule · 15-minute bake",
      full: "Mechanical check · accelerated bake",
      load: "Load oven only (Prep table → Oven rails)",
      unload: "Unload to cooling rack (Oven rails → Cooling rack)",
    },
    faults: {
      none: "Nominal bake (verify all settled receipts)",
      closedDoor: "Closed oven door (safety interlock check)",
      blockedRack: "Blocked Cooling Rack slot (obstacle)",
      lostGrip: "Lost clamp grip during rail transit",
    },
    preparing: "Preparing the ceiling gantry MuJoCo cell…",
  },
  ja: {
    frame: {
      label: "天井ガントリー焼成",
      notes: [
        "天井 X レールの倒立型 FAIRINO FR10 が、1〜4枚の天板（400 × 300 mm）を準備台、マルゼン MBCO-4ME オーブン段1〜4、冷却ラック5〜8段の間で移載します。",
        "WebAssembly 上で 500 Hz の MuJoCo 4.0.0 物理を実行し、独立した自由関節の天板挙動、扉インターロック、各段の静定レシートを検証します。",
      ],
      prepare: "天井ガントリーを準備",
    },
    mountLabel: "天井マウント ",
    batchLabel: "焼成バッチ ",
    modeLabel: "運転モード ",
    mounts: {
      a1: "案 A1 · 天井直付けレール（支柱なし）",
      a2: "案 A2 · 背面壁 C フレーム（賃貸向け）",
    },
    batches: {
      one: "1枚 · オーブン段2 → 冷却ラック7段",
      two: "2枚 · オーブン段1〜2 → 冷却ラック5〜6段",
      three: "3枚 · オーブン段1〜3 → 冷却ラック5〜7段",
      four: "4枚フル焼成シフト · 全4段 → 冷却ラック5〜8段",
    },
    modes: {
      scheduled: "生産計画 · 15分焼成",
      full: "動作確認 · 焼成時間を短縮",
      load: "オーブン投入のみ（準備台 → オーブン各段）",
      unload: "冷却ラックへ取出のみ（オーブン各段 → 冷却ラック）",
    },
    faults: {
      none: "通常焼成（全静定レシートを検証）",
      closedDoor: "オーブン扉が閉じたまま（安全インターロック確認）",
      blockedRack: "冷却ラックの投入段に障害物あり",
      lostGrip: "レール搬送中にクランプの把持を喪失",
    },
    preparing: "天井ガントリーの MuJoCo セルを準備しています…",
  },
});

/** Configures a live Rust/WASM MuJoCo 4.0.0 ceiling gantry baking cell. */
export function GantryRecipeAuthor(props: Props): React.ReactNode {
  const m = useMessages(MESSAGES);
  const words = useMessages(RECIPE_VIEW_WORDS);
  const [mount, setMount] = useState<GantryStation["mount"]>("option-a1");
  const [trayCount, setTrayCount] = useState<GantryStation["trayCount"]>(1);
  const [mode, setMode] = useState<GantryStation["mode"] | "scheduled-bake">(
    "scheduled-bake",
  );
  const [fault, setFault] = useState<GantryStation["fault"]>("none");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const active = useRef(true);

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  async function onSubmit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setNotice(m.preparing);
    const result = await prepareGantryBakeRecipe({
      revision: 1,
      mount,
      mode,
      fault,
      trayCount,
    });
    if (!active.current) return;
    setBusy(false);
    setNotice(result.ok ? "" : result.error);
    if (result.ok) props.prepared(result.value);
  }

  return (
    <RecipeAuthorForm
      text={m.frame}
      fieldset
      busy={busy}
      notice={notice}
      submit={onSubmit}
    >
      <RecipeChoice
        label={m.mountLabel}
        items={[
          { value: "option-a1", label: m.mounts.a1 },
          { value: "option-a2", label: m.mounts.a2 },
        ]}
        value={mount}
        choose={(value) => {
          if (value === "option-a1" || value === "option-a2") setMount(value);
        }}
      />
      <RecipeChoice
        label={m.batchLabel}
        items={[
          { value: "1", label: m.batches.one },
          { value: "2", label: m.batches.two },
          { value: "3", label: m.batches.three },
          { value: "4", label: m.batches.four },
        ]}
        value={String(trayCount)}
        choose={(value) => {
          if (value === "1") setTrayCount(1);
          else if (value === "2") setTrayCount(2);
          else if (value === "3") setTrayCount(3);
          else if (value === "4") setTrayCount(4);
        }}
      />
      <RecipeChoice
        label={m.modeLabel}
        items={[
          { value: "scheduled-bake", label: m.modes.scheduled },
          { value: "full-bake-cycle", label: m.modes.full },
          { value: "load-oven", label: m.modes.load },
          { value: "unload-to-rack", label: m.modes.unload },
        ]}
        value={mode}
        choose={(value) => {
          if (
            value === "scheduled-bake" ||
            value === "full-bake-cycle" ||
            value === "load-oven" ||
            value === "unload-to-rack"
          ) {
            setMode(value);
            if (
              value === "scheduled-bake" ||
              (value === "load-oven" && fault === "blocked-rack")
            )
              setFault("none");
          }
        }}
      />
      {mode !== "scheduled-bake" && (
        <RecipeChoice
          label={`${words.processCheck} `}
          items={[
            { value: "none", label: m.faults.none },
            { value: "closed-door", label: m.faults.closedDoor },
            ...(mode === "load-oven"
              ? []
              : [{ value: "blocked-rack", label: m.faults.blockedRack }]),
            { value: "lost-grip", label: m.faults.lostGrip },
          ]}
          value={fault}
          choose={(value) => {
            if (
              value === "none" ||
              value === "closed-door" ||
              (value === "blocked-rack" && mode !== "load-oven") ||
              value === "lost-grip"
            )
              setFault(value);
          }}
        />
      )}
    </RecipeAuthorForm>
  );
}
