import React from "react";
import { ControlApiError } from "@kiji-kinetics/control/portal/control-client";
import { signInPath } from "@kiji-kinetics/control/portal/control-paths";
import {
  acceptOrganisationInvitation,
  type OrganisationInvitation,
} from "../features/access/organisation-requests";
import { Button, useMutation, type Mutation } from "@kiji-kinetics/ui/index";
import type { AccountFrame } from "./workspaces";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { ACCOUNT_MESSAGES } from "./account-messages";

const MESSAGES = defineMessages({
  en: {
    title: "Kiji Pantry invitation",
    incomplete:
      "This invitation link is incomplete. Ask the sender for a new link.",
    accepted: "Invitation accepted. Your Pantry role is ready.",
    openOrganisations: "Open your organisations",
    acceptWithGoogle:
      "Accept this invitation with the Google account that received it.",
    accepting: "Accepting…",
    acceptInvitation: "Accept invitation",
    acceptFailed: "Pantry could not accept the invitation. Try again.",
  },
  ja: {
    title: "Kiji Pantry への招待",
    incomplete:
      "この招待リンクは不完全です。送信者に新しいリンクを依頼してください。",
    accepted: "招待を承諾しました。Pantry の役割を使えます。",
    openOrganisations: "組織の一覧を開く",
    acceptWithGoogle:
      "招待を受け取った Google アカウントで、この招待を承諾してください。",
    accepting: "承諾しています…",
    acceptInvitation: "招待を承諾",
    acceptFailed:
      "Pantry は招待を承諾できませんでした。もう一度お試しください。",
  },
});

type InvitationMessages = (typeof MESSAGES)["en"];

type AccountInvitationRoute =
  | Readonly<{ kind: "none"; invitation?: never }>
  | Readonly<{ kind: "invalid"; invitation?: never }>
  | Readonly<{ kind: "pending"; invitation: OrganisationInvitation }>;

type InvitationAcceptance = Mutation<"accept", OrganisationInvitation, void>;

/** What a refused accept tells the person, and the way forward. */
type InvitationProblem = Readonly<{
  message: string;
  /** A second press can work: the refusal was not about the invitation. */
  retry: boolean;
  /** The label of a sign-in link that comes back to this page, or null. */
  signIn: string | null;
}>;

export function readAccountInvitationRoute(
  url: URL,
  storage: Storage,
): AccountInvitationRoute {
  const organisationId = url.searchParams.get("accountInvitationOrganisation");
  const invitationId = url.searchParams.get("accountInvitationId");
  const fragmentToken = new URLSearchParams(url.hash.slice(1)).get(
    "accountInvitationToken",
  );
  if (
    organisationId === null &&
    invitationId === null &&
    fragmentToken === null
  ) {
    return { kind: "none" };
  }
  if (
    !validInvitationValue(organisationId) ||
    !validInvitationValue(invitationId)
  ) {
    return { kind: "invalid" };
  }
  try {
    // The token stays in this tab, so a sign-in that comes back here keeps it.
    const key = accountInvitationTokenKey(organisationId, invitationId);
    const token = fragmentToken ?? storage.getItem(key);
    if (!validInvitationValue(token)) return { kind: "invalid" };
    storage.setItem(key, token);
    return {
      kind: "pending",
      invitation: { organisationId, invitationId, token },
    };
  } catch {
    return { kind: "invalid" };
  }
}

function accountInvitationTokenKey(
  organisationId: string,
  invitationId: string,
): string {
  return `pantry.accountInvitationToken:${JSON.stringify([organisationId, invitationId])}`;
}

function validInvitationValue(value: string | null): value is string {
  return (
    value !== null &&
    value.length > 0 &&
    value.length <= 2048 &&
    value.trim() === value
  );
}

export function AccountInvitationPage(
  props: Readonly<{
    Frame: AccountFrame;
    route: Exclude<AccountInvitationRoute, { kind: "none" }>;
    displayName: string;
    logout: () => Promise<void>;
  }>,
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const acceptance = useMutation(acceptInvitation);
  const [accepted, setAccepted] = React.useState(false);
  return (
    <props.Frame
      identity={{
        kind: "ready",
        displayName: props.displayName,
        logout: props.logout,
      }}
    >
      <section
        className="portal-band"
        aria-labelledby="account-invitation-title"
      >
        <h1 id="account-invitation-title">{messages.title}</h1>
        {props.route.kind === "invalid" ? (
          <p role="alert">{messages.incomplete}</p>
        ) : accepted ? (
          <>
            <p role="status">{messages.accepted}</p>
            <a className="primary-button" href="/portal">
              {messages.openOrganisations}
            </a>
          </>
        ) : (
          <InvitationAcceptance
            invitation={props.route.invitation}
            acceptance={acceptance}
            accepted={setAccepted}
          />
        )}
      </section>
    </props.Frame>
  );
}

function InvitationAcceptance(
  props: Readonly<{
    invitation: OrganisationInvitation;
    acceptance: InvitationAcceptance;
    accepted: (accepted: boolean) => void;
  }>,
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const state = props.acceptance.state("accept");
  const problem =
    state.kind === "failed" ? invitationProblem(messages, state.error) : null;
  return (
    <>
      <p>{messages.acceptWithGoogle}</p>
      {problem === null || problem.retry ? (
        <Button
          variant="primary"
          disabled={state.kind === "running"}
          onClick={runAcceptance.bind(
            null,
            props.acceptance,
            props.invitation,
            props.accepted,
          )}
        >
          {state.kind === "running"
            ? messages.accepting
            : messages.acceptInvitation}
        </Button>
      ) : null}
      {problem === null ? null : <p role="alert">{problem.message}</p>}
      {problem === null || problem.retry ? null : (
        <div className="connection-actions">
          {problem.signIn === null ? null : (
            <a className="primary-button" href={signInPath()}>
              {problem.signIn}
            </a>
          )}
          <a className="button-link" href="/portal">
            {messages.openOrganisations}
          </a>
        </div>
      )}
    </>
  );
}

async function runAcceptance(
  acceptance: InvitationAcceptance,
  invitation: OrganisationInvitation,
  accepted: (accepted: boolean) => void,
): Promise<void> {
  const outcome = await acceptance.run("accept", invitation);
  if (outcome.kind === "done") accepted(true);
}

async function acceptInvitation(
  invitation: OrganisationInvitation,
): Promise<void> {
  await acceptOrganisationInvitation(invitation);
  window.sessionStorage.removeItem(
    accountInvitationTokenKey(
      invitation.organisationId,
      invitation.invitationId,
    ),
  );
  window.history.replaceState(null, "", "/portal");
}

/**
 * The message of each refusal comes from the control errors. A refusal about
 * the invitation itself ends the page: a second press cannot change it.
 */
function invitationProblem(
  messages: InvitationMessages,
  error: unknown,
): InvitationProblem {
  if (!(error instanceof ControlApiError))
    return {
      message: error instanceof Error ? error.message : messages.acceptFailed,
      retry: true,
      signIn: null,
    };
  switch (error.kind) {
    case "organisation_invitation_email_mismatch":
      return {
        message: error.message,
        retry: false,
        signIn: ACCOUNT_MESSAGES[portalLanguage()].signInWithAnother,
      };
    case "session_ended":
      return {
        message: error.message,
        retry: false,
        signIn: ACCOUNT_MESSAGES[portalLanguage()].signInAgain,
      };
    case "organisation_invitation_not_found":
    case "organisation_invitation_closed":
    case "organisation_invitation_expired":
      return { message: error.message, retry: false, signIn: null };
    default:
      return { message: error.message, retry: true, signIn: null };
  }
}
