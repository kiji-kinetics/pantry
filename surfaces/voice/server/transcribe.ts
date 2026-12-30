import { CLOUD_VOICE_ENGINE } from "@kiji-kinetics/control-api";

import type { Env } from "@kiji-kinetics/kernel/env";
import type { Language } from "@kiji-kinetics/std/language";
import { hearWithWorkersAiWhisper } from "./engines/workers-ai-whisper";

const CALL_DEADLINE_MS = 20_000;

type CloudEngine = (
  ai: NonNullable<Env["AI"]>,
  audio: Uint8Array,
  vocabulary: readonly string[],
  language: Language,
) => Promise<string | null>;

const CLOUD_ENGINES: Readonly<Record<typeof CLOUD_VOICE_ENGINE, CloudEngine>> =
  { "whisper-large-v3-turbo": hearWithWorkersAiWhisper };

export async function transcribeWithWorkersAi(
  env: Env,
  audio: Uint8Array,
  vocabulary: readonly string[],
  language: Language,
): Promise<string | null> {
  if (env.AI === undefined) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const deadline = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), CALL_DEADLINE_MS);
    });
    return await Promise.race([
      CLOUD_ENGINES[CLOUD_VOICE_ENGINE](env.AI, audio, vocabulary, language),
      deadline,
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
