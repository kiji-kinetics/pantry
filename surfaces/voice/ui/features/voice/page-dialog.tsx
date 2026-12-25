import * as React from "react";

import { VoiceDialog } from "./control";
import { voiceSessionFor } from "./host";

/**
 * The voice dialog of the shell. The voice button of the top row and the account
 * menu open it. A member with no chat has no composer to open it from, and
 * turns voice control on here.
 */
export default function VoicePageDialog(
  props: Readonly<{ organisationId: string; open: boolean; close: () => void }>,
): React.ReactNode {
  const session = voiceSessionFor(props.organisationId);
  const status = React.useSyncExternalStore(session.subscribe, session.status);
  return (
    <VoiceDialog
      session={session}
      organisationId={props.organisationId}
      open={props.open}
      status={status}
      close={props.close}
    />
  );
}
