import {
  keptVoiceText,
  normalizeVoicePhrase,
  plainWords,
  VOICE_ENGINES,
  type VoiceEngineId,
} from "@kiji-kinetics/control-api";

import { japaneseVoiceWord } from "./japanese";

const SAMPLE_RATE = 16_000;

export type VoiceCommand =
  | Readonly<{ kind: "stop" }>
  | Readonly<{ kind: "steer"; text: string }>
  | Readonly<{ kind: "send"; text: string }>
  | Readonly<{ kind: "empty" }>;

export function readVoiceCommand(
  transcript: string,
  names: readonly string[],
): VoiceCommand {
  const text = keptVoiceText(transcript, names);
  const spoken = plainWords(text);
  if (spoken.length === 0) return { kind: "empty" };
  const japanese = japaneseVoiceWord(text);
  if (spoken === "stop" || spoken === "cancel" || japanese === "stop")
    return { kind: "stop" };
  if (/^(change|instead)\b/u.test(spoken) || japanese === "steer")
    return { kind: "steer", text };
  return { kind: "send", text };
}

export function isVoiceConfirmationAttempt(
  transcript: string,
  phrases: readonly string[],
): boolean {
  const spoken = normalizeVoicePhrase(transcript).split(" ");
  return phrases.some((phrase) => {
    const words = normalizeVoicePhrase(phrase).split(" ");
    const noun = words[1];
    return spoken.some(
      (word, index) =>
        word === noun &&
        (index === spoken.length - 1 || /^\d+$/u.test(spoken[index + 1] ?? "")),
    );
  });
}

export function soundsLikeStop(text: string, engine: VoiceEngineId): boolean {
  const word = text
    .trim()
    .toLowerCase()
    .replace(/[.!?,]+$/u, "");
  return (VOICE_ENGINES[engine].heardAsStop as readonly string[]).includes(
    word,
  );
}

const SPOKEN_SENTENCES = 2;

const JAPANESE_END = "[。！？]+[」』）]*";
const SENTENCE = new RegExp(
  `(?:[^.!?。！？]|[.!?](?=\\S))+(?:${JAPANESE_END}|[.!?]+(?=\\s|$)|$)`,
  "gu",
);
const FINISHED = new RegExp(`(?:[.!?]\\s+|${JAPANESE_END}\\s*)$`, "u");

function withoutMarkup(text: string): string {
  return text
    .replace(/```[\s\S]*?```/gu, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/gu, "$1")
    .replace(/^\s*(?:[-+*]|\d{1,2}[.)])\s+/gmu, "")
    .replace(/[*`]/gu, "")
    .replace(/[_#>|]/gu, " ")
    .replace(/\s+/gu, " ");
}

function sentencesOf(plain: string): readonly string[] {
  return (plain.trim().match(SENTENCE) ?? []).map((each) => each.trim());
}

export function finishedSentences(partial: string): readonly string[] {
  const plain = withoutMarkup(partial.split("```", 1)[0] ?? "");
  const sentences = sentencesOf(plain);
  const finished = FINISHED.test(plain) ? sentences : sentences.slice(0, -1);
  return finished.slice(0, SPOKEN_SENTENCES);
}

export function spokenAnswer(
  answer: string,
  more: string,
  spoken: readonly string[] = [],
): string {
  const sentences = sentencesOf(withoutMarkup(answer));
  const continues = spoken.every((part, index) => sentences[index] === part);
  const parts = sentences
    .slice(0, SPOKEN_SENTENCES)
    .slice(continues ? spoken.length : 0);
  if (sentences.length > SPOKEN_SENTENCES) parts.push(more);
  return parts.join(" ");
}

export function encodeVoiceWav(pcm: Float32Array): Blob {
  const header = new DataView(new ArrayBuffer(44));
  const text = (at: number, value: string) => {
    for (let index = 0; index < value.length; index += 1)
      header.setUint8(at + index, value.charCodeAt(index));
  };
  const size = pcm.length * 2;
  text(0, "RIFF");
  header.setUint32(4, 36 + size, true);
  text(8, "WAVEfmt ");
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 1, true);
  header.setUint32(24, SAMPLE_RATE, true);
  header.setUint32(28, SAMPLE_RATE * 2, true);
  header.setUint16(32, 2, true);
  header.setUint16(34, 16, true);
  text(36, "data");
  header.setUint32(40, size, true);
  const samples = new Int16Array(pcm.length);
  for (let index = 0; index < pcm.length; index += 1)
    samples[index] = Math.max(-1, Math.min(1, pcm[index] ?? 0)) * 32767;
  return new Blob([header.buffer, samples.buffer], { type: "audio/wav" });
}
