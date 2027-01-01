import type {
  VoiceConfirmation,
  VoiceConfirmationTarget,
  VoiceGrant,
  VoiceTranscription,
} from "@kiji-kinetics/control-api";
import { heardPhrase } from "@kiji-kinetics/control-api/speech/phrase";
import type { VoiceTurnAnswer } from "@kiji-kinetics/control-api/speech/voice-turn";
import type { Language } from "@kiji-kinetics/std/language";

import type { DemoAnswer } from "../demo/answers";
import { chatArea, chatStream } from "../demo/chat";
import { DemoShop } from "../demo/shop";

const PHRASES = {
  en: "confirm change three five seven",
  ja: "変更を確認 3 5 7",
} as const satisfies Readonly<Record<Language, string>>;
const QUESTION = "What should I bake?";

const shop = new DemoShop();
let target: VoiceConfirmationTarget | null = null;
let phrase: string = PHRASES.en;

function spokenWords(): string {
  const words: unknown = Reflect.get(window, "previewSpeech");
  return typeof words === "string" ? words : QUESTION;
}

function voiceAnswer(route: string, body: unknown): DemoAnswer {
  switch (route) {
    case "grants":
      return { status: 200, body: { mac: null } satisfies VoiceGrant };
    case "macs":
      return { status: 200, body: { macs: [] } };
    case "vocabulary":
      return { status: 200, body: { terms: [] } };
    case "transcriptions":
      return {
        status: 200,
        body: {
          text: spokenWords(),
          audioSeconds: 2,
        } satisfies VoiceTranscription,
      };
    case "turns":
      return {
        status: 200,
        body: { ok: true, heard: false } satisfies VoiceTurnAnswer,
      };
    case "confirmations": {
      const asked = body as Readonly<{
        target: VoiceConfirmationTarget;
        language: Language;
      }>;
      ({ target } = asked);
      phrase = PHRASES[asked.language];
      return {
        status: 200,
        body: {
          confirmationId: "confirmation_preview",
          phrase,
          expiresAt: Date.now() + 1_800_000,
        } satisfies VoiceConfirmation,
      };
    }
    case "confirmations/check": {
      const { transcript } = body as { transcript: string };
      return {
        status: 200,
        body:
          target !== null &&
          heardPhrase(transcript) === heardPhrase(phrase)
            ? { outcome: "matched", target }
            : { outcome: "refused" },
      };
    }
    default:
      return { status: 404, body: { ok: false, error: "not_in_preview" } };
  }
}

export async function voicePreviewAnswer(
  address: string,
  init: RequestInit | undefined,
): Promise<Response | null> {
  const url = new URL(address, window.location.href);
  const path = url.pathname.replace(
    /^\/v1\/control\/organisations\/[^/]+/u,
    "",
  );
  if (path === "/chat/stream") return chatStream(url.searchParams);
  const body: unknown =
    typeof init?.body === "string" ? JSON.parse(init.body) : null;
  const answer = path.startsWith("/voice/")
    ? voiceAnswer(path.slice("/voice/".length), body)
    : chatArea({
        method: init?.method ?? "GET",
        path,
        query: url.searchParams,
        body,
        shop,
      });
  return answer === null
    ? null
    : new Response(JSON.stringify(answer.body), {
        status: answer.status,
        headers: { "content-type": "application/json" },
      });
}
