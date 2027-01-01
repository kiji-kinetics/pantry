import {
  parseMailboxSetupPlan,
  type MailboxSetupPlan,
} from "@kiji-kinetics/control-api";
import { controlRead } from "@kiji-kinetics/control/portal/control-client";
import { isRecord } from "@kiji-kinetics/std";

export async function readMailboxSetup(
  organisationId: string,
  accountId: string,
): Promise<MailboxSetupPlan> {
  const raw = await controlRead(
    `/v1/control/organisations/${encodeURIComponent(organisationId)}/agent-mailboxes/${encodeURIComponent(accountId)}/setup`,
  );
  const plan = isRecord(raw) ? parseMailboxSetupPlan(raw.setup) : null;
  if (plan === null) throw new Error("The mailbox setup cannot be read");
  return plan;
}
