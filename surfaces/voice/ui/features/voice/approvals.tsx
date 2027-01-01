import {
  takesSpokenYes,
  type PendingOperation,
  type VoiceConfirmation,
  type VoiceConfirmationTarget,
  type VoiceHearers,
} from "@kiji-kinetics/control-api";
import {
  inOneBreath,
  questionFor,
} from "@kiji-kinetics/control-api/speech/read-back";
import { useMessages } from "@kiji-kinetics/ui/language";
import { Mic } from "lucide-react";
import React from "react";

import { readPhrase } from "./requests";
import {
  voiceIsListening,
  type VoiceApprovalEnd,
  type VoiceSession,
} from "./session";
import { VOICE_MESSAGES } from "./voice-messages";
import { WAKE_PHRASE } from "./wake-phrase";

type VoiceApprovalScope = Readonly<{
  session: VoiceSession;
  conversationId: string;
}>;

export const VoiceApprovalContext =
  React.createContext<VoiceApprovalScope | null>(null);

type Line = Readonly<{
  target: VoiceConfirmationTarget;
  question?: (session: VoiceSession) => string;
  byPhrase?: (hearers: VoiceHearers) => boolean;
  approve: () => Promise<VoiceApprovalEnd>;
  refuse?: () => Promise<VoiceApprovalEnd>;
}>;

export function VoiceApprovalLine(props: Line): React.ReactNode {
  const scope = React.useContext(VoiceApprovalContext);
  return scope === null ? null : <ScopedLine {...props} scope={scope} />;
}

export function VoiceOperationLine(
  props: Readonly<{
    card: Pick<
      PendingOperation,
      "id" | "digest" | "title" | "facts" | "spokenYes" | "heardBy"
    >;
    answer: (
      decision: "allow" | "refuse",
      hearers: VoiceHearers,
    ) => Promise<VoiceApprovalEnd>;
  }>,
): React.ReactNode {
  const { card, answer } = props;
  const scope = React.useContext(VoiceApprovalContext);
  if (scope === null) return null;
  const { session } = scope;
  return (
    <ScopedLine
      scope={scope}
      target={{ kind: "operation", id: `${card.id}.${card.digest}` }}
      question={() =>
        questionFor(card, session.hearers(), session.voiceLanguage())
      }
      byPhrase={(hearers) => takesSpokenYes(card.spokenYes, hearers)}
      approve={() => answer("allow", session.hearers())}
      refuse={() => answer("refuse", session.hearers())}
    />
  );
}

function ScopedLine(
  props: Line & Readonly<{ scope: VoiceApprovalScope }>,
): React.ReactNode {
  const { scope, target } = props;
  const { session, conversationId } = scope;
  const status = React.useSyncExternalStore(session.subscribe, session.status);
  const messages = useMessages(VOICE_MESSAGES);
  const epoch = React.useSyncExternalStore(
    session.subscribe,
    session.approvalEpoch,
  );
  const language = React.useSyncExternalStore(
    session.subscribe,
    session.voiceLanguage,
  );
  const hearers = React.useSyncExternalStore(
    session.subscribe,
    session.hearers,
  );
  const listening = voiceIsListening(status);
  const byPhrase = listening && (props.byPhrase?.(hearers) ?? true);
  const byCard = listening && !byPhrase;
  const [confirmation, setConfirmation] =
    React.useState<VoiceConfirmation | null>(null);
  const [reread, setReread] = React.useState(0);
  const now = React.useRef(props);
  now.current = props;

  React.useEffect(() => {
    if (!byPhrase) {
      setConfirmation(null);
      return undefined;
    }
    let current = true;
    void readPhrase(session.organisation, { conversationId, target, language })
      .catch(() => null)
      .then((read) => {
        if (current) setConfirmation(read);
      });
    return () => {
      current = false;
    };
  }, [
    byPhrase,
    epoch,
    reread,
    session,
    language,
    conversationId,
    target.kind,
    target.id,
  ]);

  const phrase = byPhrase ? (confirmation?.phrase ?? null) : null;
  const expiresAt = confirmation?.expiresAt ?? null;
  React.useEffect(() => {
    if (phrase === null && !byCard) return undefined;
    const { sentences } = session;
    const question = now.current.question?.(session);
    session.announceCard(
      target,
      phrase,
      inOneBreath(
        session.voiceLanguage(),
        ...(question === undefined ? [] : [question]),
        phrase === null
          ? sentences.allowOnCard
          : sentences.sayToConfirm(phrase),
      ),
    );
    return session.registerApproval({
      conversationId,
      target,
      phrase,
      approve: () => now.current.approve(),
      refuse:
        now.current.refuse === undefined
          ? null
          : async () => (await now.current.refuse?.()) ?? null,
    });
  }, [phrase, byCard, session, conversationId, target.kind, target.id]);
  React.useEffect(() => {
    if (expiresAt === null) return undefined;
    const timer = window.setTimeout(
      () => setReread((count) => count + 1),
      Math.max(0, expiresAt - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [expiresAt]);

  return phrase === null ? null : (
    <p className="voice-approval-line">
      <Mic aria-hidden="true" size={14} />
      <span>
        {messages.approvalBefore(WAKE_PHRASE)}
        <strong>{phrase}</strong>
        {messages.approvalAfter}
      </span>
    </p>
  );
}
