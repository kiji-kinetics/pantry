import type { WhatsAppPhoneNumber } from "@kiji-kinetics/area-inbox-contract/server/connection-parts";
import { whatsappConnectorIdValue } from "@kiji-kinetics/area-inbox-contract/server/connector-ids";
import type { WhatsAppSettings } from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { IntegrationAccountId } from "@kiji-kinetics/kernel/ids";
import { mapInGroups } from "@kiji-kinetics/std";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { WhatsAppRuntimeStatus } from "../actors/connector-whatsapp-rpc";
import {
  listWhatsAppPhoneNumberAccounts,
  readWhatsAppIngressPolicy,
  readWhatsAppSettings,
  readWhatsAppSupportBinding,
  type WhatsAppIngressPolicy,
  type WhatsAppSupportBinding,
} from "../data/whatsapp";
import { findInboxConnector } from "../mail-inbox/agent-mailbox-connector";

const ACCOUNTS_AT_ONCE = 3;

type WhatsAppRuntime =
  | Readonly<{ kind: "read"; status: WhatsAppRuntimeStatus }>
  | Readonly<{ kind: "none" }>
  | Readonly<{ kind: "unreachable" }>;

type WhatsAppAccountSettings = Readonly<{
  account: WhatsAppPhoneNumber;
  policy: WhatsAppIngressPolicy;
  settings: WhatsAppSettings;
  binding: WhatsAppSupportBinding | null;
  runtime: WhatsAppRuntime;
}>;

export async function listWhatsAppAccountSettings(
  env: Pick<Env, "CONNECTOR">,
  scope: OrganisationExecutionScope,
): Promise<readonly WhatsAppAccountSettings[]> {
  const { database: db, organisationId } = scope;
  const accounts = await listWhatsAppPhoneNumberAccounts({
    db,
    organisationId,
  });
  return mapInGroups(accounts, ACCOUNTS_AT_ONCE, async (account) => {
    const { integrationAccountId } = account;
    const target = { db, organisationId, integrationAccountId };
    const [policy, binding, runtime] = await Promise.all([
      readWhatsAppIngressPolicy({ ...target, connectedAt: 0 }),
      readWhatsAppSupportBinding(target),
      readWhatsAppRuntime(env, scope, integrationAccountId),
    ]);
    return {
      account,
      policy,
      settings:
        policy.kind === "enabled" ? policy : await readWhatsAppSettings(target),
      binding: binding.ok ? binding.value : null,
      runtime,
    };
  });
}

export async function readWhatsAppRuntime(
  env: Pick<Env, "CONNECTOR">,
  scope: OrganisationExecutionScope,
  integrationAccountId: IntegrationAccountId,
): Promise<WhatsAppRuntime> {
  const connector = await findInboxConnector(
    env,
    scope,
    whatsappConnectorIdValue(integrationAccountId),
  );
  if (connector === null) return { kind: "none" };
  const inspected = await connector.stub.inspectWhatsAppRuntime();
  if (!inspected.ok) return { kind: "unreachable" };
  return inspected.value === null
    ? { kind: "none" }
    : { kind: "read", status: inspected.value };
}

export function pausedWhatsAppMessageId({
  processing,
}: Pick<WhatsAppRuntimeStatus, "processing">): string | null {
  return processing.kind === "paused" &&
    "providerMessageId" in processing.reason
    ? processing.reason.providerMessageId
    : null;
}
