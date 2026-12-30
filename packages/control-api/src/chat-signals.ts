import { isRecord } from "@kiji-kinetics/std";

export const CHAT_SIGNAL = "chat_changed";

export const SURFACE_EFFECT_SIGNAL = "surface_effect";

export type ChatSignal = Readonly<{
  kind: typeof CHAT_SIGNAL | typeof SURFACE_EFFECT_SIGNAL;
}>;

export function parseChatSignal(raw: unknown): ChatSignal | null {
  let value: unknown;
  try {
    value = typeof raw === "string" ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
  if (!isRecord(value)) return null;
  if (value.kind === CHAT_SIGNAL) return { kind: CHAT_SIGNAL };
  if (value.kind === SURFACE_EFFECT_SIGNAL)
    return { kind: SURFACE_EFFECT_SIGNAL };
  return null;
}
