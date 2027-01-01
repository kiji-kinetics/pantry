import type { MailSenderLink } from "@kiji-kinetics/control-api";
import {
  authorizeOrganisationRequest,
  memberReader,
} from "@kiji-kinetics/control/worker/authorization";
import {
  controlError,
  controlJson,
  readBoundedJsonRecord,
} from "@kiji-kinetics/control/worker/http";
import type { Env } from "@kiji-kinetics/kernel/env";
import { parseIntegrationAccountId } from "@kiji-kinetics/kernel/ids";
import {
  readSenderSupplier,
  senderLinkAddress,
} from "../../mail-inbox/sender-supplier-link";
import { readSupplierRecord } from "../../mail-inbox/supplier-record";

export async function handleAgentMailboxSenderLinkRead(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  integrationAccountIdRaw: string,
): Promise<Response> {
  if (request.method !== "POST") return controlError("method_not_allowed", 405);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    "viewer",
    true,
    "disclose",
  );
  if (!authorized.ok) return authorized.response;
  const accountId = parseIntegrationAccountId(integrationAccountIdRaw);
  if (!accountId.ok) return controlError("agent_mailbox_missing", 404);
  const body = await readBoundedJsonRecord(request, 1_024);
  const address =
    body !== null &&
    Object.keys(body).length === 1 &&
    typeof body.address === "string"
      ? senderLinkAddress(body.address)
      : null;
  if (address === null) return controlError("mailbox_sender_link_invalid", 422);
  const reader = memberReader(authorized);
  const read = await readSenderSupplier(env, reader, accountId.value, address);
  if (read.kind !== "read")
    return read.kind === "missing"
      ? controlError("agent_mailbox_missing", 404)
      : controlError("mailbox_sender_link_unavailable", 503);
  const { supplierId } = read;
  const link: MailSenderLink = {
    supplier:
      supplierId === null
        ? null
        : {
            supplierId,
            name:
              (await readSupplierRecord(env, reader, supplierId)).name ?? null,
          },
  };
  return controlJson({ ok: true, link });
}
