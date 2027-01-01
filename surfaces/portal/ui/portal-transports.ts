import { renderBooksArchive } from "./page-code";
import type { MailboxSetupPlan } from "@kiji-kinetics/control-api";
import {
  controlRead,
  controlSignal,
  controlMutation,
} from "@kiji-kinetics/control/portal/control-client";
import { requestOperation } from "@kiji-kinetics/control/portal/operation-client";
import type { BrainTransport } from "@kiji-kinetics/area-brain-contract/ui/features/brain/api";
import { readMailboxSetup } from "@kiji-kinetics/area-inbox/ui/features/mail-setup/run";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import type {
  OrganisationActions,
  OrganisationListItem,
} from "@kiji-kinetics/area-organisation-contract/ui/pages/organisations";
import type { ProductDescriptionActionTransport } from "@kiji-kinetics/area-commerce-contract/ui/features/commerce/description-draft/action";
import type {
  IntegrationsRouteTransport,
  WhatsAppRouteTransport,
  WorkspaceSettingsRouteTransport,
} from "@kiji-kinetics/area-integrations-contract/ui/features/integrations/settings-types";
import {
  type CommerceActionRecord,
  parseCommerceActionRecordResponse,
} from "@kiji-kinetics/commerce-control-api/portal/commerce-actions";
import type { CommerceOperationsTransport } from "@kiji-kinetics/area-commerce-contract/ui/features/commerce/operations";
import type { AgentOperationsTransport } from "@kiji-kinetics/commerce-control-api/portal/agent-operations";
import { createAccessRouteTransport } from "@kiji-kinetics/area-organisation-contract/ui/features/access/api";
import { pickGoogleDriveFile } from "./google-drive/google-drive-picker";
import {
  readEmailOperationalPreview,
  readEmailReplyPreview,
} from "./features/integrations/mailbox-transport";
import {
  executeIntegrationsRoute,
  executeWorkspaceSettingsRoute,
  lastIntegrationsOverview,
  notImplementedWhatsAppConnect,
  readIntegrationDetail,
  readIntegrationsOverview,
  readWorkspaceSettingsRoute,
  runWhatsAppAccountAction,
} from "./features/integrations/settings-transport";
import { MAILBOX_SETUP_TRANSPORT } from "./portal-support";
import { PAYMENT_ACCOUNT_SETUP_PARTS } from "@kiji-kinetics/area-commerce/ui/features/payment-accounts/setup-parts";

export const AGENT_OPERATIONS_TRANSPORT: AgentOperationsTransport = {
  read: readAgentOperationsTransport,
  mutate: mutateAgentOperationsTransport,
  readRevisions: readAgentRevisionsTransport,
};

export const COMMERCE_OPERATIONS_TRANSPORT: CommerceOperationsTransport = {
  previewTrackingBatch: previewTrackingBatchTransport,
  proposeAction: proposeCommerceActionTransport,
};

export const PRODUCT_DESCRIPTION_ACTION_TRANSPORT: ProductDescriptionActionTransport =
  {
    proposeAction: proposeProductDescriptionActionTransport,
  };

export const ORGANISATION_ACTIONS: OrganisationActions = {
  rename: (organisation, name) =>
    changeOrganisation("organisation.rename", organisation, { name }),
  archive: (organisation) =>
    changeOrganisation("organisation.archive", organisation),
  restore: (organisation) =>
    changeOrganisation("organisation.restore", organisation),
  delete: (organisation) =>
    changeOrganisation("organisation.delete", organisation),
  booksArchive: renderBooksArchive,
};

async function changeOrganisation(
  operation: string,
  { organisationId }: OrganisationListItem,
  input: Readonly<Record<string, string>> = {},
): Promise<void> {
  await requestOperation(organisationId, operation, input, crypto.randomUUID());
}

const WHATSAPP_ROUTE_TRANSPORT: WhatsAppRouteTransport = {
  connect: notImplementedWhatsAppConnect,
  accountAction: runWhatsAppAccountAction,
};

function readMailboxSetupTransport(
  organisationId: string,
  integrationAccountId: string,
): Promise<MailboxSetupPlan> {
  return readMailboxSetup(
    MAILBOX_SETUP_TRANSPORT,
    { organisationId, integrationAccountId },
    { kind: "automatic" },
    portalLanguage(),
  );
}

export const INTEGRATIONS_ROUTE_TRANSPORT: IntegrationsRouteTransport = {
  readOverview: readIntegrationsOverview,
  readMailboxSetup: readMailboxSetupTransport,
  lastOverview: lastIntegrationsOverview,
  readDetail: readIntegrationDetail,
  execute: executeIntegrationsRoute,
  readEmailReply: readEmailReplyPreview,
  readEmailOperational: readEmailOperationalPreview,
  whatsapp: WHATSAPP_ROUTE_TRANSPORT,
  ...PAYMENT_ACCOUNT_SETUP_PARTS,
};

export const WORKSPACE_SETTINGS_ROUTE_TRANSPORT: WorkspaceSettingsRouteTransport =
  {
    read: readWorkspaceSettingsRoute,
    execute: executeWorkspaceSettingsRoute,
  };

export const BRAIN_TRANSPORT: BrainTransport = {
  read: controlRead,
  mutate: controlMutation,
  operate: requestOperation,
};

export const ACCESS_ROUTE_TRANSPORT = createAccessRouteTransport(
  controlRead,
  controlMutation,
  requestOperation,
  pickGoogleDriveFile,
);

function readAgentOperationsTransport(
  organisationId: string,
): Promise<unknown> {
  return controlRead(
    `/v1/control/organisations/${encodeURIComponent(organisationId)}/operations`,
  );
}

function readAgentRevisionsTransport(
  organisationId: string,
  target: { readonly kind: "agent_definition" | "skill"; readonly id: string },
): Promise<unknown> {
  const segment = target.kind === "agent_definition" ? "definitions" : "skills";
  return controlRead(
    `/v1/control/organisations/${encodeURIComponent(organisationId)}/operations/${segment}/${encodeURIComponent(target.id)}/revisions`,
  );
}

function mutateAgentOperationsTransport(
  organisationId: string,
  command: Parameters<AgentOperationsTransport["mutate"]>[1],
  mutationIntent: string,
): Promise<unknown> {
  return controlMutation(
    `/v1/control/organisations/${encodeURIComponent(organisationId)}/operations`,
    "POST",
    command,
    undefined,
    mutationIntent,
  );
}

function previewTrackingBatchTransport(
  organisationId: string,
  exceptionIds: readonly string[],
): Promise<unknown> {
  return controlSignal(
    `/v1/control/organisations/${encodeURIComponent(organisationId)}/commerce/operations/tracking-batches/preview`,
    { exceptionIds },
  );
}

function proposeCommerceActionTransport(
  organisationId: string,
  action: Parameters<CommerceOperationsTransport["proposeAction"]>[1],
  intent: string,
): Promise<unknown> {
  return controlMutation(
    `/v1/control/organisations/${encodeURIComponent(organisationId)}/commerce/actions`,
    "POST",
    action,
    undefined,
    intent,
  );
}

async function proposeProductDescriptionActionTransport(
  organisationId: string,
  action: Parameters<ProductDescriptionActionTransport["proposeAction"]>[1],
  intent: string,
): Promise<CommerceActionRecord> {
  const raw = await controlMutation(
    `/v1/control/organisations/${encodeURIComponent(organisationId)}/commerce/actions`,
    "POST",
    action,
    undefined,
    intent,
  );
  return parseCommerceActionRecordResponse(raw);
}
