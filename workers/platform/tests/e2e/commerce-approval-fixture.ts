import type { GlobalDatabase } from "@kiji-kinetics/kernel/database-handles";
import {
  digestApprovalAction,
  type ApprovalActionBinding,
} from "@kiji-kinetics/authority/approval-authentication";
import {
  beginGoogleOidc,
  completeGoogleOidc,
  issueGoogleApprovalGrant,
  type GoogleOidcConfig,
} from "@kiji-kinetics/control/worker/oidc";
import { parseOrganisationId } from "@kiji-kinetics/kernel/ids";
import { type UserId } from "@kiji-kinetics/control-api/ids";
import { googleAccount } from "./google-account-fixture";

export async function completeCommerceApprovalFixture(input: {
  readonly db: GlobalDatabase;
  readonly config: GoogleOidcConfig;
  readonly action: Parameters<typeof digestApprovalAction>[0];
  readonly userId: UserId;
  readonly subject: string;
  readonly email: string;
  readonly stepUpId: string;
}): Promise<string> {
  const config = input.config;
  const now = Date.now();
  const organisationId = parseOrganisationId(input.action.organisationId);
  if (!organisationId.ok) throw new Error(organisationId.error.code);
  const challenge: ApprovalActionBinding = {
    stepUpId: input.stepUpId,
    organisationId: organisationId.value,
    actionNonce: input.action.nonce.value,
    actionDigest: await digestApprovalAction(input.action),
    policy: { kind: "unversioned_default" },
    issuedAt: now,
    expiresAt: now + 60_000,
  };
  const started = await beginGoogleOidc({
    db: input.db,
    config,
    redirectPath: "/portal",
    authentication: { kind: "approval_step_up", challenge },
    now,
  });
  const completed = await completeGoogleOidc({
    db: input.db,
    config,
    state: started.state,
    code: "pi-effect-code",
    now: Date.now(),
    fetcher: await googleAccount(
      { clientId: config.clientId, subject: input.subject, email: input.email },
      started.authorizationUrl,
    ),
  });
  if (!completed.ok || completed.value.approvalChallenge === null)
    throw new Error("Approval OIDC fixture failed");
  return issueGoogleApprovalGrant(
    {
      stateHash: completed.value.approvalStateHash,
      userId: input.userId,
      challenge: completed.value.approvalChallenge,
    },
    config.clientSecret,
  );
}
