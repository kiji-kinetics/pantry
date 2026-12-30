import * as React from "react";

import { EdgeBeam, type EdgeBeamState } from "@kiji-kinetics/ui/edge-beam";
import { usePortalTheme } from "@kiji-kinetics/ui/use-portal-theme";
import type { VoiceSession, VoiceStatus } from "./session";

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
