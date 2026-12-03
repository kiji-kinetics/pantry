import React from "react";

import { defineMessages } from "@kiji-kinetics/std/language";
import { useLanguage } from "@kiji-kinetics/ui/language";
import {
  controlMutation,
  controlRead,
} from "@kiji-kinetics/control/portal/control-client";
import { ProviderTile } from "@kiji-kinetics/ui/page-components";
import { ConnectionDialog } from "@kiji-kinetics/area-integrations-contract/ui/features/integrations/connection-dialog";
import {
  mailboxCanTurnOn,
  turnOnHint,
} from "@kiji-kinetics/area-inbox-contract/ui/features/mail-setup/model";
import {
  MailboxModelConsent,
  useMailboxModelConsent,
} from "@kiji-kinetics/area-inbox-contract/ui/features/mail-setup/model-consent";
import {
  readMailboxSetup,
  type MailboxSetupTransport,
} from "../mail-setup/run";
import { setUpMailbox } from "../mail-setup/turn-on";
import { useMailboxSetup } from "@kiji-kinetics/area-inbox-contract/ui/features/mail-setup/use-mailbox-setup";
import { INBOX_TEXT } from "./inbox-messages";

const TURN_ON_TEXT = defineMessages({
  en: {
    failed: "The mailbox did not turn on. Try again.",
    description: "Turn on the agent for this mailbox.",
    turningOn: "Turning on…",
    openMailbox: "Open the mailbox",
    checkFailed: "Pantry could not check what this mailbox needs.",
    checking: "Checking what this mailbox needs…",
  },
  ja: {
    failed: "メールボックスをオンにできませんでした。もう一度お試しください。",
    description: "このメールボックスのエージェントをオンにします。",
    turningOn: "オンにしています…",
    openMailbox: "メールボックスを開く",
    checkFailed:
      "Pantry は、このメールボックスに必要なものを確認できませんでした。",
    checking: "このメールボックスに必要なものを確認中…",
  },
});

const TRANSPORT: MailboxSetupTransport = {
  read: controlRead,
  mutate: controlMutation,
};

type Run =
  | Readonly<{ kind: "idle" }>
  | Readonly<{ kind: "running" }>
  | Readonly<{ kind: "failed"; message: string }>;

type Props = Readonly<{
  organisationId: string;
  accountId: string;
  address: string;
  open: boolean;
  close: () => void;
  /** The mailbox is on now. */
  onTurnedOn: () => void;
  /** The mailbox's own view. */
  settingsHref: string;
}>;

/**
 * Turns a mailbox on from the Inbox, with the same one press as the
 * mailbox's own view: the setup that it still needs, the acceptance of the
 * AI model's terms, then the default limits.
 */
export function MailboxTurnOnSheet(props: Props): React.ReactNode {
  const language = useLanguage();
  const text = TURN_ON_TEXT[language];
  const words = INBOX_TEXT[language];
  const [run, setRun] = React.useState<Run>({ kind: "idle" });
  const [revision, setRevision] = React.useState(0);
  const read = React.useCallback(
    (integrationAccountId: string) =>
      readMailboxSetup(
        TRANSPORT,
        { organisationId: props.organisationId, integrationAccountId },
        { kind: "automatic" },
        language,
      ),
    [props.organisationId, language],
  );
  const setup = useMailboxSetup(
    read,
    props.open ? props.accountId : null,
    String(revision),
    run.kind !== "running",
  );
  const plan = setup.state.kind === "ready" ? setup.state.plan : null;
  const consent = useMailboxModelConsent(plan);
  const turnOn = async (): Promise<void> => {
    if (plan === null || !mailboxCanTurnOn(plan, consent.accepted)) return;
    setRun({ kind: "running" });
    try {
      await setUpMailbox(
        TRANSPORT,
        {
          organisationId: props.organisationId,
          integrationAccountId: props.accountId,
        },
        plan.agent.choice,
        true,
        consent.accepted,
        language,
      );
      setRun({ kind: "idle" });
      setRevision(nextRevision);
      props.onTurnedOn();
    } catch (error) {
      setRun({
        kind: "failed",
        message: error instanceof Error ? error.message : text.failed,
      });
      setRevision(nextRevision);
    }
  };
  return (
    <ConnectionDialog
      open={props.open}
      title={props.address}
      tile={<ProviderTile provider="gmail" label="Gmail" />}
      description={text.description}
      close={props.close}
      language={language}
    >
      {plan !== null ? (
        <section className="provider-consent" aria-label={words.turnOn}>
          {consent.review === null ? null : (
            <MailboxModelConsent
              language={language}
              review={consent.review}
              accepted={consent.accepted !== null}
              disabled={run.kind === "running" || setup.reading}
              onChange={consent.setAccepted}
            />
          )}
          <p className="notice-text">{turnOnHint(plan, language)}</p>
          {run.kind === "failed" ? (
            <p className="error-text" role="alert">
              {run.message}
            </p>
          ) : null}
          <div className="connection-actions">
            <button
              type="button"
              className="connection-primary-action"
              onClick={turnOn}
              disabled={
                run.kind === "running" ||
                setup.reading ||
                !mailboxCanTurnOn(plan, consent.accepted)
              }
            >
              {run.kind === "running" ? text.turningOn : words.turnOn}
            </button>
          </div>
          <p className="notice-text">
            <a href={props.settingsHref}>{text.openMailbox}</a>
          </p>
        </section>
      ) : setup.state.kind === "failed" ? (
        <div className="provider-consent">
          <p role="alert">{text.checkFailed}</p>
          <div className="connection-actions">
            <button type="button" onClick={setup.retry}>
              {words.tryAgain}
            </button>
          </div>
        </div>
      ) : (
        <p role="status">{text.checking}</p>
      )}
    </ConnectionDialog>
  );
}

function nextRevision(revision: number): number {
  return revision + 1;
}
