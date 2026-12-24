// The Session part of the one-time read of a receipt (Plan 110, phase 5):
// one read-only transient turn that sees the photo of the receipt, and its
// answer as a read. The Session sets the instructions itself, and each model
// call checks again that the member and the model route did not change.
import type {
  EmbeddedHarnessModelUsage,
  RequestAuthority,
} from "@kiji-kinetics/contracts";
import type { Env } from "@kiji-kinetics/kernel/env";
import { parseOrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import { runTransientRead } from "@kiji-kinetics/agent/actors/session/transient-harness";
import type { TransientSessionExecution } from "@kiji-kinetics/agent/actors/session/support";
import type { SessionTransientHost } from "@kiji-kinetics/agent/actors/session/transient-host";
import type { TransientHarnessTurnInput } from "@kiji-kinetics/agent/actors/session/types";
import {
  digestModelRoute,
  resolveOrganisationModelRouteAtScope,
} from "@kiji-kinetics/agent/models/route";
import { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { readActiveOrganisationMembershipRevision } from "@kiji-kinetics/tenancy/data/control-plane";

import {
  RECEIPT_READ_INSTRUCTIONS,
  parseReceiptRead,
  type BooksReceiptRead,
} from "../receipt-read";

type ReadError = Readonly<{ code: string }>;

/** The read of one receipt photo, as the Organisation actor asks for it. */
export type TransientReceiptReadRequest = Omit<
  TransientHarnessTurnInput,
  "harnessInstructions" | "recordImages"
> &
  Readonly<{
    modelRouteDigest: string;
    receipt: Readonly<{ dataUrl: string; label: string }>;
  }>;

export type TransientReceiptReadReply = Readonly<{
  read: BooksReceiptRead;
  modelUsage: EmbeddedHarnessModelUsage;
}>;

/** The RPC of the Session for the Books; the class of the Worker gives it. */
export interface SessionBooksTurnsRpc {
  runTransientReceiptRead(
    input: TransientReceiptReadRequest,
  ): Promise<Result<TransientReceiptReadReply, ReadError>>;
}

export async function prepareTransientReceiptRead(
  host: SessionTransientHost,
  input: TransientReceiptReadRequest,
  transient: TransientSessionExecution,
): Promise<Result<TransientReceiptReadReply, ReadError>> {
  const result = await runTransientRead(
    host,
    transient,
    {
      ...input,
      harnessInstructions: RECEIPT_READ_INSTRUCTIONS,
      recordImages: [input.receipt],
      work: "receipt",
      readKind: "books_receipt_read_v1",
    },
    reauthorizeReceiptRead.bind(null, host.env, input),
  );
  if (!result.ok) return { ok: false, error: { code: result.error.code } };
  const read = parseReceiptRead(result.value.body);
  return read === null
    ? { ok: false, error: { code: "books_receipt_read_invalid" } }
    : { ok: true, value: { read, modelUsage: result.value.modelUsage } };
}

/**
 * The member (or the mailbox agent of a bill from the Inbox), the
 * Organisation and its model route are as they were. The mailbox agent's
 * own record was checked when its read took the assignment.
 */
async function reauthorizeReceiptRead(
  env: Env,
  input: Readonly<{
    requestAuthority: RequestAuthority;
    modelRouteDigest: string;
  }>,
): Promise<Result<null, ReadError>> {
  const changed = {
    ok: false as const,
    error: { code: "books_receipt_read_authority_changed" },
  };
  const authority = input.requestAuthority;
  if (authority.kind !== "control" && authority.kind !== "agent_mailbox")
    return changed;
  const organisationId = parseOrganisationId(authority.organisationId);
  if (!organisationId.ok) return changed;
  const scope = await OrganisationExecutionScope.resolve(
    env,
    organisationId.value,
  );
  if (!scope.ok) return changed;
  const revision = await readActiveOrganisationMembershipRevision({
    db: scope.value.database,
    organisationId: scope.value.organisationId,
  });
  if (authority.kind === "control" && revision !== authority.membershipRevision)
    return changed;
  const route = await resolveOrganisationModelRouteAtScope({
    env,
    scope: scope.value,
    now: Date.now(),
  });
  if (
    !route.ok ||
    (await digestModelRoute(route.value)) !== input.modelRouteDigest
  )
    return changed;
  return { ok: true, value: null };
}
