import React from "react";
import { assertNever } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import type { MailInboxThreadMessage } from "@kiji-kinetics/control-api";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage, portalLocale } from "@kiji-kinetics/ui/language-state";

const THREAD_TEXT = defineMessages({
  en: {
    acknowledgementSent: "Automatic acknowledgement sent",
    fromMailbox: "From this mailbox",
    unknownSender: "Unknown sender",
    noReadableText: "This message has no readable text.",
    attachments: (names: string) =>
      `Attachments: ${names}. Open Gmail to download.`,
  },
  ja: {
    acknowledgementSent: "自動の受付返信を送信しました",
    fromMailbox: "このメールボックスから",
    unknownSender: "不明な送信者",
    noReadableText: "このメッセージには読めるテキストがありません。",
    attachments: (names) =>
      `添付ファイル: ${names}。ダウンロードするには Gmail を開いてください。`,
  },
});

type ThreadText = (typeof THREAD_TEXT)["en"];

const MAIL_ACKNOWLEDGEMENT =
  "Thanks for your email. We've received your message and will get back to you shortly.";

export type MailThreadDraft =
  | Readonly<{ kind: "none"; body?: never }>
  | Readonly<{ kind: "unread"; body?: never }>
  | Readonly<{ kind: "read"; body: string }>;

type Props = Readonly<{
  messages: readonly MailInboxThreadMessage[];
  addresses: readonly string[];
  draft: MailThreadDraft;
}>;

export function MailThreadMessages(props: Props): React.ReactNode {
  const text = useMessages(THREAD_TEXT);
  return visibleThreadMessages(props).map(
    renderThreadMessage.bind(null, text, props.addresses),
  );
}

function visibleThreadMessages(
  props: Props,
): readonly MailInboxThreadMessage[] {
  const { messages, addresses, draft } = props;
  switch (draft.kind) {
    case "none":
      return messages;
    case "unread": {
      const last = messages.at(-1);
      return last !== undefined && mayBeDraft(last, addresses)
        ? messages.slice(0, -1)
        : messages;
    }
    case "read": {
      const text = plainText(draft.body);
      let index = text === "" ? -1 : messages.length - 1;
      while (index >= 0 && plainText(messages[index]?.body ?? "") !== text)
        index -= 1;
      return index === -1
        ? messages
        : [...messages.slice(0, index), ...messages.slice(index + 1)];
    }
    default:
      return assertNever(draft);
  }
}

function mayBeDraft(
  message: MailInboxThreadMessage,
  addresses: readonly string[],
): boolean {
  return (
    !isAcknowledgement(message) &&
    (message.from === "" || isFromMailbox(message, addresses))
  );
}

function isFromMailbox(
  message: MailInboxThreadMessage,
  addresses: readonly string[],
): boolean {
  const sender = senderAddress(message.from);
  for (const address of addresses)
    if (address.trim().toLowerCase() === sender) return true;
  return false;
}

export function conversationSender(
  messages: readonly MailInboxThreadMessage[],
  addresses: readonly string[],
): string | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (
      message === undefined ||
      isAcknowledgement(message) ||
      isFromMailbox(message, addresses)
    )
      continue;
    const address = senderAddress(message.from);
    return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/u.test(address) ? address : null;
  }
  return null;
}

function senderAddress(from: string): string {
  const bracketed = /<([^<>]+)>\s*$/u.exec(from);
  return (bracketed?.[1] ?? from).trim().toLowerCase();
}

function isAcknowledgement(message: MailInboxThreadMessage): boolean {
  return oneLine(message.body) === MAIL_ACKNOWLEDGEMENT;
}

function plainText(text: string): string {
  return text.replaceAll("\r\n", "\n").trim();
}

function oneLine(text: string): string {
  return text.replaceAll(/\s+/gu, " ").trim();
}

function renderThreadMessage(
  text: ThreadText,
  addresses: readonly string[],
  message: MailInboxThreadMessage,
  index: number,
): React.ReactNode {
  if (isAcknowledgement(message))
    return (
      <p key={message.messageId} className="mail-inbox-own">
        <span className="mail-inbox-own-label">{text.acknowledgementSent}</span>
        <span className="visually-hidden">, </span>
        {renderTime(message)}
      </p>
    );
  const historyInThread = index > 0;
  if (isFromMailbox(message, addresses))
    return (
      <article
        key={message.messageId}
        className="mail-inbox-message"
        data-own="true"
      >
        <header className="mail-message-head">
          <h3>{text.fromMailbox}</h3>
          {renderTime(message)}
        </header>
        {renderBody(text, message, historyInThread)}
      </article>
    );
  const sender = senderParts(message.from);
  return (
    <article key={message.messageId} className="mail-inbox-message">
      <header className="mail-message-head">
        <h3>{sender.name}</h3>
        {sender.address === null ? null : (
          <span className="mail-message-address">{sender.address}</span>
        )}
        {renderTime(message)}
      </header>
      {renderBody(text, message, historyInThread)}
    </article>
  );
}

