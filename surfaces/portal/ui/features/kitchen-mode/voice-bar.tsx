import {
  blockedReason,
  statusText,
} from "@kiji-kinetics/surface-voice/ui/features/voice/status-text";
import { VOICE_MESSAGES } from "@kiji-kinetics/surface-voice/ui/features/voice/voice-messages";
import { WAKE_PHRASE } from "@kiji-kinetics/surface-voice/ui/features/voice/wake-phrase";
import {
  VoiceWave,
  voiceWaveState,
} from "@kiji-kinetics/surface-voice/ui/features/voice/wave";
import "@kiji-kinetics/surface-voice/ui/features/voice/styles.css";
import { useMessages } from "@kiji-kinetics/ui/language";
import { Mic, MicOff } from "lucide-react";
import React from "react";
import {
  KITCHEN_MODE_MESSAGES,
  type KitchenModeMessages,
} from "./kitchen-mode-messages";
import type { KitchenVoice } from "./use-kitchen-voice";

export function VoiceBar(
  props: Readonly<{
    voice: KitchenVoice;
    openDialog: () => void;
    phrase: React.Ref<HTMLSpanElement>;
    children: React.ReactNode;
  }>,
): React.ReactNode {
  const { voice } = props;
  const text = useMessages(KITCHEN_MODE_MESSAGES);
  const [tooShort, setTooShort] = React.useState(false);
  return (
    <div className="kitchen-mode-voice" data-state={voice.status.kind}>
      <VoiceButton
        voice={voice}
        openDialog={props.openDialog}
        tooShort={setTooShort}
      />
      <div className="kitchen-mode-voice-words">
        <span ref={props.phrase} className="kitchen-mode-phrase" />
        <span className="kitchen-mode-voice-text" role="status">
          {useVoiceWords(voice, text, tooShort)}
        </span>
      </div>
      {props.children}
    </div>
  );
}

function useVoiceWords(
  voice: KitchenVoice,
  text: KitchenModeMessages,
  tooShort: boolean,
): React.ReactNode {
  const messages = useMessages(VOICE_MESSAGES);
  const { status, note } = voice;
  if (status.kind === "off") return text.voiceIsOff;
  if (status.kind === "needs_tap") return messages.tapToStart;
  if (status.kind === "blocked") return blockedReason(status, messages);
  if (status.kind !== "listening") return statusText(status, messages);
  if (note !== null)
    return (
      <span className="kitchen-mode-voice-note">
        {note.said === "" ? text.heardNothing : note.said}
      </span>
    );
  if (tooShort) return text.holdLonger;
  return voice.asked === null ? text.sayOrHold(WAKE_PHRASE) : text.holdToAsk;
}

function VoiceButton(
  props: Readonly<{
    voice: KitchenVoice;
    openDialog: () => void;
    tooShort: (short: boolean) => void;
  }>,
): React.ReactNode {
  const { session, status } = props.voice;
  const text = useMessages(KITCHEN_MODE_MESSAGES);
  const messages = useMessages(VOICE_MESSAGES);
  React.useEffect(() => session.giveUpTalk, [session]);
  const wave = voiceWaveState(status);
  if (wave === null)
    return (
      <button
        type="button"
        className="kitchen-mode-talk"
        aria-label={
          status.kind === "needs_tap" ? messages.tapToStart : text.openVoice
        }
        aria-haspopup={status.kind === "needs_tap" ? undefined : "dialog"}
        disabled={status.kind === "starting"}
        onClick={
          status.kind === "needs_tap"
            ? () => void session.tap()
            : props.openDialog
        }
      >
        {status.kind === "blocked" ? (
          <MicOff aria-hidden="true" />
        ) : (
          <Mic aria-hidden="true" />
        )}
      </button>
    );
  const start = (): void => {
    props.tooShort(false);
    session.startTalk();
  };
  const end = (): void => {
    if (session.endTalk() === "too_short") props.tooShort(true);
  };
  return (
    <button
      type="button"
      className="kitchen-mode-talk"
      aria-label={text.holdToSpeak}
      aria-pressed={status.kind === "capturing"}
      onPointerDown={(event) => {
        if (event.button !== 0 || !event.isPrimary) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        start();
      }}
      onPointerUp={end}
      onPointerCancel={session.giveUpTalk}
      onKeyDown={(event) => {
        if (event.key !== " " && event.key !== "Enter") return;
        event.preventDefault();
        if (!event.repeat) start();
      }}
      onKeyUp={(event) => {
        if (event.key === " " || event.key === "Enter") end();
      }}
      onBlur={session.giveUpTalk}
      onContextMenu={(event) => event.preventDefault()}
    >
      {wave === "listening" ? (
        <Mic aria-hidden="true" />
      ) : (
        <VoiceWave state={wave} level={session.level} />
      )}
    </button>
  );
}
