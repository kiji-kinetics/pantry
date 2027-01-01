import { parseCommerceApprovalResponse } from "@kiji-kinetics/control-api/portal/portal-reads";
import {
  controlErrorTexts,
  controlMutation,
} from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";
import { confirmIdentity } from "@kiji-kinetics/control/portal/strong-sign-in";

export async function signCommerceAction(
  organisationId: string,
  actionNonce: string,
): Promise<void> {
  const proof = await confirmIdentity(organisationId, actionNonce);
  if (proof === null) throw new Error(controlErrorTexts().signInCancelled);
  parseCommerceApprovalResponse(
    await controlMutation(
      controlPath(
        organisationId,
        `commerce/actions/${encodeURIComponent(actionNonce)}/approval`,
      ),
      "POST",
      proof,
      undefined,
      {
        kind: "prepared",
        idempotencyKey: `commerce-action-approval:${actionNonce}`,
      },
    ),
  );
}
