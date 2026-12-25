import type {
  NeedsMeView,
  NeedsMeWaiting,
} from "@kiji-kinetics/control-api/portal/needs-me";
import { ok, type DemoArea } from "./answers";
import { waitingBookDrafts } from "./books";
import { devicesThatNeedAttention } from "./devices";
import { inboxWaiting } from "./inbox";

/**
 * "What needs me" of the example shop (`needs_me.read`): the kinds that
 * Today lists from it. Each number comes from the data of its own page, so a
 * row of Today and the page that it opens agree. No step, permission request
 * or card waits in the example shop.
 */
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
