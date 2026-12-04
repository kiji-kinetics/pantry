import React, { useEffect, useRef, useState } from "react";
import type { GantryStation } from "@kiji-kinetics/bakery-model/bakery-physics";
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
        "Inverted FAIRINO FR10 on an overhead X-rail transfers 400 × 300 mm baking trays between the prep cradle, Maruzen MBCO-4ME Oven Rail #2, and Cooling Speed Rack Slot #7.",
        "Runs live 500 Hz MuJoCo 4.0.0 physics in WebAssembly with freejoint tray dynamics, door interlocks, and post-release settled receipts.",
      ],
      prepare: "Prepare ceiling gantry",
    } as AuthorText,
    mountLabel: "Ceiling mount ",
    modeLabel: "Operation ",
    mounts: {
      a1: "Option A1 · Direct ceiling rail (0 pillars)",
      a2: "Option A2 · Hidden rear-wall C-frame (lease fallback)",
    },
    modes: {
      full: "Full bake cycle (Prep → Oven Rail #2 → Bake → Cooling Rack #7)",
      load: "Load oven only (Prep table → Oven Rail #2)",
      unload: "Unload to cooling rack (Oven Rail #2 → Rack Slot #7)",
    },
    faults: {
      none: "Nominal bake (verify settled receipts)",
      closedDoor: "Closed oven door (safety interlock check)",
      blockedRack: "Blocked Cooling Rack Slot #7 (obstacle)",
      lostGrip: "Lost clamp grip during rail transit",
    },
    preparing: "Preparing the ceiling gantry MuJoCo cell…",
  },
  ja: {
    frame: {
      label: "天井ガントリー焼成",
      notes: [
        "天井 X レールの倒立型 FAIRINO FR10 が、400 × 300 mm の天板を準備台、マルゼン MBCO-4ME オーブン段2、冷却ラック7段の間で移載します。",
        "WebAssembly 上で 500 Hz の MuJoCo 4.0.0 物理を実行し、自由関節の天板挙動、扉インターロック、解放後の静定レシートを検証します。",
      ],
      prepare: "天井ガントリーを準備",
    },
    mountLabel: "天井マウント ",
    modeLabel: "運転モード ",
    mounts: {
      a1: "案 A1 · 天井直付けレール（支柱なし）",
      a2: "案 A2 · 背面壁 C フレーム（賃貸向け）",
    },
    modes: {
      full: "全工程サイクル（準備台 → オーブン段2 → 焼成 → 冷却ラック7段）",
      load: "オーブン投入のみ（準備台 → オーブン段2）",
      unload: "冷却ラックへ取出のみ（オーブン段2 → ラック7段）",
    },
    faults: {
      none: "通常焼成（静定レシートを検証）",
      closedDoor: "オーブン扉が閉じたまま（安全インターロック確認）",
      blockedRack: "冷却ラック7段に障害物あり",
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
  const [mode, setMode] = useState<GantryStation["mode"]>("full-bake-cycle");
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
        label={m.modeLabel}
        items={[
          { value: "full-bake-cycle", label: m.modes.full },
          { value: "load-oven", label: m.modes.load },
          { value: "unload-to-rack", label: m.modes.unload },
        ]}
        value={mode}
        choose={(value) => {
          if (
            value === "full-bake-cycle" ||
            value === "load-oven" ||
            value === "unload-to-rack"
          )
            setMode(value);
        }}
      />
      <RecipeChoice
        label={`${words.processCheck} `}
        items={[
          { value: "none", label: m.faults.none },
          { value: "closed-door", label: m.faults.closedDoor },
          { value: "blocked-rack", label: m.faults.blockedRack },
          { value: "lost-grip", label: m.faults.lostGrip },
        ]}
        value={fault}
        choose={(value) => {
          if (
            value === "none" ||
            value === "closed-door" ||
            value === "blocked-rack" ||
            value === "lost-grip"
          )
            setFault(value);
        }}
      />
    </RecipeAuthorForm>
  );
}
