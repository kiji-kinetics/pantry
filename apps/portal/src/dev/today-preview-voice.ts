import {
  normalizeVoicePhrase,
  type VoiceConfirmation,
  type VoiceConfirmationTarget,
  type VoiceGrant,
  type VoiceTranscription,
} from "@kiji-kinetics/control-api";

import type { DemoAnswer } from "../demo/answers";
import { chatArea, chatStream } from "../demo/chat";
import { DemoShop } from "../demo/shop";

const PHRASE = "confirm change three five seven";
const QUESTION = "What should I bake?";

const shop = new DemoShop();
let target: VoiceConfirmationTarget | null = null;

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
    case "confirmations":
      target = (body as { target: VoiceConfirmationTarget }).target;
      return {
        status: 200,
        body: {
          confirmationId: "confirmation_preview",
          phrase: PHRASE,
          expiresAt: Date.now() + 1_800_000,
        } satisfies VoiceConfirmation,
      };
    case "confirmations/check": {
      const { transcript } = body as { transcript: string };
      return {
        status: 200,
        body:
          target !== null &&
          normalizeVoicePhrase(transcript) === normalizeVoicePhrase(PHRASE)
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
    : path === "/spoken-operations"
      ? { status: 200, body: { ok: true, heard: false } }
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
