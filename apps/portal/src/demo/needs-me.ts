import type {
  NeedsMeView,
  NeedsMeWaiting,
} from "@kiji-kinetics/control-api/portal/needs-me";
import { ok, type DemoArea } from "./answers";
import { waitingBookDrafts } from "./books";
import { devicesThatNeedAttention } from "./devices";
import { inboxWaiting } from "./inbox";

export const needsMeArea: DemoArea = (request) => {
  if (request.path !== "/reads/needs_me.read") return null;
  const inbox = inboxWaiting();
  const kinds = [
    ["device_fault", "devices", devicesThatNeedAttention(request.shop)],
    ["whatsapp_chat", "inbox", inbox.chats],
    ["email_reply", "inbox", inbox.emails],
    ["books_draft", "books", waitingBookDrafts(Date.now())],
  ] as const;
  const view: NeedsMeView = {
    waiting: kinds.flatMap(([kind, page, count]): NeedsMeWaiting[] =>
      count === 0
        ? []
        : [{ kind, page, youMayAct: true, count, atLeast: false }],
    ),
    notRead: [],
  };
  return ok({ view });
};
