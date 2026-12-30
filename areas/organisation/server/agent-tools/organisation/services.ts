import { defineToolFamily } from "@kiji-kinetics/agent-tools/define-tool";
import { ToolRequestError } from "@kiji-kinetics/agent-tools/errors";
import type { PreparedEffect } from "@kiji-kinetics/agent-tools/tool-effect";

export type LogoChangeRequest = Readonly<{
  subject: "organisation" | "workspace";
  workspaceId: string | null;
  logo: "attached_image" | "remove";
}>;

export class LogoRequestError extends ToolRequestError {}

export type OrganisationToolServices = {
  readonly changeLogo: (
    request: LogoChangeRequest,
    operationId: string,
  ) => Promise<PreparedEffect>;
};

export const defineOrganisationTool =
  defineToolFamily<OrganisationToolServices>()("organisation");
