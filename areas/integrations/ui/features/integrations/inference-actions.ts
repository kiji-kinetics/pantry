import React from "react";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { AI_SOURCES, aiKeySource } from "./ai-account";
import { runIntegrationsCommand } from "./page-actions";
import type {
  IntegrationsRouteMutationContext,
  SignedInInferenceSelection,
} from "@kiji-kinetics/area-integrations-contract/ui/features/integrations/settings-types";
import type { OrganisationInferenceSelection } from "@kiji-kinetics/control-api/portal/settings";
import { parseInferenceSelectionCommand } from "@kiji-kinetics/control-api/portal/inference";

const MESSAGES = defineMessages({
  en: {
    useAccount: (name: string) => `New agent conversations will use ${name}.`,
    useKey: (provider: string) =>
      `New agent conversations will use your ${provider} API key.`,
  },
  ja: {
    useAccount: (name) => `新しいエージェントの会話では ${name} を使います。`,
    useKey: (provider) =>
      `新しいエージェントの会話では、お使いの ${provider} APIキーを使います。`,
  },
});

export async function saveInferenceSelection(
  context: IntegrationsRouteMutationContext,
  event: React.FormEvent<HTMLFormElement>,
): Promise<void> {
  event.preventDefault();
  const form = event.currentTarget;
  const parsed = parseInferenceSelectionCommand(new FormData(form));
  clearSubmittedInferenceSecret(form);
  if (parsed.kind === "invalid") {
    context.setFeedback({
      mutation: { kind: "inference_selection" },
      message: parsed.message,
    });
    return;
  }
  await runIntegrationsCommand(
    context,
    parsed.command,
    { kind: "inference_selection" },
    inferenceSelectionSuccessMessage(parsed.command.selection),
  );
}

/**
 * The sign-in of the account that the owner chose also selects it, with the
 * same command and checks as the save button.
 */
export async function selectSignedInAccount(
  context: IntegrationsRouteMutationContext,
  selection: SignedInInferenceSelection,
): Promise<void> {
  await runIntegrationsCommand(
    context,
    { kind: "select_inference", selection },
    { kind: "inference_selection" },
    inferenceSelectionSuccessMessage(selection),
  );
}

/** Each key field of the form is a password field: none keeps its key. */
function clearSubmittedInferenceSecret(form: HTMLFormElement): void {
  for (const input of form.querySelectorAll<HTMLInputElement>(
    'input[type="password"]',
  ))
    input.value = "";
}

function inferenceSelectionSuccessMessage(
  selection: OrganisationInferenceSelection,
): string {
  const messages = MESSAGES[portalLanguage()];
  const { name } = AI_SOURCES[selection.kind];
  return aiKeySource(selection.kind) === null
    ? messages.useAccount(name)
    : messages.useKey(name);
}
