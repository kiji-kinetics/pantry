import { exports } from "cloudflare:workers";
import { expect } from "vitest";
import { type CommerceBuyerMenuV1 } from "@kiji-kinetics/commerce-client";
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
import type { CafeOptionPriceChange } from "@kiji-kinetics/area-cafe-contract/server/menu-options";
import { CAFE_STOREFRONT_ID } from "@kiji-kinetics/area-cafe-contract/server/menu-publication";
import { isRecord } from "@kiji-kinetics/std";
import { parseMenuSnapshot } from "@kiji-kinetics/cafe-control-api/portal/content-studio-menu";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import { mutationHeaders } from "./access-route-support";
import { guestBuyer } from "./cafe-order-support";
import { applied } from "./menu-board-journey-support";

const CAFE_MENU_ID = "menu_cafe_main";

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

export async function guestCafeCatalog(merchantId: string) {
  const buyer = guestBuyer();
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
  return catalog.value;
}

export async function guestCafeMenu(
  merchantId: string,
): Promise<CommerceBuyerMenuV1> {
  const catalog = await guestCafeCatalog(merchantId);
  const menu = catalog.menus.find(
    (candidate) => candidate.menuId === CAFE_MENU_ID,
  );
  if (menu === undefined) throw new Error("The guest sees no café menu");
  return menu;
}

export function catalogSnapshotExpires(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 6_000));
}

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

export function publicationPriceChanges(
  body: unknown,
  draft: MenuDraftSnapshot,
): readonly CafeOptionPriceChange[] {
  if (
    !isRecord(body) ||
    !isRecord(body.outcome) ||
    !Array.isArray(body.outcome.priceChanges)
  )
    throw new Error(`No price changes in ${JSON.stringify(body)}`);
  return (body.outcome.priceChanges as readonly CafeOptionPriceChange[]).map(
    (change) => {
      const group = draft.optionGroups?.find(
        (candidate) => candidate.id === change.groupId,
      );
      const option = group?.options.find(
        (candidate) => candidate.id === change.optionId,
      );
      if (group === undefined || option === undefined)
        throw new Error(`No option ${change.optionId} in the draft`);
      return { ...change, group: group.name, option: option.name };
    },
  );
}

export async function publishMenuDraftAs(
  base: string,
  session: IssuedControlSession,
  documentRevision: number,
): Promise<Readonly<{ status: number; body: unknown }>> {
  const response = await exports.default.fetch(
    `${base}/operations/cafe_menu.publish`,
    {
      method: "POST",
      headers: mutationHeaders(session),
      body: JSON.stringify({
        input: { documentRevision, hours: { kind: "keep" } },
      }),
    },
  );
  return { status: response.status, body: await response.json() };
}

