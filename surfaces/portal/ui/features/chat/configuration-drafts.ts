import type { ConversationId } from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";
import {
  ControlApiError,
  controlRefusal,
  controlWrite,
  readCookie,
} from "@kiji-kinetics/control/portal/control-client";
import { type ConfigurationDraftView, parseConfigurationDraft } from "@kiji-kinetics/control-api/portal/configuration-drafts";

export type ConfigurationDraftActions = Readonly<{
  confirm: (draft: ConfigurationDraftView) => Promise<ConfigurationDraftView>;
  cancel: (draft: ConfigurationDraftView) => Promise<ConfigurationDraftView>;
}>;

export function createConfigurationDraftActions(
  organisationId: string,
  conversationId: ConversationId,
): ConfigurationDraftActions {
  const base = `/v1/control/organisations/${encodeURIComponent(organisationId)}/chat/conversations/${encodeURIComponent(conversationId)}/configuration-drafts`;
  return {
    confirm: (draft) =>
      configurationDraftMutation(
        `${base}/${encodeURIComponent(draft.draftId)}/confirm`,
      ),
    cancel: (draft) =>
      configurationDraftMutation(
        `${base}/${encodeURIComponent(draft.draftId)}/cancel`,
      ),
  };
}

async function configurationDraftMutation(
  path: string,
): Promise<ConfigurationDraftView> {
  const csrf = readCookie("pantry_csrf");
  if (csrf === null) throw new Error("Sign in again to act on this change.");
  let raw: unknown;
  try {
    raw = await controlWrite(path, "POST", {});
  } catch (error) {
    if (!(error instanceof ControlApiError)) throw error;
    const refused = controlRefusal(error);
    throw new Error(
      configurationRefusalText(
        isRecord(refused?.body) ? refused.body.error : undefined,
      ),
    );
  }
  if (!isRecord(raw)) throw new Error(configurationRefusalText(undefined));
  return parseConfigurationDraft(raw.draft);
}

function configurationRefusalText(code: unknown): string {
  switch (code) {
    case "operator_draft_expired":
      return "This change timed out. Ask the agent to set it up again.";
    case "offer_price_allowance_price_moved":
      return "The price changed after this card was written. Ask the agent to set it up again.";
    case "offer_price_allowance_stale":
    case "agent_operation_conflict":
      return "The setup changed after this card was written. Ask the agent to set it up again.";
    case "bake_stock_unavailable":
      return "Pantry does not know yet if the stock changed. Try again: the bake counts one time.";
    case "bake_stock_refused":
      return "Commerce refused the stock change. Nothing changed. Look at the product on the Bakes page.";
    case "bake_proposal_active":
      return "This product has a bake proposal. Decide it on the Bakes page first. Nothing changed.";
    case "bake_hand_record_unsettled":
      return "Pantry does not know yet if another bake of this product was saved. Finish that one on the Bakes page first.";
    case "bake_hand_record_recent":
      return "A bake of this product was recorded less than a minute ago, so this one was not recorded. If it is another bake, ask the agent again.";
    case "bake_level_missing":
      return "The stock level of this product changed after this card was written. Ask the agent again.";
    case "bake_role_insufficient":
      return "Only an operator, an admin or the owner records a bake. Nothing changed.";
    case "configuration_draft_waits_on_requester":
      return "Only the person who asked can confirm this change.";
    default:
      return "Pantry could not make this change. Nothing changed. Try again.";
  }
}
