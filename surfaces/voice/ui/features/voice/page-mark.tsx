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

/** The button and its beam load only while the chat is closed. */
const VoicePageButton = React.lazy(() => import("./page-button"));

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
 * on while the chat is closed, and the voice button says so and opens the
 * voice dialog. A spoken command opens the chat beside the page, in the chat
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
      <VoicePageButton session={session} organisationId={organisationId} />
    </React.Suspense>
  );
}
