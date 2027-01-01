import { isRecord } from "@kiji-kinetics/std";

export const CHAT_SIGNAL = "chat_changed";

export const SURFACE_EFFECT_SIGNAL = "surface_effect";

export const PREFERENCES_SIGNAL = "preferences_changed";

const SIGNAL_KINDS = [
  CHAT_SIGNAL,
  SURFACE_EFFECT_SIGNAL,
  PREFERENCES_SIGNAL,
] as const;

export type ChatSignal = Readonly<{ kind: (typeof SIGNAL_KINDS)[number] }>;

export function parseChatSignal(raw: unknown): ChatSignal | null {
  let value: unknown;
  try {
    value = typeof raw === "string" ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
  if (!isRecord(value)) return null;
  const kind = SIGNAL_KINDS.find((known) => known === value.kind);
  return kind === undefined ? null : { kind };
}
