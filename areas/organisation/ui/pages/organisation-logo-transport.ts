import {
  controlUpload,
  controlWrite,
} from "@kiji-kinetics/control/portal/control-client";
import { logoPath } from "@kiji-kinetics/control/portal/control-paths";
import type { LogoActions } from "@kiji-kinetics/area-organisation-contract/ui/pages/organisations";

/** The control API calls behind the Logos dialog. */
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
  await controlWrite(logoPath(organisationId, workspaceId), "DELETE", {
    remove: true,
  });
}
