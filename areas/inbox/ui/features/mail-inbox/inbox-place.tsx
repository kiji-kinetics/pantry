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

export type InboxView = PortalPageTab<"inbox">;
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

export function listsChannels(scope: InboxPlaceState["scope"]): boolean {
  return scope === "inbox" || scope === "done";
}

export function InboxPlace(
  props: Readonly<{
    state: InboxPlaceState;
    whatsappCaseId: string | null;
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
