import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type {
  IntegrationAccountId,
  OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { OrganisationPlacementBindings } from "@kiji-kinetics/tenancy/organisation-execution-scope";

type EmailMailboxRoute = {
  readonly organisationId: OrganisationId;
  readonly integrationAccountId: IntegrationAccountId;
};

export type WhatsAppWebhookRoute = {
  readonly organisationId: string;
  readonly integrationAccountId: string;
  readonly credentialGeneration: number;
};

export type WhatsAppAdmissionRequest =
  | {
      readonly kind: "text_message";
      readonly customerWaId: string;
      readonly providerMessageId: string;
      readonly providerTimestamp: number;
      readonly body: string;
    }
  | {
      readonly kind: "unsupported_message";
      readonly customerWaId: string;
      readonly providerMessageId: string;
      readonly messageType: string;
    }
  | {
      readonly kind: "status";
      readonly whatsappMessageId: string;
      readonly status: "sent" | "delivered" | "read" | "failed";
      readonly statusAt: number;
      readonly failureCode: string | null;
    };

type FindEmailMailboxByAddress = (input: {
  readonly env: OrganisationPlacementBindings;
  readonly observedAddress: string;
}) => Promise<EmailMailboxRoute | null>;

type RouteWhatsAppWebhookAccount = (input: {
  readonly db: OrganisationDatabase;
  readonly wabaId: string;
  readonly phoneNumberId: string;
}) => Promise<WhatsAppWebhookRoute | null>;

export type ChannelIngress = Readonly<{
  findEmailMailboxByAddress: FindEmailMailboxByAddress;
  routeWhatsAppWebhookAccount: RouteWhatsAppWebhookAccount;
}>;

export const channelIngress = definePort<ChannelIngress>(
  "inbox_channel_ingress",
);
