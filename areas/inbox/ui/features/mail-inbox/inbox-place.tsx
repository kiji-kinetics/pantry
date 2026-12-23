import type {
  MailClassifiedFilter,
  PortalPageTab,
  SurfaceRecord,
} from "@kiji-kinetics/control-api";
import { SurfacePlaceMark } from "@kiji-kinetics/ui/features/surface-observation";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import type { MailThread } from "./case";

const MESSAGES = defineMessages({
  en: { email: "Email" },
  ja: { email: "メール" },
});

/** The views of the Inbox, and the settings page of a mailbox. */
export type InboxView = PortalPageTab<"inbox">;
/** One channel of the waiting list, or the important mail of All mail. */
export type InboxFilterName = "email" | "whatsapp" | "important";

type InboxPlaceState = Readonly<{
  scope: Exclude<InboxView, "settings">;
  settings: string | null;
  accountId: string | null;
  query: string;
  filter: Readonly<{ kind: "all" }> | MailClassifiedFilter;
  channel: "all" | "email" | "whatsapp";
  thread: MailThread;
}>;

/** Only the waiting list and Done hold both channels. */
export function listsChannels(scope: InboxPlaceState["scope"]): boolean {
  return scope === "inbox" || scope === "done";
}

/** Where the person is in the Inbox, for the chat. It names no subject. */
export function InboxPlace(
  props: Readonly<{
    state: InboxPlaceState;
    whatsappCaseId: string | null;
    /** The mailbox has rules, so All mail can show the important mail. */
    rules: boolean;
    openTab: (tab: InboxView) => void;
    showWords: (words: string) => void;
    showNamed: (name: InboxFilterName | null) => void;
  }>,
): React.ReactNode {
  const { state } = props;
  const { email } = useMessages(MESSAGES);
  const names: readonly InboxFilterName[] = props.rules
    ? ["email", "whatsapp", "important"]
    : ["email", "whatsapp"];
  const list = state.settings === null;
  return (
    <SurfacePlaceMark
      page="inbox"
      tab={{ open: list ? state.scope : "settings", show: props.openTab }}
      search={
        list && state.accountId !== null
          ? {
              words: state.scope === "all" ? state.query : "",
              write: props.showWords,
            }
          : null
      }
      filter={
        list
          ? {
              name: filterName(state),
              names,
              choose: (name) =>
                props.showNamed(names.find((each) => each === name) ?? null),
            }
          : null
      }
      record={
        list
          ? openConversation(state.thread, props.whatsappCaseId, email)
          : null
      }
    />
  );
}

function filterName(state: InboxPlaceState): InboxFilterName | null {
  if (listsChannels(state.scope))
    return state.channel === "all" ? null : state.channel;
  return state.scope === "all" && state.filter.kind === "important"
    ? "important"
    : null;
}

/**
 * The conversation by its id. Its label is the channel: the name of a sender
 * comes from outside, and the agent gets it only through a read.
 */
function openConversation(
  thread: MailThread,
  whatsappCaseId: string | null,
  email: string,
): SurfaceRecord | null {
  if (whatsappCaseId !== null)
    return {
      kind: "whatsapp_conversation",
      id: whatsappCaseId,
      label: "WhatsApp",
    };
  return thread.kind === "closed"
    ? null
    : { kind: "email_thread", id: thread.threadId, label: email };
}
