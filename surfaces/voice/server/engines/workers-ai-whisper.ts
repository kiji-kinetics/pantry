import type { Env } from "@kiji-kinetics/kernel/env";
import type { Language } from "@kiji-kinetics/std/language";

const WORKERS_AI_WHISPER_MODEL = "@cf/openai/whisper-large-v3-turbo";
const LOW_CONFIDENCE_LOGPROB = -1.4;
const REPEATED_TEXT_COMPRESSION = 2.4;

export async function hearWithWorkersAiWhisper(
  ai: NonNullable<Env["AI"]>,
  audio: Uint8Array,
  vocabulary: readonly string[],
  language: Language,
): Promise<string | null> {
  const result = await ai.run(WORKERS_AI_WHISPER_MODEL, {
    audio: base64(audio),
    language,
    vad_filter: true,
    ...(vocabulary.length === 0
      ? {}
      : { initial_prompt: vocabulary.join(", ") }),
  });
  if (typeof result.text !== "string") return null;
  if (!Array.isArray(result.segments)) return result.text.trim();
  return result.segments
    .filter(isSpeech)
    .map((segment) => segment.text)
    .join("")
    .trim();
}

function isSpeech(segment: unknown): segment is Readonly<{ text: string }> {
  if (typeof segment !== "object" || segment === null) return false;
  const { text, avg_logprob, compression_ratio } = segment as Readonly<{
    text?: unknown;
    avg_logprob?: unknown;
    compression_ratio?: unknown;
  }>;
  return (
    typeof text === "string" &&
    typeof avg_logprob === "number" &&
    avg_logprob >= LOW_CONFIDENCE_LOGPROB &&
    !(
      typeof compression_ratio === "number" &&
      compression_ratio > REPEATED_TEXT_COMPRESSION
    )
  );
}

function base64(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let at = 0; at < bytes.length; at += 0x8000)
    parts.push(String.fromCharCode(...bytes.subarray(at, at + 0x8000)));
  return btoa(parts.join(""));
}
