import React, { useEffect, useState } from "react";
import type { TwoArmStation } from "@kiji-kinetics/bakery-model/bakery-cell-definition";
import type { OvenRunSource } from "@kiji-kinetics/production-simulation/runs/oven-run-file";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { preloadRobotVisual } from "../../scene/robot-visual";
import { prepareTwoArmBakeRecipe } from "../oven-recipe-file";
import {
  RecipeAuthorForm,
  RecipeChoice,
  useRecipePrepare,
  type AuthorText,
} from "../shared/recipe-form";

type Props = Readonly<{ prepared(source: OvenRunSource): void }>;

const MESSAGES = defineMessages({
  en: {
    frame: {
      label: "Two-arm oven cell (MBCO-4ME)",
      notes: [
        "Two 6-DOF FAIRINO FR10 arms (Loader on Cold Table, Unloader on Cooling Rack) share one Maruzen MBCO-4ME oven and two independent 400 × 300 mm trays in one MuJoCo 4.0.0 collision space.",
        "Compare the pipelined oven-mouth interlock swap (~29.6 s) against the sequential baseline (~46.7 s) and the interlock-off negative collision control.",
      ],
      prepare: "Prepare two-arm cell",
    } as AuthorText,
    modeLabel: "Interlock mode ",
    modes: {
      overlapped: "Overlapped pipelined swap (~29.6 s · saves ~17 s)",
      sequential: "Sequential baseline (~46.7 s · unload then load)",
      conflict: "Interlock off (negative control · detects collision)",
    },
    preparing: "Preparing the coupled two-arm MuJoCo cell…",
  },
  ja: {
    frame: {
      label: "2台連動オーブンセル (MBCO-4ME)",
      notes: [
        "2台の FAIRINO FR10（投入側・取出側）が1台のマルゼン MBCO-4ME オーブンと独立した天板2枚を1つの MuJoCo 4.0.0 衝突空間で共有します。",
        "並行スワップ（約 29.6 秒）、逐次ベースライン（約 46.7 秒）、インターロック無効の衝突検知対照を比較します。",
      ],
      prepare: "2台連動セルを準備",
    },
    modeLabel: "インターロック ",
    modes: {
      overlapped: "並行スワップ（約 29.6 秒 · 約 17 秒短縮）",
      sequential: "逐次ベースライン（約 46.7 秒 · 取出後に投入）",
      conflict: "インターロック無効（衝突検知の陰性対照）",
    },
    preparing: "2台連動の MuJoCo セルを準備しています…",
  },
});

export function TwoArmRecipeAuthor(props: Props): React.ReactNode {
  const m = useMessages(MESSAGES);
  const [mode, setMode] = useState<TwoArmStation["mode"]>("overlapped");
  useEffect(() => {
    preloadRobotVisual("fairino-fr10");
  }, []);
  const { busy, notice, submit } = useRecipePrepare(
    m.preparing,
    props.prepared,
    () => prepareTwoArmBakeRecipe({ revision: 1, mode }),
  );

  return (
    <RecipeAuthorForm
      text={m.frame}
      fieldset
      busy={busy}
      notice={notice}
      submit={submit}
    >
      <RecipeChoice
        label={m.modeLabel}
        items={[
          { value: "overlapped", label: m.modes.overlapped },
          { value: "sequential", label: m.modes.sequential },
          { value: "conflict", label: m.modes.conflict },
        ]}
        value={mode}
        choose={(value) => {
          if (
            value === "overlapped" ||
            value === "sequential" ||
            value === "conflict"
          )
            setMode(value);
        }}
      />
    </RecipeAuthorForm>
  );
}
