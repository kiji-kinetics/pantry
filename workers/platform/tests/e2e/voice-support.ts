import { expect } from "vitest";
import {
  newConversationId,
  type ConversationId,
  type VoiceHearers,
} from "@kiji-kinetics/control-api";
import {
  parseVoiceTurnAnswer,
  type VoiceTurnRequest,
  type VoiceWait,
} from "@kiji-kinetics/control-api/speech/voice-turn";
import type { Language } from "@kiji-kinetics/std/language";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";

import { controlBase, send } from "./device-fleet-support";

export type Transcript = Readonly<
  Record<"speaker" | "said" | "heard", string>
>[];

export type VoiceMicrophone = ReturnType<typeof microphoneOf>;

export function microphoneOf(
  shop: Readonly<{
    organisationId: string;
    language: Language;
    transcript: Transcript;
  }>,
  speaker: Readonly<{
    session: IssuedControlSession;
    hearers: VoiceHearers;
    cards?: VoiceTurnRequest["cards"];
    conversationId?: ConversationId;
  }>,
) {
  const conversationId = speaker.conversationId ?? newConversationId();
  let waiting: VoiceWait | null = null;
  return {
    conversationId,
    hearers: speaker.hearers,
    get phrase(): string {
      if (waiting?.kind !== "card" || waiting.phrase === null)
        throw new Error("No phrase waits");
      return waiting.phrase;
    },
    get waits(): VoiceWait | null {
      return waiting;
    },
    get choices(): number {
      switch (waiting?.kind) {
        case "choice":
          return waiting.options.length;
        case "cards":
          return waiting.cards.length;
        default:
          return 0;
      }
    },
    async say(text: string, answerIsLost = false): Promise<string | null> {
      const sent: VoiceTurnRequest = {
        text,
        language: shop.language,
        hearers: speaker.hearers,
        conversationId,
        transcriptionPath: "workers_ai",
        cards: speaker.cards ?? "here",
        waiting,
        askedLast: waiting !== null,
      };
      const key = crypto.randomUUID();
      const post = () =>
        send(
          `${controlBase(shop.organisationId)}/voice/turns`,
          speaker.session,
          "POST",
          sent,
          key,
        );
      if (answerIsLost) await post();
      const turn = await post();
      expect(turn.status, JSON.stringify(turn.body)).toBe(200);
      const answer = parseVoiceTurnAnswer(turn.body);
      if (answer === null) throw new Error(JSON.stringify(turn.body));
      if (answer.heard) ({ waiting } = answer);
      const heard = answer.heard ? answer.speech : null;
      shop.transcript.push({
        speaker: speaker.hearers,
        said: text,
        heard: heard ?? "-",
      });
      return heard;
    },
  };
}
