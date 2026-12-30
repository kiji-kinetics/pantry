export type PreparedEffect = Readonly<{ kind: string }>;

export type UncheckedEffect<Result = unknown> = Readonly<{
  kind: "none";
  run: () => Promise<Result>;
}>;

export function uncheckedEffect<Result>(
  run: () => Promise<Result>,
): UncheckedEffect<Result> {
  return { kind: "none", run };
}

export const STORED_ACCESS_ENDED_NOTE =
  " A result of kind stored_access_ended means that the edit is saved but your access ended while it saved: tell the person, and do not read the draft again.";

export type EffectSettle = (effect: PreparedEffect) => Promise<unknown>;

export const settleWithoutSession: EffectSettle = (effect) => {
  if (effect.kind !== "none") {
    throw new Error("A tool effect with an exit check needs a Session");
  }
  return (effect as UncheckedEffect).run();
};
