import * as React from "react";
import { useLocation, useNavigate } from "react-router";

import { chatRouteState } from "@kiji-kinetics/ui/page-address";
import { workspacePagePath } from "@kiji-kinetics/ui/route";
import {
  attachVoiceChatOpener,
  refuseVoiceChat,
  voiceConversation,
  voiceSessionFor,
} from "./host";

/** The beam loads only while the chat is closed. */
const VoicePageBeam = React.lazy(() => import("./page-beam"));

type Props = Readonly<{
  organisationId: string;
  organisationHandle: string;
  workspaceHandle: string;
  chatOpen: boolean;
  /** False for a role that has no chat: then only the short commands work. */
  mayChat: boolean;
}>;

/**
 * Voice control on every page of the workspace (Plan 82). The microphone stays
 * on while the chat is closed. The voice button of the top row says so
 * (page-button.tsx), and a beam at the foot of the window shows it. The mark
 * holds the microphone and draws no control, because the top row moves into a
 * page that docks it, and the microphone must stay open. A spoken command opens the chat beside the page, in the chat
 * of the last spoken command. A member with no chat gets the short commands
 * only. Leaving the workspace closes the microphone, and the setting stays.
 */
export default function VoicePageMark(props: Props): React.ReactNode {
  const { organisationId, organisationHandle, workspaceHandle } = props;
  const session = voiceSessionFor(organisationId);
  const navigate = useNavigate();
  const location = useLocation();
  const latest = React.useRef({ location, chatOpen: props.chatOpen });
  latest.current = { location, chatOpen: props.chatOpen };

  const openChat = React.useCallback(() => {
    if (latest.current.chatOpen) return;
    const conversation = voiceConversation(organisationId);
    const chat = workspacePagePath(organisationHandle, workspaceHandle, "chat");
    const { pathname, search } = latest.current.location;
    navigate(
      conversation === null
        ? chat
        : `${chat}?conversation=${encodeURIComponent(conversation)}`,
      { state: chatRouteState(pathname, search) },
    );
  }, [navigate, organisationId, organisationHandle, workspaceHandle]);

  React.useEffect(() => {
    void session.resume();
    return () => session.close();
  }, [session]);
  const { mayChat } = props;
  React.useEffect(
    () =>
      mayChat
        ? attachVoiceChatOpener(organisationId, openChat)
        : refuseVoiceChat(organisationId),
    [organisationId, openChat, mayChat],
  );

  if (props.chatOpen) return null;
  return (
    <React.Suspense fallback={null}>
      <VoicePageBeam session={session} />
    </React.Suspense>
  );
}
