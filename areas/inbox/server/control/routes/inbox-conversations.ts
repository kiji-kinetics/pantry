import type { InboxConversations } from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  authorizeOrganisationRequest,
  memberReader,
} from "@kiji-kinetics/control/worker/authorization";
import { controlError, noStoreJson } from "@kiji-kinetics/control/worker/http";
import { readInboxConversations } from "../../mail-inbox/conversations";
import { emailReviewQueueItemWire } from "../email-review";

export type InboxConversationsRoute = Readonly<{
  kind: "inboxConversations";
  organisationIdRaw: string;
}>;

export function matchInboxConversationsRoute(
  pathname: string,
): InboxConversationsRoute | null {
  const match =
    /^\/v1\/control\/organisations\/([^/]+)\/inbox-conversations$/u.exec(
      pathname,
    );
  return match === null
    ? null
    : {
        kind: "inboxConversations",
        organisationIdRaw: decodeURIComponent(match[1] ?? ""),
      };
}

/** One list of the Inbox (Plan 83). The response is not stored. */
export async function handleInboxConversationsRoute(
  request: Request,
  env: Env,
  route: InboxConversationsRoute,
): Promise<Response> {
  if (request.method !== "GET") return controlError("method_not_allowed", 405);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    route.organisationIdRaw,
    "viewer",
    false,
  );
  if (!authorized.ok) return authorized.response;
  const { email, whatsapp } = await readInboxConversations(
    env,
    memberReader(authorized),
  );
  return noStoreJson({
    ok: true,
    email:
      email.kind === "failed"
        ? email
        : {
            kind: "read",
            reviews: email.reviews.map(
              emailReviewQueueItemWire.bind(null, email.headlines),
            ),
            unanswered: [...email.unanswered],
          },
    whatsapp,
  } satisfies InboxConversations);
}
