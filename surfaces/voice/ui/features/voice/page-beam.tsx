import * as React from "react";

import { EdgeBeam, type EdgeBeamState } from "@kiji-kinetics/ui/edge-beam";
import { usePortalTheme } from "@kiji-kinetics/ui/use-portal-theme";
import type { VoiceSession, VoiceStatus } from "./session";

/**
 * The quiet beam on the bottom edge of the window, while the chat is closed. A
 * dim light travels left and right while voice control waits, the beam spikes
 * up and shimmers with the voice, and the light travels faster while the
 * command is transcribed. It takes no pointer.
 */
export default function VoicePageBeam(
  props: Readonly<{ session: VoiceSession }>,
): React.ReactNode {
  const { session } = props;
  const status = React.useSyncExternalStore(session.subscribe, session.status);
  const { theme } = usePortalTheme("appearance", false);
  return (
    <EdgeBeam theme={theme} state={edgeState(status)} level={session.level} />
  );
}

/** The edge beam follows the same states as the ring of the voice button. */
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
