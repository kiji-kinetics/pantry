import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import { sha256Hex } from "@kiji-kinetics/std";
import type { Env } from "@kiji-kinetics/kernel/env";

import {
  listCurrentEndpointVerificationIds,
  publishContactVerification,
  readEndpointVerificationStanding,
  readLatestContactVerification,
} from "../data/contact-verification";
import {
  registerOperationalEmailContact,
  type OperationalEmailTarget,
} from "../data/email-operational";
import { readEmailMailboxAccount } from "../data/email-mailbox";
import { mailReaderAuthority } from "./mail-rules";
import type {
  IntegrationAccountId,
  OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import type { Variant } from "@kiji-kinetics/type-utils";

type SenderAddress = Readonly<{
  db: OrganisationDatabase;
  organisationId: OrganisationId;
  integrationAccountId: IntegrationAccountId;
  address: string;
}>;

type SenderSupplier =
  | Readonly<{ kind: "read"; supplierId: string | null }>
  | Readonly<{ kind: "missing" }>
  | Readonly<{ kind: "unavailable" }>;

type SenderSupplierChange =
  | Readonly<{ kind: "saved"; verificationId: string; revision: number }>
  | Readonly<{ kind: "linked_elsewhere" }>
  | Readonly<{ kind: "unavailable" }>;

const SENDER_LINK_EVIDENCE = "portal:inbox:link_sender_to_supplier";

export function senderLinkAddress(raw: string): string | null {
  const address = raw.trim().toLowerCase();
  return address.length >= 3 &&
    address.length <= 320 &&
    /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/u.test(address)
    ? address
    : null;
}

async function senderLinkVerificationId(
  integrationAccountId: IntegrationAccountId,
  address: string,
): Promise<string> {
  return `mailbox_sender:${await sha256Hex(`${integrationAccountId}\u0000${address}`)}`;
}

async function senderContactTarget(
  supplierId: string,
  address: string,
): Promise<Variant<OperationalEmailTarget, "supplier_contact">> {
  return {
    kind: "supplier_contact",
    supplierId,
    contactId: `mailbox_sender_${await sha256Hex(address)}`,
    contactRevision: 1,
  };
}

export async function readSenderSupplier(
  env: Env,
  reader: Parameters<typeof mailReaderAuthority>[1],
  integrationAccountId: IntegrationAccountId,
  address: string,
): Promise<SenderSupplier> {
  const target = {
    db: reader.executionScope.database,
    organisationId: reader.organisationId,
    integrationAccountId,
  };
  if (
    (await mailReaderAuthority(env, reader, integrationAccountId)) === null ||
    !(await readEmailMailboxAccount(target)).ok
  )
    return { kind: "missing" };
  try {
    const standing = await readEndpointVerificationStanding({
      ...target,
      endpoint: { channel: "gmail", address },
    });
    if (standing.kind === "unreadable") return { kind: "unavailable" };
    const linked = standing.endpoint?.target;
    return {
      kind: "read",
      supplierId:
        linked?.kind === "supplier_contact" ? linked.supplierId : null,
    };
  } catch {
    return { kind: "unavailable" };
  }
}

export async function setSenderSupplier(
  input: SenderAddress &
    Readonly<{
      actorId: string;
      supplierId: string | null;
      commandId: string;
      now: number;
    }>,
): Promise<SenderSupplierChange> {
  const { db, organisationId, integrationAccountId, address, supplierId } =
    input;
  const shop = { db, organisationId };
  const endpoint = { channel: "gmail" as const, address };
  const verificationId = await senderLinkVerificationId(
    integrationAccountId,
    address,
  );
  try {
    const current = await listCurrentEndpointVerificationIds({
      ...shop,
      integrationAccountId,
      endpoint,
    });
    if (current.some((id) => id !== verificationId))
      return { kind: "linked_elsewhere" };
    const latest = await readLatestContactVerification({
      ...shop,
      verificationId,
    });
    const command = {
      commandId: input.commandId,
      verificationId,
      expectedRevision: latest?.revision ?? 0,
    };
    const publish = async (
      change: Parameters<typeof publishContactVerification>[0]["command"],
    ): Promise<SenderSupplierChange> => {
      const published = await publishContactVerification({
        ...shop,
        actorId: input.actorId,
        now: input.now,
        command: change,
      });
      return published.ok
        ? {
            kind: "saved",
            verificationId,
            revision: published.value.revision,
          }
        : { kind: "unavailable" };
    };
    if (supplierId === null)
      return latest === null || latest.state === "revoked"
        ? { kind: "saved", verificationId, revision: latest?.revision ?? 0 }
        : await publish({ kind: "revoke", ...command });
    const target = await senderContactTarget(supplierId, address);
    const contact = await registerOperationalEmailContact({
      ...shop,
      target,
      address,
      displayName: null,
      state: "active",
      relationshipState: "active",
      now: input.now,
    });
    if (!contact.ok)
      return {
        kind:
          contact.error.code === "email_operational_directory_write_failed"
            ? "unavailable"
            : "linked_elsewhere",
      };
    return await publish({
      kind: "verify",
      ...command,
      integrationAccountId,
      target,
      endpoint,
      evidenceRef: SENDER_LINK_EVIDENCE,
    });
  } catch {
    return { kind: "unavailable" };
  }
}
