import type { WhatsAppPhoneNumber } from "@kiji-kinetics/area-inbox-contract/server/connection-parts";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import {
  listWhatsAppPhoneNumberAccounts,
  readWhatsAppIngressPolicy,
  readWhatsAppSupportBinding,
  type WhatsAppIngressPolicy,
  type WhatsAppSupportBinding,
} from "../data/whatsapp";
import { mapInGroups } from "@kiji-kinetics/std";

const ACCOUNTS_AT_ONCE = 3;

/** One WhatsApp number, how its agent answers, and which agent it is. */
type WhatsAppAccountSettings = Readonly<{
  account: WhatsAppPhoneNumber;
  policy: WhatsAppIngressPolicy;
  binding: WhatsAppSupportBinding | null;
}>;

/** The WhatsApp numbers of the shop. The page and the agent's read use it. */
export async function listWhatsAppAccountSettings({
  database: db,
  organisationId,
}: OrganisationExecutionScope): Promise<readonly WhatsAppAccountSettings[]> {
  const accounts = await listWhatsAppPhoneNumberAccounts({
    db,
    organisationId,
  });
  return mapInGroups(accounts, ACCOUNTS_AT_ONCE, async (account) => {
    const target = {
      db,
      organisationId,
      integrationAccountId: account.integrationAccountId,
    };
    const [policy, binding] = await Promise.all([
      readWhatsAppIngressPolicy({ ...target, connectedAt: 0 }),
      readWhatsAppSupportBinding(target),
    ]);
    return { account, policy, binding: binding.ok ? binding.value : null };
  });
}
