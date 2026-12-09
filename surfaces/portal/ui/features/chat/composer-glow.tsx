import React from "react";
import { assertNever } from "@kiji-kinetics/std";
import type { ChatWork } from "@kiji-kinetics/control-api/portal/chat";
import type {
  VoiceSession,
  VoiceStatus,
} from "@kiji-kinetics/surface-voice/ui/features/voice/session";
import { followVoiceLevel } from "@kiji-kinetics/surface-voice/ui/features/voice/wave";
import type { ChatStreamState } from "./delivery";
import "./composer-glow.css";

type Props = Readonly<{
  work: ChatWork | null;
  stream: ChatStreamState;
  sending: boolean;
  /** Read only. The glow never starts the microphone or loads a model. */
  voice: VoiceSession;
}>;

/** What the voice beam under the composer says about voice control. */
type VoiceBeam = "off" | "listening" | "hearing" | "transcribing";

/**
 * The composer's edge: a light crosses it while a spoken command is
 * transcribed or the agent works. Decorative: the voice status line and the
 * send button say the same in words.
 */
export function ComposerGlow(props: Props): React.ReactNode {
  const status = React.useSyncExternalStore(
    props.voice.subscribe,
    props.voice.status,
  );
  const sweeping =
    useWorkIsActive(props) || voiceBeam(status) === "transcribing";
  return (
    <div
      className="composer-glow"
      data-sweep={sweeping ? "on" : "off"}
      aria-hidden="true"
    >
      <span className="composer-glow-sweep" />
    </div>
  );
}

/**
 * One soft light in one colour under the composer while voice control is on.
 * It sits behind the composer, so it shows through the composer's clear frame
 * and below it. It breathes while voice control waits for the wake phrase,
 * and it grows and brightens with the voice while it hears a command. Render
 * it in the composer form, before the composer surface. Decorative.
 */
export function ComposerVoiceBeam(
  props: Readonly<{ voice: VoiceSession }>,
): React.ReactNode {
  const { voice } = props;
  const status = React.useSyncExternalStore(voice.subscribe, voice.status);
  const beam = voiceBeam(status);
  const element = React.useRef<HTMLSpanElement>(null);
  React.useEffect(() => {
    const target = element.current;
    if (
      beam !== "hearing" ||
      target === null ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    return followBeam(target, voice.level);
  }, [beam, voice]);
  return (
    <span
      ref={element}
      className="composer-voice-beam"
      data-voice={beam}
      aria-hidden="true"
    />
  );
}

/** While a command is heard, the beam rises and brightens a little with the voice. */
function followBeam(element: HTMLElement, level: () => number): () => void {
  const stop = followVoiceLevel(level, (loudness) => {
    element.style.scale = `1 ${(1 + 0.25 * loudness).toFixed(3)}`;
    element.style.opacity = (0.5 + 0.3 * loudness).toFixed(3);
  });
  return () => {
    stop();
    element.style.removeProperty("scale");
    element.style.removeProperty("opacity");
  };
}

function voiceBeam(status: VoiceStatus): VoiceBeam {
  switch (status.kind) {
    case "listening":
      return "listening";
    case "capturing":
      return "hearing";
    case "transcribing":
      return "transcribing";
    // The status line explains each of these. The composer stays still.
    case "off":
    case "starting":
    case "needs_tap":
    case "blocked":
      return "off";
    default:
      return assertNever(status, "Unknown voice status");
  }
}

/** A running turn without a stream ends at its lease, so the glow ends then too. */
function useWorkIsActive(props: Props): boolean {
  const [, expire] = React.useReducer((count: number) => count + 1, 0);
  const expiresAt =
    props.work?.kind === "running" ? props.work.expiresAt : null;
  React.useEffect(() => {
    if (expiresAt === null || expiresAt <= Date.now()) return;
    const timer = setTimeout(expire, expiresAt - Date.now());
    return () => clearTimeout(timer);
  }, [expiresAt]);
  return workIsActive(props, Date.now());
}

function workIsActive(props: Props, now: number): boolean {
  const { work, stream, sending } = props;
  if (sending) return true;
  if (work === null) return false;
  switch (work.kind) {
    case "ready":
    case "failed":
    case "cancelling":
    case "awaiting_permission":
      return false;
    case "running":
      if (work.expiresAt <= now) return false;
      if (stream.kind === "idle" || stream.requestId !== work.requestId)
        return true;
      switch (stream.kind) {
        case "active":
        case "reconnecting":
          return true;
        case "failed":
        case "paused":
          return false;
        default:
          return assertNever(stream, "Unknown chat stream state");
      }
    default:
      return assertNever(work, "Unknown chat work state");
  }
}
