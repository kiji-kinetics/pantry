import type { SlackMessageTrigger } from "./events";

export type SupplierPayoutQuery =
  | Readonly<{ kind: "outstanding" }>
  | Readonly<{ kind: "supplier"; supplierId: string }>;

type SlackPayoutCommandCandidate = Readonly<{
  trigger: SlackMessageTrigger;
  text: string;
}>;

const SLACK_MENTION = String.raw`(?:<@[A-Z0-9]+(?:\|[^>\r\n]+)?>|@[A-Za-z0-9._-]+)`;
const LEAD = String.raw`^(?:${SLACK_MENTION}[ \t]+)?(?:(?:please|pls)[ \t]+)?`;

const OUTSTANDING_PATTERN = new RegExp(
  [
    LEAD,
    String.raw`(?:(?:can|could|would|will)[ \t]+you[ \t]+)?`,
    String.raw`(?:show|list|what(?:'s| is| are)?)[ \t]+`,
    String.raw`(?:the[ \t]+)?`,
    String.raw`(?:outstanding[ \t]+|pending[ \t]+|open[ \t]+)?`,
    String.raw`supplier[ \t]+payouts?`,
    String.raw`[.!?]*$`,
  ].join(""),
  "i",
);

const SUPPLIER_PATTERN = new RegExp(
  [
    LEAD,
    String.raw`(?:(?:can|could|would|will)[ \t]+you[ \t]+)?`,
    String.raw`(?:show|list)[ \t]+`,
    String.raw`(?:the[ \t]+)?payouts?[ \t]+(?:for|to)[ \t]+`,
    String.raw`(supplier_[A-Za-z0-9_-]{1,120})`,
    String.raw`[.!?]*$`,
  ].join(""),
  "i",
);

export function parseSupplierPayoutQuery(
  message: SlackPayoutCommandCandidate,
): SupplierPayoutQuery | null {
  if (message.trigger === "edit") return null;
  const text = message.text.trim();
  const supplier = SUPPLIER_PATTERN.exec(text);
  if (supplier !== null && supplier[1] !== undefined) {
    return { kind: "supplier", supplierId: supplier[1] };
  }
  return OUTSTANDING_PATTERN.test(text) ? { kind: "outstanding" } : null;
}
