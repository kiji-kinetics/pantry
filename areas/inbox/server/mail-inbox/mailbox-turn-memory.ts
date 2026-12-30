import type { MemoryApplicability } from "@kiji-kinetics/control-api";
import {
  parseEntityRef,
  SUPPLIER_ENTITY_TYPE_ID,
} from "@kiji-kinetics/commerce-client";

import type {
  TurnMemoryRead,
  TurnMemoryReader,
  TurnMemoryReadRequest,
} from "@kiji-kinetics/agent/context/assembly/index";
import { readVerifiedMessageSender } from "./verified-sender";
import type { Env } from "@kiji-kinetics/kernel/env";
import type {
  CaseId,
  IntegrationAccountId,
  OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { memoryService } from "@kiji-kinetics/area-brain-contract/server/memory/memory-service";
import type { TurnDestination } from "@kiji-kinetics/agent/context/assembly/index";

export function createMailboxTurnMemoryReader(
  input: Readonly<{
    env: Env;
    execution: OrganisationExecutionScope;
    organisationId: OrganisationId;
    integrationAccountId: IntegrationAccountId;
    caseId: CaseId;
    messageId: string;
    skillIds: readonly string[];
    destinationMayReceive: TurnDestination;
    now: number;
  }>,
): TurnMemoryReader {
  return { read: readMailboxTurnMemory.bind(null, input) };
}

async function readMailboxTurnMemory(
  input: Parameters<typeof createMailboxTurnMemoryReader>[0],
  request: TurnMemoryReadRequest,
): Promise<TurnMemoryRead> {
  const applicability: MemoryApplicability[] = input.skillIds.map(
    (skillId) => ({ kind: "skill", skillId }),
  );
  const supplier = await readMailboxSupplierScope(input);
  if (supplier.kind === "unreadable") return { kind: "unavailable" };
  if (supplier.kind === "supplier") applicability.push(supplier.scope);
  return memoryService
    .use()
    .createTurnMemoryReader({
      env: input.env,
      execution: input.execution,
      organisationId: input.organisationId,
      subjects: { applicability },
      destinationMayReceive: input.destinationMayReceive,
      now: input.now,
    })
    .read(request);
}

type VerifiedSupplier =
  | Readonly<{
      kind: "supplier";
      scope: MemoryApplicability;
      verification: Readonly<{ verificationId: string; revision: number }>;
    }>
  | Readonly<{
      kind: "none" | "unreadable";
      scope?: never;
      verification?: never;
    }>;

export async function readMailboxSupplierScope(
  input: Pick<
    Parameters<typeof createMailboxTurnMemoryReader>[0],
    | "execution"
    | "organisationId"
    | "integrationAccountId"
    | "caseId"
    | "messageId"
  >,
): Promise<VerifiedSupplier> {
  const sender = await readVerifiedMessageSender({
    db: input.execution.database,
    organisationId: input.organisationId,
    integrationAccountId: input.integrationAccountId,
    caseId: input.caseId,
    messageId: input.messageId,
  });
  if (sender.kind !== "supplier") return { kind: sender.kind };
  let entity;
  try {
    entity = parseEntityRef({
      origin: "custom",
      typeId: SUPPLIER_ENTITY_TYPE_ID,
      entityId: sender.endpoint.target.supplierId,
    });
  } catch {
    return { kind: "unreadable" };
  }
  return {
    kind: "supplier",
    scope: {
      kind: "commerce_entity",
      merchantId: sender.endpoint.merchantId,
      entity,
    },
    verification: {
      verificationId: sender.endpoint.verificationId,
      revision: sender.endpoint.revision,
    },
  };
}
