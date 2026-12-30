import { hasExactKeys, isNonBlankString, isRecord } from "@kiji-kinetics/std";

export const EMAIL_REPLY_SENDER_NAME_MAX = 200;
export const EMAIL_REPLY_SUBJECT_MAX = 500;

export type EmailReplyHeadline = Readonly<{
  senderName: string;
  subject: string;
  receivedAt: number;
}>;

type EmailReplyHeadlineWire = Readonly<{
  sender_name: string;
  subject: string;
  received_at: number;
}>;

export function emailReplyHeadlineWire(
  headline: EmailReplyHeadline,
): EmailReplyHeadlineWire {
  return {
    sender_name: headline.senderName,
    subject: headline.subject,
    received_at: headline.receivedAt,
  };
}

export function parseEmailReplyHeadline(
  raw: unknown,
): EmailReplyHeadline | null {
  if (
    !isRecord(raw) ||
    !hasExactKeys(raw, ["sender_name", "subject", "received_at"]) ||
    !isNonBlankString(raw.sender_name) ||
    raw.sender_name.length > EMAIL_REPLY_SENDER_NAME_MAX ||
    typeof raw.subject !== "string" ||
    raw.subject.length > EMAIL_REPLY_SUBJECT_MAX ||
    typeof raw.received_at !== "number" ||
    !Number.isSafeInteger(raw.received_at) ||
    raw.received_at < 0
  )
    return null;
  return {
    senderName: raw.sender_name,
    subject: raw.subject,
    receivedAt: raw.received_at,
  };
}
