import type { Chat } from "@kiji-kinetics/control-api/portal/chat";

import { finishedSentences, spokenAnswer } from "./command";
import type { VoiceSession } from "./session";
import type { SpokenSentences } from "./spoken-sentences";

export type VoiceAnswerWait = {
  readonly conversationId: Chat["id"];
  readonly requestId: string;
  readonly lastAssistantId: string | null;
  spoken: readonly string[];
};

export type VoiceAnswerStream =
  | { readonly kind: "idle" | "failed" | "paused" }
  | {
      readonly kind: "active" | "reconnecting";
      readonly requestId: string;
      readonly text: string;
    };

export function speakVoiceAnswer(
  voice: VoiceSession,
  waiting: VoiceAnswerWait,
  conversation: Chat | null,
  stream: VoiceAnswerStream,
  say: Pick<
    SpokenSentences,
    "needsApproval" | "answerFailed" | "moreOnScreen"
  > = voice.sentences,
): VoiceAnswerWait | null {
  if (conversation?.id !== waiting.conversationId) {
    voice.releaseAnnouncements();
    return null;
  }
  const finish = (sentence: string, whole = sentence): null => {
    if (waiting.spoken.length === 0) voice.speak(sentence);
    else voice.finishSpeech(sentence, whole);
    return null;
  };
  if (conversation.work.kind === "awaiting_permission")
    return finish(say.needsApproval);
  if (conversation.work.kind === "failed") return finish(say.answerFailed);
  if (
    conversation.work.kind === "ready" &&
    conversation.pendingInputs.length === 0
  ) {
    const answer = lastAssistantEvent(conversation);
    if (answer === null || answer.eventId === waiting.lastAssistantId)
      return waiting;
    return finish(
      spokenAnswer(answer.text, say.moreOnScreen, waiting.spoken),
      spokenAnswer(answer.text, say.moreOnScreen),
    );
  }
  if (
    (stream.kind !== "active" && stream.kind !== "reconnecting") ||
    stream.requestId !== waiting.requestId
  )
    return waiting;
  const sentences = finishedSentences(stream.text);
  const next = sentences.slice(waiting.spoken.length).join(" ");
  if (next.length > 0 && voice.speakPart(next)) waiting.spoken = sentences;
  return waiting;
}

export function lastAssistantEvent(
  conversation: Chat,
): Readonly<{ eventId: string; text: string }> | null {
  for (let index = conversation.timeline.length - 1; index >= 0; index -= 1) {
    const event = conversation.timeline[index];
    if (event?.kind === "assistant") return event;
  }
  return null;
}
