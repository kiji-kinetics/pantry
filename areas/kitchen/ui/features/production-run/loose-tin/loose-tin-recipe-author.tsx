import React, { useEffect, useState } from "react";
import type { LooseTinStation } from "@kiji-kinetics/bakery-model/bakery-cell-definition";
import type { LooseTinRobot } from "@kiji-kinetics/production-simulation/recipes/bakery/loose-tin";
import type { OvenRunSource } from "@kiji-kinetics/production-simulation/runs/oven-run-file";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { preloadRobotVisual } from "../../scene/robot-visual";
import { prepareLooseTinRecipe } from "../oven-recipe-file";
import {
  RecipeAuthorForm,
  RecipeChoice,
  useRecipePrepare,
  type AuthorText,
} from "../shared/recipe-form";
import { SPANNER_ROBOT_ITEMS } from "../spanner-oven-cobot";

type Props = Readonly<{ prepared(source: OvenRunSource): void }>;

const MESSAGES = defineMessages({
  en: {
    frame: {
      label: "Loose-tin payload limits (MBCO-4ME)",
      notes: [
        "Replaces the rigid tray mass block with 8 independent free-joint tins (125 g each = 1.0 kg) resting on the 400 × 300 mm stainless steel tray deck.",
        "Sweep robot, tin geometry, deck friction μ, and speed scale (1.0×–4.0×) to observe real sliding, rim collisions, and tipping limits in browser MuJoCo 4.0.0.",
      ],
      prepare: "Prepare loose-tin study",
    } as AuthorText,
    robotLabel: "Cobot arm ",
    regimeLabel: "Tin geometry ",
    frictionLabel: "Deck friction μ ",
    speedLabel: "Carry speed ",
    regimes: {
      financier: "Financier tins · 76 × 48 × 22 mm (slide-governed)",
      tallMould: "Tall moulds · Ø36 × 48 mm (slide + tip-governed)",
    },
    frictions: [
      { value: "0.15", label: "μ = 0.15 · slick oiled stainless" },
      { value: "0.2", label: "μ = 0.20 · clean stainless steel" },
      { value: "0.25", label: "μ = 0.25 · nominal steel deck" },
      { value: "0.35", label: "μ = 0.35 · brushed steel" },
      { value: "0.45", label: "μ = 0.45 · silicone baking mat" },
    ],
    speeds: [
      { value: "1", label: "1.0× · production nominal (safe carry)" },
      { value: "1.5", label: "1.5× · brisk carry" },
      { value: "2", label: "2.0× · fast carry" },
      { value: "2.5", label: "2.5× · aggressive carry" },
      { value: "3", label: "3.0× · stress test (slip & tip onset)" },
      { value: "4", label: "4.0× · extreme stress" },
    ],
    preparing: "Preparing the loose-tin MuJoCo cell…",
  },
  ja: {
    frame: {
      label: "自由焼き型の搬送限界 (MBCO-4ME)",
      notes: [
        "固定の生地ブロックの代わりに、8個の独立した自由関節の焼き型（各 125 g、計 1.0 kg）を 400 × 300 mm のステンレス天板に載せて搬送します。",
        "ロボット、焼き型形状、摩擦係数 μ、搬送倍速（1.0×〜4.0×）を切り替えて、滑り・縁衝突・転倒の限界をブラウザーの MuJoCo 4.0.0 で検証します。",
      ],
      prepare: "自由焼き型の検証を準備",
    },
    robotLabel: "協働ロボット ",
    regimeLabel: "焼き型の形状 ",
    frictionLabel: "天板の摩擦係数 μ ",
    speedLabel: "搬送速度 ",
    regimes: {
      financier: "フィナンシェ型 · 76 × 48 × 22 mm（滑り支配）",
      tallMould: "背高モールド · Ø36 × 48 mm（滑り＋転倒支配）",
    },
    frictions: [
      { value: "0.15", label: "μ = 0.15 · 油膜のあるステンレス" },
      { value: "0.2", label: "μ = 0.20 · 清浄ステンレス" },
      { value: "0.25", label: "μ = 0.25 · 標準ステンレス天板" },
      { value: "0.35", label: "μ = 0.35 · ヘアライン仕上げ" },
      { value: "0.45", label: "μ = 0.45 · シリコンマット" },
    ],
    speeds: [
      { value: "1", label: "1.0× · 本番標準（安全搬送）" },
      { value: "1.5", label: "1.5× · やや高速" },
      { value: "2", label: "2.0× · 高速" },
      { value: "2.5", label: "2.5× · 高加速度" },
      { value: "3", label: "3.0× · ストレステスト（滑り・転倒発生）" },
      { value: "4", label: "4.0× · 極限ストレス" },
    ],
    preparing: "自由焼き型の MuJoCo セルを準備しています…",
  },
});

export function LooseTinRecipeAuthor(props: Props): React.ReactNode {
  const m = useMessages(MESSAGES);
  const [robot, setRobot] = useState<LooseTinRobot>("fairino-fr10");
  const [regime, setRegime] = useState<LooseTinStation["regime"]>("financier");
  const [tinFriction, setTinFriction] = useState<number>(0.25);
  const [speedScale, setSpeedScale] = useState<number>(1);
  useEffect(() => {
    preloadRobotVisual(robot);
  }, [robot]);
  const { busy, notice, submit } = useRecipePrepare(
    m.preparing,
    props.prepared,
    () =>
      prepareLooseTinRecipe({
        revision: 1,
        robot,
        regime,
        tinFriction,
        speedScale,
      }),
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
        label={m.robotLabel}
        items={SPANNER_ROBOT_ITEMS}
        value={robot}
        choose={(value) => {
          if (
            value === "fairino-fr10" ||
            value === "universal-robots-ur5e" ||
            value === "fanuc-crx10ial"
          )
            setRobot(value);
        }}
      />
      <RecipeChoice
        label={m.regimeLabel}
        items={[
          { value: "financier", label: m.regimes.financier },
          { value: "tall-mould", label: m.regimes.tallMould },
        ]}
        value={regime}
        choose={(value) => {
          if (value === "financier" || value === "tall-mould") setRegime(value);
        }}
      />
      <RecipeChoice
        label={m.frictionLabel}
        triggerLabel={m.frictionLabel.trim()}
        items={m.frictions}
        value={String(tinFriction)}
        choose={(value) => {
          const parsed = Number(value);
          if (Number.isFinite(parsed) && parsed >= 0.1 && parsed <= 0.6)
            setTinFriction(parsed);
        }}
      />
      <RecipeChoice
        label={m.speedLabel}
        triggerLabel={m.speedLabel.trim()}
        items={m.speeds}
        value={String(speedScale)}
        choose={(value) => {
          const parsed = Number(value);
          if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 4)
            setSpeedScale(parsed);
        }}
      />
    </RecipeAuthorForm>
  );
}
