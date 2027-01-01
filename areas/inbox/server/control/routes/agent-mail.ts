import type { DecidePendingDecision } from "@kiji-kinetics/control/worker/decide-pending-decision";
import {
  decodeCapture,
  organisationPath,
  pathCaptures,
} from "@kiji-kinetics/control/worker/path-match";
import type { Env } from "@kiji-kinetics/kernel/env";
import { assertNever } from "@kiji-kinetics/std";
import type { Variant } from "@kiji-kinetics/type-utils";
import { handleContactVerification } from "./contact-verification";
import { handleAgentMailboxSetup } from "./mailbox-setup";
import { handleAgentMailboxSenderLinkRead } from "./mailbox-sender-links";
import {
  handleEmailOperational,
  handleEmailOperationalContactSync,
} from "./agents/email-operational";
import { handleEmailReply, handleEmailReviewQueue } from "./agents/email-reply";
import { handleAgentMailbox, handleAgentMailboxRevoke } from "./agents/mailbox";

export type InboxAgentControlRoute =
  | Readonly<{
      kind: "agentMailbox" | "agentMailboxRevoke";
      organisationIdRaw: string;
      integrationAccountIdRaw: string;
    }>
  | Readonly<{
      kind: "agentMailboxSetup";
      organisationIdRaw: string;
      integrationAccountIdRaw: string;
    }>
  | Readonly<{
      kind: "agentMailboxSenderLinkRead";
      organisationIdRaw: string;
      integrationAccountIdRaw: string;
    }>
  | Readonly<{ kind: "emailReviewQueue"; organisationIdRaw: string }>
  | Readonly<{
      kind: "emailReply";
      organisationIdRaw: string;
      proposalIdRaw: string;
      action:
        | "approve"
        | "reject"
        | "resolve"
        | "edit"
        | "relationship"
        | "correct"
        | "draft-save"
        | "draft-reload"
        | null;
    }>
  | Readonly<{ kind: "emailOperationalContacts"; organisationIdRaw: string }>
  | Readonly<{ kind: "contactEndpointVerification"; organisationIdRaw: string }>
  | Readonly<{
      kind: "emailOperational";
      organisationIdRaw: string;
      proposalIdRaw: string;
      action:
        | "approve"
        | "reject"
        | "edit"
        | "attest-present"
        | "attest-absent"
        | null;
    }>;

export function matchInboxAgentControlRoute(
  pathname: string,
): InboxAgentControlRoute | null {
  const mailboxSetup = pathCaptures(
    pathname,
    /^\/v1\/control\/organisations\/([^/]+)\/agent-mailboxes\/([^/]+)\/setup$/u,
  );
  if (mailboxSetup !== null) {
    return {
      kind: "agentMailboxSetup",
      organisationIdRaw: decodeCapture(mailboxSetup[0]),
      integrationAccountIdRaw: decodeCapture(mailboxSetup[1]),
    };
  }
  const senderLinks = pathCaptures(
    pathname,
    /^\/v1\/control\/organisations\/([^/]+)\/agent-mailboxes\/([^/]+)\/sender-links\/read$/u,
  );
  if (senderLinks !== null) {
    return {
      kind: "agentMailboxSenderLinkRead",
      organisationIdRaw: decodeCapture(senderLinks[0]),
      integrationAccountIdRaw: decodeCapture(senderLinks[1]),
    };
  }
  const mailbox = pathCaptures(
    pathname,
    /^\/v1\/control\/organisations\/([^/]+)\/agent-mailboxes\/([^/]+)(\/revoke)?$/u,
  );
  if (mailbox !== null) {
    return {
      kind: mailbox[2] === undefined ? "agentMailbox" : "agentMailboxRevoke",
      organisationIdRaw: decodeCapture(mailbox[0]),
      integrationAccountIdRaw: decodeCapture(mailbox[1]),
    };
  }
  const emailOperationalContacts = organisationPath(
    pathname,
    "email-operational-contacts",
  );
  if (emailOperationalContacts !== null) {
    return {
      kind: "emailOperationalContacts",
      organisationIdRaw: emailOperationalContacts,
    };
  }
  const contactVerification = organisationPath(
    pathname,
    "contact-endpoint-verifications",
  );
  if (contactVerification !== null) {
    return {
      kind: "contactEndpointVerification",
      organisationIdRaw: contactVerification,
    };
  }
  const emailReviews = organisationPath(pathname, "email-reviews");
  if (emailReviews !== null) {
    return { kind: "emailReviewQueue", organisationIdRaw: emailReviews };
  }
  const emailOperational = matchEmailOperational(pathname);
  if (emailOperational !== null) return emailOperational;
  return matchEmailReply(pathname);
}

