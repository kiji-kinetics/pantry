import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import { sha256Hex } from "@kiji-kinetics/std";
import type { MemberReader } from "@kiji-kinetics/control/worker/authorization";
import type { Env } from "@kiji-kinetics/kernel/env";

import {
  listCurrentEndpointVerificationIds,
  publishContactVerification,
  readContactVerificationStanding,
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
import type { Result } from "@kiji-kinetics/kernel/result";
import type { Variant } from "@kiji-kinetics/type-utils";

type SenderSupplierLinkState = Readonly<{
  supplierId: string | null;
  revision: number;
}>;

type SenderSupplierLinkError = Readonly<{
  code:
    | "mailbox_sender_link_changed"
    | "mailbox_sender_link_conflict"
    | "mailbox_sender_link_unavailable";
}>;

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
  reader: MemberReader,
  integrationAccountId: IntegrationAccountId,
  address: string,
): Promise<
  | Readonly<{ kind: "read"; link: SenderSupplierLinkState }>
  | Readonly<{ kind: "missing" | "unavailable" }>
> {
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
  const link = await readSenderSupplierLink({ ...target, address });
  return link.ok ? { kind: "read", link: link.value } : { kind: "unavailable" };
}

async function readSenderSupplierLink(
  input: Readonly<{
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    integrationAccountId: IntegrationAccountId;
    address: string;
  }>,
): Promise<Result<SenderSupplierLinkState, SenderSupplierLinkError>> {
  try {
    const [standing, own] = await Promise.all([
      readEndpointVerificationStanding({
        db: input.db,
        organisationId: input.organisationId,
        integrationAccountId: input.integrationAccountId,
        endpoint: { channel: "gmail", address: input.address },
      }),
      readLatestContactVerification({
        db: input.db,
        organisationId: input.organisationId,
        verificationId: await senderLinkVerificationId(
          input.integrationAccountId,
          input.address,
        ),
      }),
    ]);
    if (standing.kind === "unreadable") return unavailable();
    const target = standing.endpoint?.target;
    return {
      ok: true,
      value: {
        supplierId:
          target?.kind === "supplier_contact" ? target.supplierId : null,
        revision: own?.revision ?? 0,
      },
    };
  } catch {
    return unavailable();
  }
}

export async function linkSenderToSupplier(
  input: Readonly<{
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    integrationAccountId: IntegrationAccountId;
    actorId: string;
    address: string;
    supplierId: string;
    expectedRevision: number;
    commandId: string;
    now: number;
  }>,
): Promise<
  Result<
    Readonly<{ verificationId: string; revision: number }>,
    SenderSupplierLinkError
  >
> {
  const endpoint = { channel: "gmail" as const, address: input.address };
  const verificationId = await senderLinkVerificationId(
    input.integrationAccountId,
    input.address,
  );
  const target = await senderContactTarget(input.supplierId, input.address);
  try {
    const current = await listCurrentEndpointVerificationIds({
      db: input.db,
      organisationId: input.organisationId,
      integrationAccountId: input.integrationAccountId,
      endpoint,
    });
    if (current.some((id) => id !== verificationId))
      return failure("mailbox_sender_link_conflict");
    const latest = await readLatestContactVerification({
      db: input.db,
      organisationId: input.organisationId,
      verificationId,
    });
    if (
      latest !== null &&
      latest.state === "verified" &&
      latest.integrationAccountId === input.integrationAccountId &&
      sameTarget(latest.target, target)
    ) {
      const standing = await readContactVerificationStanding({
        db: input.db,
        organisationId: input.organisationId,
        verificationId,
        expectedRevision: latest.revision,
      });
      if (standing.kind === "verified")
        return {
          ok: true,
          value: { verificationId, revision: latest.revision },
        };
    }
    const contact = await registerOperationalEmailContact({
      db: input.db,
      organisationId: input.organisationId,
      target,
      address: input.address,
      displayName: null,
      state: "active",
      relationshipState: "active",
      now: input.now,
    });
    if (!contact.ok)
      return failure(
        contact.error.code === "email_operational_directory_write_failed"
          ? "mailbox_sender_link_unavailable"
          : "mailbox_sender_link_conflict",
      );
    const verified = await publishContactVerification({
      db: input.db,
      organisationId: input.organisationId,
      actorId: input.actorId,
      now: input.now,
      command: {
        kind: "verify",
        commandId: input.commandId,
        verificationId,
        expectedRevision: input.expectedRevision,
        integrationAccountId: input.integrationAccountId,
        target,
        endpoint,
        evidenceRef: SENDER_LINK_EVIDENCE,
      },
    });
    if (!verified.ok)
      return failure(
        verified.error.code === "contact_verification_conflict"
          ? "mailbox_sender_link_changed"
          : "mailbox_sender_link_unavailable",
      );
    return {
      ok: true,
      value: { verificationId, revision: verified.value.revision },
    };
  } catch {
    return failure("mailbox_sender_link_unavailable");
  }
}

function sameTarget(
  left: OperationalEmailTarget,
  right: Variant<OperationalEmailTarget, "supplier_contact">,
): boolean {
  return (
    left.kind === "supplier_contact" &&
    left.supplierId === right.supplierId &&
    left.contactId === right.contactId &&
    left.contactRevision === right.contactRevision
  );
}

function unavailable(): Result<never, SenderSupplierLinkError> {
  return failure("mailbox_sender_link_unavailable");
}

function failure(
  code: SenderSupplierLinkError["code"],
): Result<never, SenderSupplierLinkError> {
  return { ok: false, error: { code } };
}
