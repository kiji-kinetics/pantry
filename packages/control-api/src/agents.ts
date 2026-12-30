export type CodexAllowance =
  | ({ readonly kind: "not_reported" } & NoAllowanceFigures)
  | {
      readonly kind: "available";
      readonly usedPercent: number;
      readonly resetsAt: number | null;
      readonly windowMinutes: number | null;
      readonly secondaryUsedPercent: number | null;
      readonly secondaryResetsAt: number | null;
      readonly secondaryWindowMinutes: number | null;
      readonly credits: "available" | "exhausted";
    };

type NoAllowanceFigures = {
  readonly credits?: never;
  readonly usedPercent?: never;
  readonly resetsAt?: never;
  readonly windowMinutes?: never;
  readonly secondaryUsedPercent?: never;
  readonly secondaryResetsAt?: never;
  readonly secondaryWindowMinutes?: never;
};

export type AgentSkillRef = {
  readonly skillId: string;
  readonly revision: number;
};

export type CuePresetId =
  "observe_commerce" | "commerce_operator" | "proactive_triage";
