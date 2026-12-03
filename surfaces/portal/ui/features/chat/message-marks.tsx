import React from "react";
import type { ChatTimelineView } from "@kiji-kinetics/control-api/portal/chat";
import { VoiceMessageMark } from "@kiji-kinetics/surface-voice/ui/features/voice/control";
import "./screen-chip.css";
import type { Variant } from "@kiji-kinetics/type-utils";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useLanguage } from "@kiji-kinetics/ui/language";
import { pageTitleIn } from "./origin-chips";

const MARK_MESSAGES = defineMessages({
  en: { sentFrom: (place: string) => `Sent from ${place}` },
  ja: { sentFrom: (place) => `${place}から送信` },
});

type UserEvent = Variant<ChatTimelineView, "user">;

/** The marks on a sent message: spoken, and the page that went with it. */
export function UserMessageMarks({
  event,
}: {
  readonly event: UserEvent;
}): React.ReactNode {
  const language = useLanguage();
  const sentFrom = event.sentFrom;
  return (
    <>
      {event.spoken === undefined ? null : (
        <VoiceMessageMark spoken={event.spoken} />
      )}
      {sentFrom === undefined ? null : (
        <small className="chat-sent-from">
          {MARK_MESSAGES[language].sentFrom(
            sentFrom.record === null
              ? pageTitleIn(sentFrom.title, language)
              : `${pageTitleIn(sentFrom.title, language)} › ${sentFrom.record}`,
          )}
        </small>
      )}
    </>
  );
}
