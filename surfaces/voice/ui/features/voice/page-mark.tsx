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

const VoicePageBeam = React.lazy(() => import("./page-beam"));

type Props = Readonly<{
  organisationId: string;
  organisationHandle: string;
  workspaceHandle: string;
  chatOpen: boolean;
  mayChat: boolean;
}>;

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
