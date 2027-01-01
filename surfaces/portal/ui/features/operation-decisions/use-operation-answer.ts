import type {
  OperationWords,
  PendingOperation,
  VoiceHearers,
} from "@kiji-kinetics/control-api";
import { defineMessages } from "@kiji-kinetics/std/language";
import type { VoiceApprovalEnd } from "@kiji-kinetics/surface-voice/ui/features/voice/session";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import React from "react";
import { answerOperationCard } from "./requests";

const MESSAGES = defineMessages({
  en: {
    busy: "That card is busy.",
    notSent: "Your answer was not recorded. Try again.",
  },
  ja: {
    busy: "このカードは処理中です。",
    notSent: "回答を記録できませんでした。もう一度お試しください。",
  },
});

export type OperationAnswerEnd = Readonly<{
  decision: "allow" | "refuse";
  said: OperationWords | null;
  failure: string | null;
  undo: boolean;
}>;

type OperationAnswer = Readonly<{
  busy: boolean;
  said: OperationWords | null;
  problem: string | null;
  answer: (
    decision: "allow" | "refuse",
    spokenTo: VoiceHearers | null,
  ) => Promise<VoiceApprovalEnd>;
}>;

export function useOperationAnswer(
  organisationId: string,
  card: Pick<PendingOperation, "id" | "digest" | "level">,
  onAnswered: (end: OperationAnswerEnd) => Promise<void>,
): OperationAnswer {
  const text = useMessages(MESSAGES);
  const language = useLanguage();
  const [busy, setBusy] = React.useState(false);
  const [said, setSaid] = React.useState<OperationWords | null>(null);
  const [problem, setProblem] = React.useState<string | null>(null);

  async function answer(
    decision: "allow" | "refuse",
    spokenTo: VoiceHearers | null,
  ): Promise<VoiceApprovalEnd> {
    if (busy) return text.busy;
    setBusy(true);
    setProblem(null);
    let failure: string | null = null;
    let words: OperationWords | null = null;
    let undo = false;
    try {
      const end = await answerOperationCard(
        organisationId,
        card,
        decision,
        spokenTo,
      );
      if (end.ok) ({ words, undo } = end);
      else failure = end.words?.[language] ?? text.notSent;
    } catch (error) {
      failure =
        error instanceof Error && error.message.length > 0
          ? error.message
          : text.notSent;
    }
    setSaid(words);
    setProblem(failure);
    await onAnswered({ decision, said: words, failure, undo }).catch(
      () => undefined,
    );
    setBusy(false);
    return failure ?? (words === null ? null : { said: words });
  }

  return { busy, said, problem, answer };
}
