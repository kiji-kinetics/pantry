import { inboxConversationsRead } from "./conversations";
import {
  mailboxesRead,
  mailRulesRead,
  mailSenderSupplierRead,
} from "./mailboxes";
import { outgoingEmailsRead } from "./outgoing-emails";
import { whatsappAccountsRead } from "./whatsapp-accounts";

/** The reads of Inbox (FND-12), in the order of the tool list. */
export const INBOX_READS = [
  inboxConversationsRead,
  mailboxesRead,
  mailRulesRead,
  mailSenderSupplierRead,
  whatsappAccountsRead,
  outgoingEmailsRead,
] as const;
