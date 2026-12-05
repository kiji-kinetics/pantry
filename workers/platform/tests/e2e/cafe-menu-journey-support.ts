// The menu draft socket of a person and the café menu that a guest reads,
// which the café menu journeys share (Plans 81, 103 and 108).
import { env, exports } from "cloudflare:workers";
import { expect } from "vitest";
import {
  CommerceStorefrontClient,
  type CommerceBuyerMenuV1,
} from "@kiji-kinetics/commerce-client";
import type {
  MenuDraftDoc,
  MenuDraftSnapshot,
  MenuDraftUpdate,
} from "@kiji-kinetics/menu-draft-crdt";
import {
  encodeMenuDraftClientMessage,
  parseMenuDraftServerMessage,
  type MenuDraftServerMessage,
} from "@kiji-kinetics/menu-draft-crdt/protocol";
import { CAFE_STOREFRONT_ID } from "@kiji-kinetics/area-cafe-contract/server/menu-publication";
import { parseMenuSnapshot } from "@kiji-kinetics/cafe-control-api/portal/content-studio-menu";
import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { googleConfig } from "@kiji-kinetics/control/worker/google-oidc-config";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import { mutationHeaders } from "./access-route-support";
import { completeCommerceApprovalFixture } from "./commerce-approval-fixture";
import { applied } from "./menu-board-journey-support";
import { OWNER, postControl } from "./pi-sdk-effect-support";
import { ORGANISATION_ID } from "./slack-journey-support";

const CAFE_MENU_ID = "menu_cafe_main";

/** The replica gets the room's document, as an opened editor does. */
export async function syncMenuDraft(
  socket: WebSocket,
  draft: MenuDraftDoc,
): Promise<void> {
  const message = await nextMenuMessage(socket, "sync_response", () => {
    const vector = draft.stateVector();
    if (!vector.ok) throw new Error(vector.error.code);
    socket.send(
      encodeMenuDraftClientMessage({
        kind: "sync_request",
        stateVector: vector.value,
      }),
    );
  });
  if (message.kind !== "sync_response") throw new Error("No sync");
  applied(draft.apply(message.missingUpdate));
}

/** A person's change of the draft, which the room accepts. */
export async function submitMenuDraft(
  socket: WebSocket,
  updateId: string,
  result:
    | Readonly<{ ok: true; value: MenuDraftUpdate | null }>
    | Readonly<{ ok: false; error: { code: string } }>,
): Promise<void> {
  if (!result.ok) throw new Error(result.error.code);
  const update = result.value;
  if (update === null) throw new Error(`${updateId} changed nothing`);
  const accepted = await nextMenuMessage(socket, "update_accepted", () =>
    socket.send(
      encodeMenuDraftClientMessage({ kind: "submit_update", updateId, update }),
    ),
  );
  expect(accepted).toMatchObject({ kind: "update_accepted", updateId });
}

/** The next server message of a kind; a failure frame fails the wait. */
function nextMenuMessage(
  socket: WebSocket,
  kind: MenuDraftServerMessage["kind"],
  send: () => void,
): Promise<MenuDraftServerMessage> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.removeEventListener("message", onMessage);
      reject(new Error(`No ${kind} message`));
    }, 10_000);
    const onMessage = (event: MessageEvent): void => {
      const parsed = parseMenuDraftServerMessage(event.data);
      if (!parsed.ok) return;
      if (parsed.value.kind === "failure") {
        clearTimeout(timer);
        socket.removeEventListener("message", onMessage);
        reject(new Error(`Menu room failure: ${parsed.value.code}`));
        return;
      }
      if (parsed.value.kind !== kind) return;
      clearTimeout(timer);
      socket.removeEventListener("message", onMessage);
      resolve(parsed.value);
    };
    socket.addEventListener("message", onMessage);
    send();
  });
}

/** The café menu that a guest's catalog read gives. */
export async function guestCafeMenu(
  merchantId: string,
): Promise<CommerceBuyerMenuV1> {
  const buyer = new CommerceStorefrontClient({
    baseUrl: "http://commerce.test",
    fetch: env.COMMERCE.fetch.bind(env.COMMERCE),
  });
  const session = await buyer.createSession(merchantId, CAFE_STOREFRONT_ID, {
    schemaVersion: "commerce.create-buyer-session.v1",
    buyer: { kind: "guest" },
  });
  if (!session.ok) throw new Error(JSON.stringify(session.error));
  const catalog = await buyer.readCatalog(
    merchantId,
    CAFE_STOREFRONT_ID,
    session.value.token,
  );
  if (!catalog.ok) throw new Error(JSON.stringify(catalog.error));
  const menu = catalog.value.menus.find(
    (candidate) => candidate.menuId === CAFE_MENU_ID,
  );
  if (menu === undefined) throw new Error("The guest sees no café menu");
  return menu;
}

/** Commerce serves a buyer catalog from a snapshot for a few seconds. */
export function catalogSnapshotExpires(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 6_000));
}

/** The saved draft as the Portal reads it: its revision and its menu. */
export async function readMenuDraftAs(
  base: string,
  session: IssuedControlSession,
): Promise<Readonly<{ revision: number; draft: MenuDraftSnapshot }>> {
  const response = await exports.default.fetch(
    `${base}/collaboration/menu-draft`,
    { headers: mutationHeaders(session) },
  );
  expect(response.status).toBe(200);
  const body = (await response.json()) as {
    value: { revision: number; draft: unknown };
  };
  const draft = parseMenuSnapshot(body.value.draft);
  if (draft === null) throw new Error(JSON.stringify(body.value.draft));
  return { revision: body.value.revision, draft };
}

/** A person's publication of a saved draft revision from the Menus page. */
export async function publishMenuDraftAs(
  base: string,
  session: IssuedControlSession,
  documentRevision: number,
): Promise<Readonly<{ status: number; body: unknown }>> {
  const response = await exports.default.fetch(
    `${base}/commerce/menu-publication`,
    {
      method: "POST",
      headers: mutationHeaders(session),
      body: JSON.stringify({ documentRevision }),
    },
  );
  return { status: response.status, body: await response.json() };
}

/**
 * The owner of the Slack journeys approves an agent's commerce proposal
 * with a step-up sign-in, and runs it.
 */
export async function approveAndExecute(
  session: IssuedControlSession,
  nonce: string,
  name: string,
  options: Readonly<{ expectedStatus: number }> = { expectedStatus: 200 },
): Promise<unknown> {
  const organisation = await requireActiveOrganisationActor({
    env,
    organisationId: ORGANISATION_ID,
    now: Date.now(),
  });
  const action = await organisation.getAction({
    organisationId: ORGANISATION_ID,
    nonce,
    now: Date.now(),
  });
  if (!action.ok) throw new Error(action.error.code);
  const config = googleConfig(env);
  if (config === null) throw new Error("Missing approval configuration");
  const grant = await completeCommerceApprovalFixture({
    db: env.DB,
    config,
    action: action.value.action,
    userId: OWNER,
    subject: "e2e-slack-actor",
    email: "e2e-slack-actor@example.invalid",
    stepUpId: `pi-menu-${name}-step-up`,
  });
  const approved = await postControl(
    session,
    `/${nonce}/approval`,
    {},
    `pi-menu-${name}-approve`,
    grant,
  );
  expect(approved.status, await approved.clone().text()).toBe(200);
  const executed = await postControl(
    session,
    `/${nonce}/execute`,
    {},
    `pi-menu-${name}-execute`,
  );
  expect(executed.status, await executed.clone().text()).toBe(
    options.expectedStatus,
  );
  return executed.json();
}
