import {
  parseCreatedOrganisation,
  type CreatedOrganisation,
  type OrganisationCreationRequest,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

import { controlMutation } from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";

const MESSAGES = defineMessages({
  en: {
    noOrganisation: "Pantry did not return the new organisation.",
    noMembership: "Pantry did not return the new membership.",
  },
  ja: {
    noOrganisation: "Pantry から新しい組織が返りませんでした。",
    noMembership: "Pantry から新しいメンバー情報が返りませんでした。",
  },
});

export async function createOrganisation(
  request: OrganisationCreationRequest,
): Promise<CreatedOrganisation> {
  const created = parseCreatedOrganisation(
    await controlMutation(
      "/v1/control/organisations",
      "POST",
      request,
      undefined,
      { kind: "prepared", idempotencyKey: request.operationId },
    ),
  );
  if (created === null)
    throw new Error(MESSAGES[portalLanguage()].noOrganisation);
  return created;
}

export type OrganisationInvitation = Readonly<{
  organisationId: string;
  invitationId: string;
  token: string;
}>;

export async function acceptOrganisationInvitation(
  invitation: OrganisationInvitation,
): Promise<void> {
  const answer = await controlMutation(
    controlPath(
      invitation.organisationId,
      `invitations/${encodeURIComponent(invitation.invitationId)}/accept`,
    ),
    "POST",
    { token: invitation.token },
  );
  if (!isRecord(answer) || answer.ok !== true || !isRecord(answer.member))
    throw new Error(MESSAGES[portalLanguage()].noMembership);
}
