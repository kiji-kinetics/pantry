import { Mic, MicOff } from "lucide-react";
import * as React from "react";

import { EdgeBeam, type EdgeBeamState } from "@kiji-kinetics/ui/edge-beam";
import { useMessages } from "@kiji-kinetics/ui/language";
import { usePortalTheme } from "@kiji-kinetics/ui/use-portal-theme";
import {
  voiceIsListening,
  type VoiceSession,
  type VoiceStatus,
} from "./session";
import { VOICE_MESSAGES, type VoiceMessages } from "./voice-messages";
import { followVoiceLevel } from "./wave";
import "./styles.css";

/** The dialog loads at the first press, so a page pays for it only then. */
const VoiceDialog = React.lazy(async () => ({
  default: (await import("./control")).VoiceDialog,
}));

/**
 * The voice button at the foot of a page, while the chat is closed. It says
 * that the microphone is on, and it opens the voice dialog. A ring of light
 * turns around it while voice control is on: soft while it waits for the wake
 * phrase, its glow growing with the voice while it hears a command, and
 * pulsing while the command is transcribed. A quiet beam on the bottom edge
 * of the window follows the same states: a dim light travels left and right
 * while it waits, the beam spikes up and shimmers with the voice, and the
 * light travels faster while the command is transcribed.
 */
export default function VoicePageButton(
  props: Readonly<{ session: VoiceSession; organisationId: string }>,
): React.ReactNode {
  const { session } = props;
  const status = React.useSyncExternalStore(session.subscribe, session.status);
  const messages = useMessages(VOICE_MESSAGES);
  const glow = React.useRef<HTMLSpanElement>(null);
  const [dialog, setDialog] = React.useState<"unused" | "open" | "closed">(
    "unused",
  );
  const hearing = status.kind === "capturing";
  React.useEffect(() => {
    const element = glow.current;
    if (
      !hearing ||
      element === null ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    return followGlow(element, session.level);
  }, [hearing, session]);
  const label = labelOf(status, messages);
  const { theme } = usePortalTheme("appearance", false);
  return (
    <>
      <EdgeBeam theme={theme} state={edgeState(status)} level={session.level} />
      {label === null ? null : (
        <div className="voice-page-dock" data-state={status.kind}>
          <span className="voice-page-halo" aria-hidden="true">
            <span ref={glow} className="voice-page-halo-glow" />
            <span className="voice-page-halo-ring" />
          </span>
          <button
            type="button"
            className="voice-page-mark"
            data-state={status.kind}
            aria-label={label}
            aria-haspopup={status.kind === "needs_tap" ? undefined : "dialog"}
            title={label}
            onClick={
              status.kind === "needs_tap"
                ? () => void session.tap()
                : () => setDialog("open")
            }
          >
            {status.kind === "blocked" ? (
              <MicOff aria-hidden="true" size={16} />
            ) : (
              <Mic aria-hidden="true" size={16} />
            )}
            {status.kind === "needs_tap" ? (
              <span>{messages.tapToStartVoice}</span>
            ) : null}
          </button>
        </div>
      )}
      {dialog === "unused" ? null : (
        <React.Suspense fallback={null}>
          <VoiceDialog
            session={session}
            organisationId={props.organisationId}
            open={dialog === "open"}
            status={status}
            close={() => setDialog("closed")}
          />
        </React.Suspense>
      )}
    </>
  );
}

/** While a command is heard, the glow grows and brightens with the voice. */
function followGlow(element: HTMLElement, level: () => number): () => void {
  const stop = followVoiceLevel(level, (loudness) => {
    element.style.scale = (1 + 0.3 * loudness).toFixed(3);
    element.style.opacity = (0.45 + 0.55 * loudness).toFixed(3);
  });
  return () => {
    stop();
    element.style.removeProperty("scale");
    element.style.removeProperty("opacity");
  };
}

/** The edge beam follows the same states as the ring. */
function edgeState(status: VoiceStatus): EdgeBeamState {
  switch (status.kind) {
    case "listening":
      return "waiting";
    case "capturing":
      return "hearing";
    case "transcribing":
      return "working";
    default:
      return "off";
  }
}

function labelOf(status: VoiceStatus, messages: VoiceMessages): string | null {
  if (voiceIsListening(status)) return messages.markListening;
  if (status.kind === "needs_tap") return messages.tapToStart;
  if (status.kind === "blocked") return messages.markStopped;
  return null;
}
