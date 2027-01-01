import {
  refuseVoiceChat,
  showVoiceCards,
  voiceSessionFor,
} from "@kiji-kinetics/surface-voice/ui/features/voice/host";
import type {
  VoiceSession,
  VoiceStatus,
  VoiceTurn,
} from "@kiji-kinetics/surface-voice/ui/features/voice/session";
import { useVoiceControlOn } from "@kiji-kinetics/surface-voice/ui/features/voice/setting";
import React from "react";
import { SpokenChat } from "../chat/spoken-chat";

const NOTE_MS = 8_000;

export type KitchenVoice = Readonly<{
  session: VoiceSession;
  on: boolean;
  status: VoiceStatus;
  asked: VoiceTurn | null;
  working: boolean;
  note: VoiceTurn | null;
  stop: () => void;
  close: () => void;
}>;

export function useKitchenVoice(
  organisationId: string,
  takes: "questions" | "short_commands",
): KitchenVoice {
  const session = voiceSessionFor(organisationId);
  const chat = React.useMemo(
    () => new SpokenChat(organisationId, session),
    [organisationId, session],
  );
  const on = useVoiceControlOn(organisationId);
  const status = React.useSyncExternalStore(session.subscribe, session.status);
  const turn = React.useSyncExternalStore(session.subscribe, session.turn);
  const answering = React.useSyncExternalStore(chat.subscribe, chat.working);
  const [closed, setClosed] = React.useState(() => session.turn()?.id ?? 0);
  React.useEffect(() => {
    const detach =
      takes === "questions" ? chat.attach() : refuseVoiceChat(organisationId);
    const hideCards = showVoiceCards(organisationId);
    return () => {
      hideCards();
      detach();
    };
  }, [chat, organisationId, takes]);

  const [lastBefore, setLastBefore] = React.useState(0);
  const capturing = status.kind === "capturing";
  React.useEffect(() => {
    if (capturing) setLastBefore(session.turn()?.id ?? 0);
  }, [capturing, session]);

  const open = turn !== null && turn.id > closed ? turn : null;
  const question =
    open !== null && open.words !== "" && open.approval === "none";
  const working =
    question &&
    (answering || (status.kind === "transcribing" && open.id > lastBefore));
  const noteId =
    open !== null && !question && open.approval !== "approved" ? open.id : null;
  React.useEffect(() => {
    if (noteId === null) return;
    const timer = window.setTimeout(() => setClosed(noteId), NOTE_MS);
    return () => window.clearTimeout(timer);
  }, [noteId]);

  return {
    session,
    on,
    status,
    asked: question && (working || open.said !== "") ? open : null,
    working,
    note: noteId === null ? null : open,
    stop: () => void chat.stop().catch(() => undefined),
    close: () => setClosed(turn?.id ?? 0),
  };
}
