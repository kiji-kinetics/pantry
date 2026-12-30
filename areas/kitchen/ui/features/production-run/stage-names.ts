import { portalLanguage } from "@kiji-kinetics/ui/language-state";

export type StageNames = Readonly<Record<string, string>>;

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
