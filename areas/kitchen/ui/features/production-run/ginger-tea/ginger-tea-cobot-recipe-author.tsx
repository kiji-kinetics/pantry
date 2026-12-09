import React from "react";
import {
  DEFAULT_GINGER_TEA_COBOT_RECIPE,
  type GingerTeaCheck,
  type GingerTeaCobotRecipeConfig,
  type GingerTeaHobModel,
  type GingerTeaLeaf,
} from "@kiji-kinetics/production-simulation/recipes/ginger-tea/model";
import {
  RecipeChoice,
  HobRecipeAuthorForm,
  RecipeNumber,
} from "../shared/recipe-form";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { RECIPE_VIEW_WORDS } from "../recipe-view-words";

type Props = Readonly<{
  prepared(recipe: GingerTeaCobotRecipeConfig): void;
  previewChanged?: (preview: Readonly<{ hob?: GingerTeaHobModel }>) => void;
}>;

const MESSAGES = defineMessages({
  en: {
    form: "Ginger tea 3D kinematic preview recipe",
    heading: "Two-Pan Ginger Milk Tea · FR10 3D Kinematic Preview & Service",
    intro: "Makes ginger milk tea finished at 78 °C in a second pan.",
    teas: {
      assam: "Assam leaf (180–240 s)",
      ctc: "Fine CTC tea (120–180 s)",
    },
    simmer: "Ginger simmer duration (s)",
    steep: "Tea steep / simmer duration (s)",
    dirtyPan: "Start with one dirty pan requiring sink wash before extraction",
    normalRun:
      "Normal run (FR10 pan-b staging + on-time straining + 2 cups served)",
    invalid:
      "Choose 360–480 s ginger simmer and 120–240 s tea extraction duration.",
    prepare: "Prepare Ginger Tea 3D station",
  },
  ja: {
    form: "ジンジャーティーの3D キネマティック予測のレシピ",
    heading:
      "2つの鍋のジンジャーミルクティー · FR10 3D キネマティック予測と提供",
    intro: "2つ目の鍋で 78 °C に仕上げるジンジャーミルクティーを作ります。",
    teas: {
      assam: "アッサムの茶葉（180〜240 秒）",
      ctc: "細かい CTC 茶葉（120〜180 秒）",
    },
    simmer: "しょうがを煮る時間（s）",
    steep: "紅茶を蒸らす・煮出す時間（s）",
    dirtyPan: "汚れた鍋が1つある状態で始め、抽出の前に洗い場で洗う",
    normalRun:
      "通常の実行（FR10 で鍋B の受け渡し + 時間どおりにこす + 2杯提供）",
    invalid:
      "しょうがを煮る時間は 360〜480 秒、紅茶の抽出時間は 120〜240 秒で選んでください。",
    prepare: "ジンジャーティーの3Dステーションを準備",
  },
});

export function GingerTeaCobotRecipeAuthor(props: Props): React.ReactNode {
  const [hob, setHob] = React.useState<GingerTeaHobModel>(
    DEFAULT_GINGER_TEA_COBOT_RECIPE.hob,
  );
  const [tea, setTea] = React.useState<GingerTeaLeaf>(
    DEFAULT_GINGER_TEA_COBOT_RECIPE.tea,
  );
  const [simmerSeconds, setSimmerSeconds] = React.useState(
    String(DEFAULT_GINGER_TEA_COBOT_RECIPE.simmerSeconds),
  );
  const [steepSeconds, setSteepSeconds] = React.useState(
    String(DEFAULT_GINGER_TEA_COBOT_RECIPE.steepSeconds),
  );
  const [initialDirtyPan, setInitialDirtyPan] = React.useState(
    DEFAULT_GINGER_TEA_COBOT_RECIPE.initialDirtyPan,
  );
  const [check, setCheck] = React.useState<GingerTeaCheck>(
    DEFAULT_GINGER_TEA_COBOT_RECIPE.check,
  );
  const [notice, setNotice] = React.useState("");

  function submit(event: React.FormEvent): void {
    event.preventDefault();
    const simmer = Number(simmerSeconds);
    const steep = Number(steepSeconds);
    if (
      !Number.isFinite(simmer) ||
      simmer < 360 ||
      simmer > 480 ||
      !Number.isFinite(steep) ||
      steep < 120 ||
      steep > 240
    ) {
      setNotice(MESSAGES[portalLanguage()].invalid);
      return;
    }
    props.prepared({
      mode: "two-pan-milk-tea",
      hob,
      tea,
      simmerSeconds: simmer,
      steepSeconds: steep,
      initialDirtyPan,
      check,
    });
  }

  const m = MESSAGES[portalLanguage()];
  const words = RECIPE_VIEW_WORDS[portalLanguage()];
  return (
    <HobRecipeAuthorForm
      text={{
        label: m.form,
        heading: m.heading,
        notes: [m.intro],
        prepare: m.prepare,
      }}
      notice={notice}
      submit={submit}
      hob={{
        value: hob,
        choose: setHob,
        previewChanged: props.previewChanged,
      }}
    >
      <RecipeChoice
        label={words.teaLeaf}
        items={[
          { value: "assam", label: m.teas.assam },
          { value: "ctc", label: m.teas.ctc },
        ]}
        value={tea}
        choose={(value) => {
          const nextTea: GingerTeaLeaf = value === "ctc" ? "ctc" : "assam";
          setTea(nextTea);
          setSteepSeconds(nextTea === "ctc" ? "120" : "180");
        }}
      />
      <RecipeNumber
        label={m.simmer}
        min={360}
        max={480}
        step={10}
        value={simmerSeconds}
        onChange={(e) => setSimmerSeconds(e.currentTarget.value)}
      />
      <RecipeNumber
        label={m.steep}
        min={120}
        max={240}
        step={10}
        value={steepSeconds}
        onChange={(e) => setSteepSeconds(e.currentTarget.value)}
      />
      <label className="checkbox-label">
        <input
          type="checkbox"
          checked={initialDirtyPan}
          onChange={(e) => setInitialDirtyPan(e.currentTarget.checked)}
        />
        {m.dirtyPan}
      </label>
      <RecipeChoice
        label={words.panStagingCheck}
        items={[
          { value: "none", label: m.normalRun },
          {
            value: "dropped-pan-recovery",
            label: words.droppedPanRecovery,
          },
          { value: "late-straining-hold", label: words.lateStrainingHold },
        ]}
        value={check}
        choose={(v) => {
          setCheck(
            v === "late-straining-hold" || v === "dropped-pan-recovery"
              ? v
              : "none",
          );
        }}
      />
    </HobRecipeAuthorForm>
  );
}
