import type { MailRule } from "@kiji-kinetics/control-api";
import { assertNever } from "@kiji-kinetics/std";
import { inboxText } from "./inbox-messages";

export function mailRuleLabel(rule: MailRule): string {
  switch (rule.kind) {
    case "categorize":
      return rule.category;
    case "prioritize":
      return inboxText().important;
    case "investigate_supplier_delay":
      return inboxText().supplierDelayReply;
    default:
      return assertNever(rule);
  }
}
