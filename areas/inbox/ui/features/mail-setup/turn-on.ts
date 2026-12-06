import {
  mailboxModelConsentRequest,
  type MailboxModelReview,
  type MailboxSetupAgentChoice,
  type MailboxSetupPlan,
  type MailboxSetupRequirement,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";
import type { Language } from "@kiji-kinetics/std/language";

import { ControlApiError } from "@kiji-kinetics/control/portal/control-client";
import { sameModelReview } from "@kiji-kinetics/area-inbox-contract/ui/features/mail-setup/model";
import {
  agentMailboxPath,
  runMailboxSetup,
  setupText,
  type MailboxSetupTarget,
  type MailboxSetupTransport,
} from "./run";

/**
 * Makes the changes that the mailbox's setup names. With `accepted`, it
 * records that the person accepted the reviewed model's data terms. With
 * `turnOn`, it then turns the mailbox on with the server's default limits.
 * It turns on only when no requirement is missing. The Integrations page
 * and the Inbox both turn a mailbox on through here.
 */
export async function setUpMailbox(
  transport: MailboxSetupTransport,
  target: MailboxSetupTarget,
  choice: MailboxSetupAgentChoice,
  turnOn: boolean,
  accepted: MailboxModelReview | null,
  language: Language,
): Promise<MailboxSetupPlan> {
  const text = setupText(language);
  const rethrow = rethrowMailboxSetupProblem.bind(null, language);
  const setup = await runMailboxSetup(
    transport,
    target,
    choice,
    language,
  ).catch(rethrow);
  let modelAccepted = setup.model.kind === "approved";
  if (setup.model.kind === "consent_needed" && accepted !== null) {
    // The person accepts only the terms that the page showed.
    if (!sameModelReview(setup.model.review, accepted))
      throw new ControlApiError(text.modelChanged, "unknown");
    await transport
      .mutate(
        `${agentMailboxPath(target)}/model-consent`,
        "POST",
        mailboxModelConsentRequest(accepted),
      )
      .catch(rethrow);
    modelAccepted = true;
  }
  if (!turnOn) return setup;
  if (
    setup.requirements.some(
      (requirement) =>
        requirementIsMissing(requirement) &&
        !(requirement.id === "model" && modelAccepted),
    )
  )
    throw new ControlApiError(text.notTurnedOn, "unknown");
  await transport.mutate(`${agentMailboxPath(target)}/policy`, "POST", {
    policy: { kind: "enabled" },
  });
  return setup;
}

function requirementIsMissing(requirement: MailboxSetupRequirement): boolean {
  return requirement.state === "missing";
}

/**
 * Says why a setup stopped, in words the person can act on. The changes
 * before the one that failed stay, and the next press continues from there.
 */
function rethrowMailboxSetupProblem(language: Language, error: unknown): never {
  const text = setupText(language);
  if (!(error instanceof ControlApiError))
    throw new ControlApiError(
      error instanceof Error ? error.message : text.unfinished,
      "unknown",
    );
  const code = isRecord(error.details) ? error.details.error : null;
  // The account authority admits an agent only for a manager of the account.
  if (code === "scope_forbidden")
    throw new ControlApiError(text.scopeForbidden, error.kind, error.details);
  if (code === "mailbox_model_changed" || code === "mailbox_model_not_reviewed")
    throw new ControlApiError(text.modelChanged, error.kind, error.details);
  throw error;
}
