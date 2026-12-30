import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type {
  IntegrationAccountId,
  OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";

export type OperationalEmailTarget =
  | Readonly<{
      readonly kind: "customer_contact";
      readonly customerId: string;
      readonly contactId: string;
      readonly contactRevision: number;
      readonly selfTestId?: never;
      readonly address?: never;
      readonly supplierId?: never;
    }>
  | Readonly<{
      readonly kind: "supplier_contact";
      readonly supplierId: string;
      readonly contactId: string;
      readonly contactRevision: number;
      readonly selfTestId?: never;
      readonly address?: never;
      readonly customerId?: never;
    }>;

export type ContactEndpoint =
  | Readonly<{ channel: "gmail"; address: string; waId?: never }>
  | Readonly<{ channel: "whatsapp"; waId: string; address?: never }>;

export type VerifiedContactEndpoint = Readonly<{
  verificationId: string;
  revision: number;
  organisationId: OrganisationId;
  merchantId: string;
  integrationAccountId: IntegrationAccountId;
  target: OperationalEmailTarget;
  endpoint: ContactEndpoint;
}>;

export type VerifiedContactQuery = Readonly<{
  db: OrganisationDatabase;
  organisationId: OrganisationId;
  integrationAccountId: IntegrationAccountId;
}>;

type ListVerifiedContactEndpoints = (
  input: VerifiedContactQuery,
) => Promise<readonly VerifiedContactEndpoint[] | null>;

export type VerifiedContacts = Readonly<{
  listVerifiedContactEndpoints: ListVerifiedContactEndpoints;
}>;

export const verifiedContacts =
  definePort<VerifiedContacts>("verified_contacts");
