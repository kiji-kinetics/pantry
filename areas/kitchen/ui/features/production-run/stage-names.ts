import { portalLanguage } from "@kiji-kinetics/ui/language-state";

/** The Japanese name of each stage of one recipe, by the stage's id. */
export type StageNames = Readonly<Record<string, string>>;

/**
 * The stages of a run in the Portal's language (Plan 101). The model names
 * each stage in English, as "1 · Name"; the number stays and the name comes
 * from `names`. A stage that `names` lacks keeps the model's name.
 */
export function namedStages<
  Stage extends Readonly<{ id: string; label: string }>,
>(stages: readonly Stage[], names: StageNames): readonly Stage[] {
  if (portalLanguage() === "en") return stages;
  return stages.map((stage) => {
    const name = names[stage.id];
    if (name === undefined) return stage;
    const number = /^(\d+) · /u.exec(stage.label)?.[1];
    return {
      ...stage,
      label: number === undefined ? name : `${number} · ${name}`,
    };
  });
}
