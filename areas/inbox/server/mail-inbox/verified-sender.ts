import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import {
  readContactVerificationStanding,
  type ContactEndpoint,
  type VerifiedContactEndpoint,
} from "../data/contact-verification";
import { readEmailMessageReceiptContact } from "../data/email-mailbox";
import type { OperationalEmailTarget } from "@kiji-kinetics/area-inbox-contract/server/verified-contacts";
import type {
  CaseId,
  IntegrationAccountId,
  OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import { digestCanonical } from "@kiji-kinetics/authority/policy/information-flow/digest";
import type { FlowRecipient } from "@kiji-kinetics/authority/policy/information-flow/types";
import type { Variant } from "@kiji-kinetics/type-utils";

type VerifiedSupplierEndpoint = Omit<
  VerifiedContactEndpoint,
  "target" | "endpoint"
> &
  Readonly<{
    target: Variant<OperationalEmailTarget, "supplier_contact">;
    endpoint: Extract<ContactEndpoint, { channel: "gmail" }>;
  }>;

type VerifiedMessageSender =
  | Readonly<{ kind: "supplier"; endpoint: VerifiedSupplierEndpoint }>
  | Readonly<{ kind: "none" | "unreadable"; endpoint?: never }>;

export async function readVerifiedMessageSender(
  input: Readonly<{
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    integrationAccountId: IntegrationAccountId;
    caseId: CaseId;
    messageId: string;
  }>,
): Promise<VerifiedMessageSender> {
  const bound = await readEmailMessageReceiptContact({
    db: input.db,
    organisationId: input.organisationId,
    integrationAccountId: input.integrationAccountId,
    providerMessageId: input.messageId,
    caseId: input.caseId,
  });
  if (bound === null) return { kind: "none" };
  const standing = await readContactVerificationStanding({
    db: input.db,
    organisationId: input.organisationId,
    verificationId: bound.verificationId,
    expectedRevision: bound.verificationRevision,
  });
  if (standing.kind === "unreadable") return { kind: "unreadable" };
  if (standing.kind !== "verified") return { kind: "none" };
  const verified = standing.endpoint;
  const { target, endpoint } = verified;
  if (
    verified.integrationAccountId !== input.integrationAccountId ||
    endpoint.channel !== "gmail" ||
    target.kind !== "supplier_contact"
  )
    return { kind: "none" };
  return { kind: "supplier", endpoint: { ...verified, target, endpoint } };
}

export async function supplierReplyRecipient(
  endpoint: VerifiedSupplierEndpoint,
): Promise<FlowRecipient> {
  return {
    organisationId: endpoint.organisationId,
    merchantId: endpoint.merchantId,
    integrationAccountId: endpoint.integrationAccountId,
    partyKind: "supplier",
    partyId: endpoint.target.supplierId,
    contactId: endpoint.target.contactId,
    contactRevision: endpoint.target.contactRevision,
    verificationId: endpoint.verificationId,
    verificationRevision: endpoint.revision,
    endpointDigest: await digestCanonical(endpoint.endpoint.address),
    purpose: "supplier_reply",
  };
}

export async function readEmailReplyRecipient(
  input: Parameters<typeof readVerifiedMessageSender>[0],
): Promise<FlowRecipient | null> {
  const sender = await readVerifiedMessageSender(input);
  return sender.kind === "supplier"
    ? supplierReplyRecipient(sender.endpoint)
    : null;
}
