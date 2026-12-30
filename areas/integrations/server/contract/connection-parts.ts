import type {
  MailboxConnectionPart,
  WhatsAppConnectionPart,
} from "@kiji-kinetics/area-inbox-contract/server/connection-parts";
import { definePort } from "@kiji-kinetics/kernel/port";

export type ConnectionParts = Readonly<{
  mailbox: MailboxConnectionPart;
  whatsapp: WhatsAppConnectionPart;
}>;

export const connectionParts = definePort<ConnectionParts>("connection_parts");
