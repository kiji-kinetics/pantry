import { Mic, MicOff } from "lucide-react";
import * as React from "react";

import { useMessages } from "@kiji-kinetics/ui/language";
import { usePortalTheme } from "@kiji-kinetics/ui/use-portal-theme";
import { KijiBeam } from "@kiji-kinetics/ui/kiji-beam";
import {
  voiceIsListening,
  type VoiceSession,
  type VoiceStatus,
} from "./session";
import { VOICE_MESSAGES, type VoiceMessages } from "./voice-messages";
import "./styles.css";

/** The dialog loads at the first press, so a page pays for it only then. */
const VoiceDialog = React.lazy(async () => ({
  default: (await import("./control")).VoiceDialog,
}));

/**
 * The voice button at the foot of a page, while the chat is closed. It says
 * that the microphone is on, and it opens the voice dialog. The beam on its
 * edge breathes while voice control waits for the wake phrase, rises with
 * the voice while it hears a command, and one light crosses it while the
 * command is transcribed.
 */
export default function VoicePageButton(
  props: Readonly<{ session: VoiceSession; organisationId: string }>,
): React.ReactNode {
  const { session } = props;
  const status = React.useSyncExternalStore(session.subscribe, session.status);
  const messages = useMessages(VOICE_MESSAGES);
  const { theme } = usePortalTheme("appearance", false);
  const [dialog, setDialog] = React.useState<"unused" | "open" | "closed">(
    "unused",
  );
  const label = labelOf(status, messages);
  return (
    <>
      {label === null ? null : (
        <div className="voice-page-dock">
          <KijiBeam
            type="pill"
            theme={theme}
            className="voice-page-beam"
            active={voiceIsListening(status)}
            level={status.kind === "capturing" ? session.level : 0}
            processing={status.kind === "transcribing"}
          >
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
          </KijiBeam>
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

function labelOf(status: VoiceStatus, messages: VoiceMessages): string | null {
  if (voiceIsListening(status)) return messages.markListening;
  if (status.kind === "needs_tap") return messages.tapToStart;
  if (status.kind === "blocked") return messages.markStopped;
  return null;
}
