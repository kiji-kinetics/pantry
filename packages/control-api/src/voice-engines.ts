import { versionIsAtLeast } from "@kiji-kinetics/std";
import type { Language } from "@kiji-kinetics/std/language";
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";

import type { ChatTranscriptionPath } from "./voice.ts";

export const voiceEngineIdSchema = Type.Union([
  Type.Literal("whisper-large-v3-turbo"),
  Type.Literal("qwen3-asr-1.7b"),
]);
export type VoiceEngineId = Static<typeof voiceEngineIdSchema>;

type VoiceEngineFacts = Readonly<{
  label: string;
  licence: string;
  hosts: readonly ChatTranscriptionPath[];
  macLanguages: readonly Language[];
  macDownloadBytes: number;
  macMemoryBytes: number;
  vocabulary: Readonly<{ terms: number; characters: number }>;
  macDeadline: Readonly<{ baseMs: number; perAudioSecondMs: number }>;
  heardAsStop: readonly string[];
}>;

export const VOICE_ENGINES = {
  "whisper-large-v3-turbo": {
    label: "Whisper large-v3-turbo",
    licence: "MIT",
    hosts: ["shop_mac", "workers_ai"],
    macLanguages: ["en", "ja"],
    macDownloadBytes: 1_613_977_880,
    macMemoryBytes: 2_480_000_000,
    vocabulary: { terms: 60, characters: 600 },
    macDeadline: { baseMs: 1000, perAudioSecondMs: 300 },
    heardAsStop: [
      "stock",
      "stopped",
      "pencil",
      "canceled",
      "cancelled",
      "cousel",
      "casual",
      "curso",
    ],
  },
  "qwen3-asr-1.7b": {
    label: "Qwen3-ASR 1.7B",
    licence: "Apache-2.0",
    hosts: ["shop_mac"],
    macLanguages: ["en"],
    macDownloadBytes: 4_080_707_826,
    macMemoryBytes: 4_980_000_000,
    vocabulary: { terms: 60, characters: 600 },
    macDeadline: { baseMs: 1000, perAudioSecondMs: 300 },
    heardAsStop: ["capsule", "candle", "kazil", "canzil", "castle"],
  },
} as const satisfies Readonly<Record<VoiceEngineId, VoiceEngineFacts>>;

export const DEFAULT_MAC_VOICE_ENGINE: VoiceEngineId = "whisper-large-v3-turbo";
export const CLOUD_VOICE_ENGINE =
  "whisper-large-v3-turbo" satisfies VoiceEngineId;

export const VOICE_MAC_LANGUAGE_VERSION = "0.6.0";

export type VoiceMacLanguageLimit = "service_version" | "engine";

export function voiceMacLanguageLimit(
  mac: Readonly<{ serviceVersion: string; engine: VoiceEngineId | null }>,
  language: Language,
): VoiceMacLanguageLimit | null {
  if (language === "en") return null;
  if (!versionIsAtLeast(mac.serviceVersion, VOICE_MAC_LANGUAGE_VERSION))
    return "service_version";
  const engine: VoiceEngineFacts =
    VOICE_ENGINES[mac.engine ?? DEFAULT_MAC_VOICE_ENGINE];
  return engine.macLanguages.includes(language) ? null : "engine";
}

export type VoiceHeard = Readonly<{
  path: ChatTranscriptionPath;
  engine: VoiceEngineId;
}>;

const ENGINE_FACTS: readonly VoiceEngineFacts[] = Object.values(VOICE_ENGINES);

export const VOICE_VOCABULARY_LIMITS: VoiceEngineFacts["vocabulary"] = {
  terms: Math.min(...ENGINE_FACTS.map((facts) => facts.vocabulary.terms)),
  characters: Math.min(
    ...ENGINE_FACTS.map((facts) => facts.vocabulary.characters),
  ),
};

export function isVoiceEngineId(raw: unknown): raw is VoiceEngineId {
  return Value.Check(voiceEngineIdSchema, raw);
}

export function voiceMacDeadlineMs(
  engine: VoiceEngineId,
  audioSeconds: number,
): number {
  const { baseMs, perAudioSecondMs } = VOICE_ENGINES[engine].macDeadline;
  return baseMs + perAudioSecondMs * audioSeconds;
}