function matchEmailReply(
  pathname: string,
): Variant<InboxAgentControlRoute, "emailReply"> | null {
  const action = pathCaptures(
    pathname,
    /^\/v1\/control\/organisations\/([^/]+)\/email-replies\/([^/]+)\/(approve|reject|resolve|edit|relationship|correct|draft-save|draft-reload)$/u,
  );
  if (action !== null) {
    const operation = action[2];
    if (
      operation !== "approve" &&
      operation !== "reject" &&
      operation !== "resolve" &&
      operation !== "edit" &&
      operation !== "relationship" &&
      operation !== "correct" &&
      operation !== "draft-save" &&
      operation !== "draft-reload"
    )
      return null;
    return {
      kind: "emailReply",
      organisationIdRaw: decodeCapture(action[0]),
      proposalIdRaw: decodeCapture(action[1]),
      action: operation,
    };
  }
  const reply = pathCaptures(
    pathname,
    /^\/v1\/control\/organisations\/([^/]+)\/email-replies\/([^/]+)$/u,
  );
  if (reply !== null)
    return {
      kind: "emailReply",
      organisationIdRaw: decodeCapture(reply[0]),
      proposalIdRaw: decodeCapture(reply[1]),
      action: null,
    };
  return null;
}

function matchEmailOperational(
  pathname: string,
): Variant<InboxAgentControlRoute, "emailOperational"> | null {
  const action = pathCaptures(
    pathname,
    /^\/v1\/control\/organisations\/([^/]+)\/email-operational\/([^/]+)\/(approve|reject|edit|attest-present|attest-absent)$/u,
  );
  if (action !== null) {
    const operation = action[2];
    if (
      operation !== "approve" &&
      operation !== "reject" &&
      operation !== "edit" &&
      operation !== "attest-present" &&
      operation !== "attest-absent"
    ) {
      return null;
    }
    return {
      kind: "emailOperational",
      organisationIdRaw: decodeCapture(action[0]),
      proposalIdRaw: decodeCapture(action[1]),
      action: operation,
    };
  }
  const proposal = pathCaptures(
    pathname,
    /^\/v1\/control\/organisations\/([^/]+)\/email-operational\/([^/]+)$/u,
  );
  if (proposal !== null) {
    return {
      kind: "emailOperational",
      organisationIdRaw: decodeCapture(proposal[0]),
      proposalIdRaw: decodeCapture(proposal[1]),
      action: null,
    };
  }
  return null;
}

export function handleInboxAgentControlRoute(
  request: Request,
  env: Env,
  route: InboxAgentControlRoute,
  decide: DecidePendingDecision,
): Promise<Response> {
  switch (route.kind) {
    case "agentMailbox":
      return handleAgentMailbox(
        request,
        env,
        route.organisationIdRaw,
        route.integrationAccountIdRaw,
      );
    case "agentMailboxRevoke":
      return handleAgentMailboxRevoke(
        request,
        env,
        route.organisationIdRaw,
        route.integrationAccountIdRaw,
      );
    case "agentMailboxSetup":
      return handleAgentMailboxSetup(
        request,
        env,
        route.organisationIdRaw,
        route.integrationAccountIdRaw,
      );
    case "agentMailboxSenderLinkRead":
      return handleAgentMailboxSenderLinkRead(
        request,
        env,
        route.organisationIdRaw,
        route.integrationAccountIdRaw,
      );
    case "emailReviewQueue":
      return handleEmailReviewQueue(request, env, route.organisationIdRaw);
    case "emailReply":
      if (route.action === "approve" || route.action === "reject")
        return decide(
          { request, organisationIdRaw: route.organisationIdRaw },
          {
            kind: "email_review",
            message: "gmail_reply",
            id: route.proposalIdRaw,
            answer: route.action === "approve" ? "allow" : "refuse",
          },
        );
      return handleEmailReply(
        request,
        env,
        route.organisationIdRaw,
        route.proposalIdRaw,
        route.action,
      );
    case "emailOperationalContacts":
      return handleEmailOperationalContactSync(
        request,
        env,
        route.organisationIdRaw,
      );
    case "contactEndpointVerification":
      return handleContactVerification(request, env, route.organisationIdRaw);
    case "emailOperational":
      if (route.action === "approve" || route.action === "reject")
        return decide(
          { request, organisationIdRaw: route.organisationIdRaw },
          {
            kind: "email_review",
            message: "operational_new_message",
            id: route.proposalIdRaw,
            answer: route.action === "approve" ? "allow" : "refuse",
          },
        );
      return handleEmailOperational(
        request,
        env,
        route.organisationIdRaw,
        route.proposalIdRaw,
        route.action,
      );
    default:
      return assertNever(route);
  }
}
