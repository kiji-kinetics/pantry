import { controlUpload } from "@kiji-kinetics/control/portal/control-client";
import { logoPath } from "@kiji-kinetics/control/portal/control-paths";
import { requestOperation } from "@kiji-kinetics/control/portal/operation-client";
import type { LogoActions } from "@kiji-kinetics/area-organisation-contract/ui/pages/organisations";

export const ORGANISATION_LOGO_ACTIONS: LogoActions = {
  set: setLogo,
  remove: removeLogo,
};

async function setLogo(
  organisationId: string,
  workspaceId: string | null,
  file: File,
): Promise<void> {
  const form = new FormData();
  form.set("logo", file);
  await controlUpload(
    logoPath(organisationId, workspaceId),
    form,
    `portal-${crypto.randomUUID()}`,
  );
}

async function removeLogo(
  organisationId: string,
  workspaceId: string | null,
): Promise<void> {
  await requestOperation(
    organisationId,
    "organisation_logo.remove",
    { workspaceId },
    crypto.randomUUID(),
  );
}
