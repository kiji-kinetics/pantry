import {
  encodeMailboxSetupAgentChoice,
  parseMailboxSetupPlan,
  type MailboxSetupAgentChoice,
  type MailboxSetupChange,
  type MailboxSetupPlan,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";

/** Why a mailbox's setup stopped, in words the person can act on. */
const SETUP_TEXT = defineMessages({
  en: {
    unreadable: "The server returned a mailbox setup this page cannot read.",
    unfinished: "The setup did not finish. Open the mailbox and try again.",
    notTurnedOn:
      "The mailbox is set up, and it did not turn on. Open it to see what it still needs.",
    modelChanged:
      "The workspace's AI model or its terms changed. Read the new terms, then press again.",
    scopeForbidden:
      "Your account role cannot give an agent access to this mailbox. Ask an owner of the account to turn it on.",
  },
  ja: {
    unreadable:
      "サーバーから、このページで読めないメールボックスの設定が返されました。",
    unfinished:
      "設定が完了しませんでした。メールボックスを開いて、もう一度お試しください。",
    notTurnedOn:
      "メールボックスの設定は終わりましたが、オンになりませんでした。メールボックスを開いて、まだ必要なものを確認してください。",
    modelChanged:
      "ワークスペースのAIモデルか、その利用規約が変わりました。新しい規約を読んでから、もう一度押してください。",
    scopeForbidden:
      "あなたのアカウントの役割では、エージェントにこのメールボックスへのアクセスを与えられません。アカウントのオーナーに、オンにするよう依頼してください。",
  },
});

/** The setup words in a language. The caller passes the Portal's language. */
export function setupText(language: Language): (typeof SETUP_TEXT)["en"] {
  return SETUP_TEXT[language];
}

export type MailboxSetupTransport = Readonly<{
  read: (path: string) => Promise<unknown>;
  mutate: (path: string, method: "POST", body: unknown) => Promise<unknown>;
}>;

export type MailboxSetupTarget = Readonly<{
  organisationId: string;
  integrationAccountId: string;
}>;

/** A plan names at most nine changes for one mailbox. */
const MAX_CHANGES = 16;

function organisationPath(organisationId: string): string {
  return `/v1/control/organisations/${encodeURIComponent(organisationId)}`;
}

export function agentMailboxPath(target: MailboxSetupTarget): string {
  return `${organisationPath(target.organisationId)}/agent-mailboxes/${encodeURIComponent(target.integrationAccountId)}`;
}

export async function readMailboxSetup(
  transport: MailboxSetupTransport,
  target: MailboxSetupTarget,
  choice: MailboxSetupAgentChoice,
  language: Language,
): Promise<MailboxSetupPlan> {
  const raw = await transport.read(
    `${agentMailboxPath(target)}/setup?agent=${encodeURIComponent(encodeMailboxSetupAgentChoice(choice))}`,
  );
  const plan = isRecord(raw) ? parseMailboxSetupPlan(raw.setup) : null;
  if (plan === null) throw new Error(setupText(language).unreadable);
  return plan;
}

/**
 * Makes each change that the mailbox's setup names, one at a time, and
 * returns the setup that has no change left.
 *
 * Each change goes to the control route it belongs to, with this person's
 * session. The setup is read again after each one, so a change that another
 * person made in between is not made twice. A change that the server refuses
 * stops the run, and the changes before it stay.
 */
export async function runMailboxSetup(
  transport: MailboxSetupTransport,
  target: MailboxSetupTarget,
  choice: MailboxSetupAgentChoice,
  language: Language,
): Promise<MailboxSetupPlan> {
  let agent = choice;
  for (let made = 0; made <= MAX_CHANGES; made += 1) {
    const plan = await readMailboxSetup(transport, target, agent, language);
    if (plan.next === null) return plan;
    // The first read settles an automatic choice. The later reads keep it.
    agent = plan.agent.choice;
    await transport.mutate(
      changePath(target, plan.next),
      "POST",
      plan.next.body,
    );
  }
  throw new Error(setupText(language).unfinished);
}

function changePath(
  target: MailboxSetupTarget,
  change: MailboxSetupChange,
): string {
  const organisation = organisationPath(target.organisationId);
  switch (change.kind) {
    case "agent_operation":
      return `${organisation}/operations`;
    case "assign_agent":
      return `${agentMailboxPath(target)}/bind`;
    case "enable_action":
      return `${organisation}/access-control/capabilities/${encodeURIComponent(change.capabilityId)}`;
    case "grant_access":
      return `${organisation}/access-control/grants`;
  }
}
