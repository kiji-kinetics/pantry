import type { EmailReplyDisposition } from "../actors/connector-email";

export function mailboxReplyDisposition(
  input: Readonly<{
    chosen: EmailReplyDisposition;
    verifiedSender: boolean;
    readOtherRecords: boolean;
  }>,
): EmailReplyDisposition {
  return input.chosen === "reply_now" &&
    input.verifiedSender &&
    !input.readOtherRecords
    ? "reply_now"
    : "approval_required";
}
