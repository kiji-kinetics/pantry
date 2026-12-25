import type {
  NeedsMeKind,
  NeedsMeView,
  NeedsMeWaiting,
} from "@kiji-kinetics/control-api/portal/needs-me";
import { defineMessages } from "@kiji-kinetics/std/language";
import { workspacePagePath } from "@kiji-kinetics/ui/route";

/*
 * The work that waits on another page and that no block of Today reads: one
 * row for each kind, with its number and the page that takes the answer. The
 * rows come from "what needs me" (`needs_me.read`, FND-12), the read that
 * Sous Chef answers from, so the page and the agent name the same work.
 */

/** The kinds of this file, in the order of their rows. */
const DESK_KINDS = [
  "held_step",
  "permission_request",
  "card_draft",
  "email_reply",
  "whatsapp_chat",
  "books_draft",
] as const satisfies readonly NeedsMeKind[];
const PROBLEM_KINDS = [
  "device_fault",
] as const satisfies readonly NeedsMeKind[];
type RowKind = (typeof DESK_KINDS | typeof PROBLEM_KINDS)[number];

export const WAITING_MESSAGES = defineMessages({
  en: {
    /** The name of these rows in "… could not be read". */
    name: "The work on other pages",
    answer: "Answer",
    check: "Check",
    title: {
      held_step: "Agent steps to allow or deny",
      permission_request: "Permission requests to allow or deny",
      card_draft: "Cards to confirm in your chats",
      email_reply: "Emails to review before they go out",
      whatsapp_chat: "WhatsApp chats that wait for you",
      books_draft: "Entries of the books to check",
      device_fault: "Devices that need attention",
    } satisfies Record<RowKind, string>,
    /** The rows of a person whose role may only read them. */
    yourRequests: "Your permission requests",
    ownerDecides: "An owner or an admin decides them.",
    anotherPerson: "Another person must do this. Your role can only read it.",
    /** The number of a store that holds more than the read looked at. */
    atLeast: (count: number) => `${count}+`,
    notChecked: (kinds: readonly string[]) =>
      `Could not be checked: ${kinds.join(", ")}`,
    short: {
      held_step: "agent steps",
      permission_request: "permission requests",
      card_draft: "cards of your chats",
      email_reply: "emails to review",
      whatsapp_chat: "WhatsApp chats",
      books_draft: "the books",
      device_fault: "devices",
    } satisfies Record<RowKind, string>,
  },
  ja: {
    name: "ほかのページの作業",
    answer: "返信",
    check: "確認",
    title: {
      held_step: "許可または拒否するエージェントの手順",
      permission_request: "許可または拒否する権限リクエスト",
      card_draft: "チャットで確認待ちのカード",
      email_reply: "送信前に確認するメール",
      whatsapp_chat: "対応待ちの WhatsApp チャット",
      books_draft: "確認待ちの帳簿の記帳",
      device_fault: "対応が必要なデバイス",
    },
    yourRequests: "あなたの権限リクエスト",
    ownerDecides: "所有者または管理者が判断します。",
    anotherPerson:
      "ほかの担当者の対応が必要です。あなたの役割では表示のみできます。",
    atLeast: (count) => `${count}件以上`,
    notChecked: (kinds) => `確認できませんでした: ${kinds.join("、")}`,
    short: {
      held_step: "エージェントの手順",
      permission_request: "権限リクエスト",
      card_draft: "チャットのカード",
      email_reply: "確認するメール",
      whatsapp_chat: "WhatsApp チャット",
      books_draft: "帳簿",
      device_fault: "デバイス",
    },
  },
});

type WaitingMessages = (typeof WAITING_MESSAGES)["en"];

/** The state of the read, as `useLatestRead` gives it. */
type WaitingRead =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "failed" }>
  | Readonly<{ kind: "ready"; value: NeedsMeView }>;

/**
 * One row, as a `WorkList` takes it (`WorkListRow`). This file names the type
 * itself, so that a journey can load it with no code of the page.
 */
type WaitingRow = Readonly<{
  id: string;
  title: string;
  kind?: string;
  note: string | null;
  amount: string | null;
  quiet: boolean;
  action: Readonly<{ kind: "open"; label: string; to: string }> | null;
  problem: null;
}>;

type WaitingLinks = Readonly<{
  organisationHandle: string;
  workspaceHandle: string;
}>;

type WaitingWords = Readonly<{
  messages: WaitingMessages;
  /** The kind of a row that waits for a yes: "Approve". */
  approve: string;
  /** The action of each row: "Open". */
  open: string;
}>;

/**
 * The rows of Today from "what needs me": `desk` is what the person decides,
 * answers and checks, and `problems` is what went wrong. A failed read is one
 * row of `desk`, and a kind whose store did not answer is one row of
 * `problems`: neither looks like a day with no work.
 */
export function waitingRows(
  links: WaitingLinks,
  words: WaitingWords,
  read: WaitingRead,
): Readonly<{
  desk:
    | Readonly<{ kind: "loading" }>
    | Readonly<{ kind: "unavailable" }>
    | Readonly<{ kind: "ready"; rows: readonly WaitingRow[] }>;
  problems: readonly WaitingRow[];
}> {
  if (read.kind === "loading")
    return { desk: { kind: "loading" }, problems: [] };
  if (read.kind === "failed")
    return { desk: { kind: "unavailable" }, problems: [] };
  const { waiting, notRead } = read.value;
  const { messages } = words;
  const rowsOf = (kinds: readonly RowKind[]): readonly WaitingRow[] =>
    kinds.flatMap((kind) => {
      const entry = waiting.find((one) => one.kind === kind);
      return entry === undefined || entry.count === 0
        ? []
        : [waitingRow(links, words, kind, entry)];
    });
  const unread = [...DESK_KINDS, ...PROBLEM_KINDS].filter((kind) =>
    notRead.includes(kind),
  );
  return {
    desk: { kind: "ready", rows: rowsOf(DESK_KINDS) },
    problems: [
      ...rowsOf(PROBLEM_KINDS),
      ...(unread.length === 0
        ? []
        : [
            {
              id: "needs_me:not_read",
              title: messages.notChecked(
                unread.map((kind) => messages.short[kind]),
              ),
              note: null,
              amount: null,
              quiet: false,
              action: null,
              problem: null,
            },
          ]),
    ],
  };
}

function waitingRow(
  links: WaitingLinks,
  { messages, approve, open }: WaitingWords,
  kind: RowKind,
  entry: NeedsMeWaiting,
): WaitingRow {
  const own = kind === "permission_request" && !entry.youMayAct;
  return {
    id: `needs_me:${kind}`,
    title: own ? messages.yourRequests : messages.title[kind],
    ...(kind === "whatsapp_chat"
      ? { kind: messages.answer }
      : kind === "books_draft"
        ? { kind: messages.check }
        : kind === "device_fault"
          ? {}
          : { kind: approve }),
    note: entry.youMayAct
      ? null
      : own
        ? messages.ownerDecides
        : messages.anotherPerson,
    amount: entry.atLeast ? messages.atLeast(entry.count) : String(entry.count),
    quiet: false,
    action: {
      kind: "open",
      label: open,
      to: workspacePagePath(
        links.organisationHandle,
        links.workspaceHandle,
        entry.page,
      ),
    },
    problem: null,
  };
}