export function senderParts(
  from: string,
): Readonly<{ name: string; address: string | null }> {
  const bracketed = /^(.*?)\s*<([^<>]+)>\s*$/u.exec(from);
  if (bracketed === null)
    return {
      name: from.trim() || THREAD_TEXT[portalLanguage()].unknownSender,
      address: null,
    };
  const name = (bracketed[1] ?? "").replaceAll('"', "").trim();
  const address = (bracketed[2] ?? "").trim();
  return name === "" ? { name: address, address: null } : { name, address };
}

function renderTime(message: MailInboxThreadMessage): React.ReactNode {
  return (
    <time dateTime={new Date(message.receivedAt).toISOString()}>
      {formatMailDate(message.receivedAt)}
    </time>
  );
}

function renderBody(
  text: ThreadText,
  message: MailInboxThreadMessage,
  historyInThread: boolean,
): React.ReactNode {
  const { own, quoted } = splitQuotedHistory(message.body);
  return (
    <>
      <div className="mail-inbox-body">
        {own === "" ? text.noReadableText : linkedText(own)}
      </div>
      {quoted === null || historyInThread ? null : (
        <div className="mail-inbox-quoted">
          <div className="mail-inbox-body">{linkedText(quoted)}</div>
        </div>
      )}
      {message.attachmentNames.length > 0 ? (
        <p className="mail-inbox-note">
          {text.attachments(message.attachmentNames.join(", "))}
        </p>
      ) : null}
    </>
  );
}

const WEB_ADDRESS = /<?(https?:\/\/[^\s<>"]+)>?/gu;
const ADDRESS_TAIL = /[.,;:!?)\]]+$/u;

function linkedText(text: string): React.ReactNode {
  const parts: React.ReactNode[] = [];
  let at = 0;
  for (const match of text.matchAll(WEB_ADDRESS)) {
    const start = match.index;
    const raw = match[1] ?? "";
    const tail = match[0].startsWith("<")
      ? ""
      : (ADDRESS_TAIL.exec(raw)?.[0] ?? "");
    const href = raw.slice(0, raw.length - tail.length);
    let host: string;
    try {
      host = new URL(href).host.replace(/^www\./u, "");
    } catch {
      continue;
    }
    const before = text.slice(at, start);
    parts.push(before);
    if (before !== "" && !/\s$/u.test(before)) parts.push(" ");
    parts.push(
      <a
        key={start}
        className="mail-body-link"
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        title={href}
      >
        {host}
      </a>,
    );
    parts.push(tail);
    at = start + match[0].length;
  }
  if (at === 0) return text;
  parts.push(text.slice(at));
  return parts;
}

const HISTORY_RULE = /^\s*_{8,}\s*$/u;
const ORIGINAL_MESSAGE = /^\s*-{2,}\s*Original Message\s*-{2,}\s*$/iu;
const HEADER_FROM = /^\s*\*?From:\*?\s/iu;
const HEADER_NEXT = /^\s*\*?(?:Sent|Date|To):\*?\s/iu;
const ATTRIBUTION_START = /^\s*On\s/u;
const ATTRIBUTION_END = /\bwrote:\s*$/u;
const ADDRESS_ATTRIBUTION = /<[^\s<>@]+@[^\s<>]+>\s*[:：]\s*$/u;

function splitQuotedHistory(
  body: string,
): Readonly<{ own: string; quoted: string | null }> {
  const lines = body.replaceAll("\r\n", "\n").split("\n");
  for (let index = 0; index < lines.length; index += 1) {
    if (!startsHistory(lines, index)) continue;
    const own = lines.slice(0, index).join("\n").trimEnd();
    if (own.trim() === "") break;
    const start = HISTORY_RULE.test(lines[index] ?? "") ? index + 1 : index;
    return { own, quoted: lines.slice(start).join("\n").trim() };
  }
  return { own: body, quoted: null };
}

function startsHistory(lines: readonly string[], index: number): boolean {
  const line = lines[index] ?? "";
  const next = lines[index + 1] ?? "";
  if (ORIGINAL_MESSAGE.test(line) || ADDRESS_ATTRIBUTION.test(line))
    return true;
  if (HISTORY_RULE.test(line)) {
    const header = lines.slice(index + 1).find(isNotBlank);
    return header !== undefined && HEADER_FROM.test(header);
  }
  if (HEADER_FROM.test(line)) return HEADER_NEXT.test(next);
  if (ATTRIBUTION_START.test(line))
    return ATTRIBUTION_END.test(line) || ATTRIBUTION_END.test(next);
  return line.startsWith(">") && lines.slice(index).every(isQuoteOrBlank);
}

function isNotBlank(line: string): boolean {
  return line.trim() !== "";
}

function isQuoteOrBlank(line: string): boolean {
  return line.trim() === "" || line.startsWith(">");
}

export function formatMailDate(timestamp: number): string {
  return new Intl.DateTimeFormat(portalLocale(), {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(timestamp);
}

export function formatListDate(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  if (date.toDateString() === now.toDateString())
    return new Intl.DateTimeFormat(portalLocale(), {
      timeStyle: "short",
    }).format(date);
  return new Intl.DateTimeFormat(
    portalLocale(),
    date.getFullYear() === now.getFullYear()
      ? { month: "short", day: "numeric" }
      : { dateStyle: "short" },
  ).format(date);
}
