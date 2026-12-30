import { mailboxModelConsentRequest } from "@kiji-kinetics/control-api";
import type { UserId } from "@kiji-kinetics/control-api/ids";

import { newControlMutationIdentity } from "@kiji-kinetics/tenancy/data/control-mutation";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  consentToGmailModel,
  readGmailModelState,
} from "@kiji-kinetics/area-inbox/server/mail-inbox/gmail-model-consent";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";

export async function acceptMailboxModelTerms(
  input: Readonly<{
    env: Env;
    scope: OrganisationExecutionScope;
    userId: UserId;
  }>,
): Promise<void> {
  const now = Date.now();
  const model = await readGmailModelState({ ...input, now });
  if (model.kind !== "consent_needed" && model.kind !== "approved")
    throw new Error(`No reviewed model to accept: ${JSON.stringify(model)}`);
  const accepted = await consentToGmailModel({
    env: input.env,
    scope: input.scope,
    request: mailboxModelConsentRequest(model.review),
    consentedBy: input.userId,
    mutation: {
      boundary: {
        kind: "unversioned",
        idempotencyKey: crypto.randomUUID(),
        requestHash: "fixture",
      },
      scope: {
        userId: input.userId,
        organisationScope: input.scope.organisationId,
        route: "fixture:model-consent",
        operation: "agent_mailbox.model_consent",
      },
      identity: newControlMutationIdentity({
        portalSubjectHash: "fixture",
        causationId: `fixture_${crypto.randomUUID()}`,
        now,
      }),
    },
    now,
  });
  if (!accepted.ok) throw new Error(accepted.error.code);
}
