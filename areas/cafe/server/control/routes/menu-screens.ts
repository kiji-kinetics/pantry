import {
  MENU_SCREEN_CODE_ALPHABET,
  MENU_SCREEN_PAGES_HEADER,
  menuBoardPlainRelease,
  type MenuScreenFacts,
  type MenuScreenFeed,
  type MenuScreenPairing,
  type MenuScreenPairingState,
} from "@kiji-kinetics/cafe-control-api";
import { type MenuScreenPickup } from "@kiji-kinetics/control-api";
import { encodeBase64Url, sha256Hex } from "@kiji-kinetics/std";
import { CommerceStorefrontClient } from "@kiji-kinetics/commerce-client";

import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type {
  MenuBoardCommandReply,
  MenuBoardOrganisationActor,
} from "@kiji-kinetics/area-cafe-contract/server/menu-board-commands";
import {
  menuScreenSocketToken,
  parseMenuScreenToken,
} from "../../actors/menu-screens";
import { CAFE_MENU_ID, CAFE_STOREFRONT_ID } from "./commerce-menu-publication";
import { orderPageUrl } from "@kiji-kinetics/area-cafe-contract/server/shop-facts";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";
import { readOrganisationEnvironment } from "@kiji-kinetics/agent/control/organisation-runtime";
import { resolveOrganisationCommerceMerchantBinding } from "@kiji-kinetics/connections/data/commerce-merchant-binding";
import { readCafeImageContent } from "@kiji-kinetics/area-cafe-contract/server/media";
import type { CafeShop } from "@kiji-kinetics/area-cafe-contract/server/cafe-services";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  parseOrganisationId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { createCommerceClient } from "@kiji-kinetics/area-commerce-contract/server/client";
import {
  countOpenScreenPairings,
  deleteCollectedScreenPairing,
  deleteExpiredScreenPairings,
  insertScreenPairing,
  readScreenPairingState,
} from "@kiji-kinetics/control/worker/screen-pairing";

const PAIRING_MS = 10 * 60_000;
const OPEN_PAIRING_LIMIT = 5_000;
const ADDRESS_PAIRING_LIMIT = 50;

export async function handleMenuScreenRequest(
  request: Request,
  env: Env,
): Promise<Response> {
  const pathname = new URL(request.url).pathname;
  if (
    pathname === "/v1/screens/pairings" ||
    pathname === "/v1/screens/panel-pairings"
  )
    return request.method === "POST"
      ? startPairing(
          request,
          env,
          pathname.endsWith("/panel-pairings") ? "panel" : "pairing",
        )
      : controlError("method_not_allowed", 405);
  const pairing =
    /^\/v1\/screens\/pairings\/((?:pairing|panel)_[a-f0-9]{24})$/u.exec(
      pathname,
    );
  if (pairing !== null)
    return request.method === "GET"
      ? readPairing(request, env, pairing[1] ?? "")
      : controlError("method_not_allowed", 405);
  if (pathname === "/v1/screens/feed")
    return request.method === "GET"
      ? readFeed(request, env)
      : controlError("method_not_allowed", 405);
  if (pathname === "/v1/screens/pickup")
    return request.method === "GET"
      ? readPickup(request, env)
      : controlError("method_not_allowed", 405);
  if (pathname === "/v1/screens/socket") return openSocket(request, env);
  const media = /^\/v1\/screens\/media\/([^/]+)\/(media_[0-9a-f]{32})$/u.exec(
    pathname,
  );
  if (media !== null)
    return request.method === "GET"
      ? readScreenMedia(env, decodeURIComponent(media[1] ?? ""), media[2] ?? "")
      : controlError("method_not_allowed", 405);
  return controlError("not_found", 404);
}

async function readScreenMedia(
  env: Env,
  organisationIdRaw: string,
  mediaId: string,
): Promise<Response> {
  const organisationId = parseOrganisationId(organisationIdRaw);
  if (!organisationId.ok) return controlError("not_found", 404);
  let read: MenuBoardCommandReply<{ kind: "published_media"; mediaId: string }>;
  try {
    const organisation =
      await requireActiveOrganisationActor<MenuBoardOrganisationActor>({
        env,
        organisationId: organisationId.value,
        now: Date.now(),
      });
    read = (await organisation.menuBoardCommand({
      organisationId: organisationId.value,
      command: { kind: "published_media", mediaId },
    })) as MenuBoardCommandReply<{ kind: "published_media"; mediaId: string }>;
  } catch {
    return controlError("not_found", 404);
  }
  if (!read.ok || !read.value.named) return controlError("not_found", 404);
  const content = await readCafeImageContent(
    env,
    organisationId.value,
    mediaId,
  );
  if (content === null) return controlError("not_found", 404);
  return new Response(content.bytes, {
    status: 200,
    headers: {
      "content-type": content.contentType,
      "cache-control": "public, max-age=300",
      ...(content.etag === null ? {} : { etag: content.etag }),
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    },
  });
}

async function startPairing(
  request: Request,
  env: Env,
  purpose: "pairing" | "panel",
): Promise<Response> {
  const now = Date.now();
  const clientKey = await pairingClientKey(request);
  await deleteExpiredScreenPairings(env.DB, now);
  const open = await countOpenScreenPairings(env.DB, clientKey);
  if ((open?.mine ?? 0) >= ADDRESS_PAIRING_LIMIT)
    return controlError("menu_screen_pairing_limit", 429);
  if ((open?.total ?? 0) >= OPEN_PAIRING_LIMIT)
    return controlError("menu_screen_pairing_busy", 429);
  const secret = encodeBase64Url(crypto.getRandomValues(new Uint8Array(32)));
  const secretHash = await sha256Hex(secret);
  const expiresAt = now + PAIRING_MS;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const pairingId = `${purpose}_${crypto.randomUUID().replaceAll("-", "").slice(0, 24)}`;
    const code = pairingCode();
    const inserted = await insertScreenPairing(env.DB, {
      pairingId,
      code,
      secretHash,
      clientKey,
      createdAt: now,
      expiresAt,
    });
    if (inserted) {
      const pairing: MenuScreenPairing = { pairingId, code, secret, expiresAt };
      return controlJson(pairing, 201);
    }
  }
  return controlError("menu_screen_pairing_busy", 429);
}

async function pairingClientKey(request: Request): Promise<string> {
  const address = (request.headers.get("CF-Connecting-IP") ?? "").trim();
  const client = address.includes(".")
    ? address.slice(address.lastIndexOf(":") + 1)
    : address.includes(":")
      ? ipv6Prefix(address)
      : address;
  return sha256Hex(`screen_pairing_client:${client.toLowerCase()}`);
}

function ipv6Prefix(address: string): string {
  const [head = "", tail] = address.split("::");
  const left = head === "" ? [] : head.split(":");
  const right = tail === undefined || tail === "" ? [] : tail.split(":");
  const groups =
    tail === undefined
      ? left
      : [
          ...left,
          ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill(
            "0",
          ),
          ...right,
        ];
  return groups
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/u, ""))
    .join(":");
}

async function readPairing(
  request: Request,
  env: Env,
  pairingId: string,
): Promise<Response> {
  const secret = bearer(request);
  if (secret === null) return controlError("menu_screen_refused", 401);
  const row = await readScreenPairingState(env.DB, pairingId);
  if (row === null || row.expires_at <= Date.now())
    return controlError("menu_screen_pairing_expired", 404);
  if (!timingSafeEqualText(await sha256Hex(secret), row.secret_hash))
    return controlError("menu_screen_refused", 401);
  if (row.screen_token === null) {
    const waiting: MenuScreenPairingState = {
      state: "waiting",
      expiresAt: row.expires_at,
    };
    return controlJson(waiting);
  }
  if (!(await deleteCollectedScreenPairing(env.DB, pairingId)))
    return controlError("menu_screen_pairing_expired", 404);
  const paired: MenuScreenPairingState = {
    state: "paired",
    token: row.screen_token,
  };
  return controlJson(paired);
}

type ScreenFeedCommand = Readonly<{
  kind: "screen_feed";
  screenId: string;
  secret: string;
}>;

async function readPairedScreen(
  request: Request,
  env: Env,
): Promise<
  | Readonly<{
      organisationId: OrganisationId;
      read: Extract<MenuBoardCommandReply<ScreenFeedCommand>, { ok: true }>;
    }>
  | Response
> {
  const raw = bearer(request);
  const token = raw === null ? null : parseMenuScreenToken(raw);
  if (token === null) return controlError("menu_screen_refused", 401);
  const organisationId = parseOrganisationId(token.organisationId);
  if (!organisationId.ok) return controlError("menu_screen_refused", 401);
  const command = {
    kind: "screen_feed",
    screenId: token.screenId,
    secret: token.secret,
  } as const;
  let read: MenuBoardCommandReply<typeof command>;
  try {
    const organisation =
      await requireActiveOrganisationActor<MenuBoardOrganisationActor>({
        env,
        organisationId: organisationId.value,
        now: Date.now(),
      });
    read = (await organisation.menuBoardCommand({
      organisationId: organisationId.value,
      command,
    })) as MenuBoardCommandReply<typeof command>;
  } catch {
    return controlError("menu_screen_unavailable", 503);
  }
  if (!read.ok)
    return read.error.code === "menu_screen_refused"
      ? controlError("menu_screen_refused", 401)
      : controlError("menu_screen_unavailable", 503);
  return { organisationId: organisationId.value, read };
}

async function readFeed(request: Request, env: Env): Promise<Response> {
  const screen = await readPairedScreen(request, env);
  if (screen instanceof Response) return screen;
  const { release } = screen.read.value;
  const feed: MenuScreenFeed = {
    screen: screen.read.value.screen,
    release:
      release === null || request.headers.get(MENU_SCREEN_PAGES_HEADER) === "1"
        ? release
        : menuBoardPlainRelease(release),
    facts: await readMenuScreenFacts(env, screen.organisationId),
  };
  return controlJson(feed);
}

async function readPickup(request: Request, env: Env): Promise<Response> {
  const screen = await readPairedScreen(request, env);
  if (screen instanceof Response) return screen;
  const pickup = await readMenuScreenPickup(env, screen.organisationId);
  return pickup === null
    ? controlError("menu_screen_unavailable", 503)
    : controlJson(pickup);
}

async function readMenuScreenPickup(
  env: Env,
  organisationId: OrganisationId,
): Promise<MenuScreenPickup | null> {
  try {
    const scope = await OrganisationExecutionScope.resolve(env, organisationId);
    if (!scope.ok) return null;
    const environment = await readOrganisationEnvironment(
      scope.value.database,
      organisationId,
    );
    if (environment === null) return null;
    const binding = await resolveOrganisationCommerceMerchantBinding({
      db: scope.value.database,
      organisationId,
      environment,
    });
    if (!binding.ok) return null;
    const admin = createCommerceClient(env, undefined, {
      kind: "organisation",
      organisationId: String(organisationId),
    });
    if (admin === null) return null;
    const queue = await admin.readPickupQueue(binding.value.merchantId);
    if (!queue.ok) return null;
    const codes = (stage: "preparing" | "ready"): string[] =>
      queue.value.entries
        .filter((entry) => entry.stage === stage)
        .map((entry) => entry.code);
    return {
      observedAt: Date.now(),
      preparing: codes("preparing"),
      ready: codes("ready"),
    };
  } catch {
    return null;
  }
}

async function openSocket(request: Request, env: Env): Promise<Response> {
  if (request.method !== "GET") return controlError("method_not_allowed", 405);
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket")
    return controlError("websocket_required", 426);
  const raw = menuScreenSocketToken(request);
  const token = raw === null ? null : parseMenuScreenToken(raw);
  if (token === null) return controlError("menu_screen_refused", 401);
  const organisationId = parseOrganisationId(token.organisationId);
  if (!organisationId.ok) return controlError("menu_screen_refused", 401);
  try {
    const organisation = await requireActiveOrganisationActor({
      env,
      organisationId: organisationId.value,
      now: Date.now(),
    });
    return await organisation.fetch(request);
  } catch {
    return controlError("menu_screen_unavailable", 503);
  }
}

export async function resolveCafeBuyer(
  env: Env,
  organisationId: OrganisationId,
): Promise<CafeShop | "no_merchant" | null> {
  const base = env.COMMERCE_BASE_URL?.trim();
  if (base === undefined || base.length === 0) return "no_merchant";
  try {
    const scope = await OrganisationExecutionScope.resolve(env, organisationId);
    if (!scope.ok) return null;
    const environment = await readOrganisationEnvironment(
      scope.value.database,
      organisationId,
    );
    if (environment === null) return null;
    const binding = await resolveOrganisationCommerceMerchantBinding({
      db: scope.value.database,
      organisationId,
      environment,
    });
    if (!binding.ok)
      return binding.error.code === "commerce_binding_not_found"
        ? "no_merchant"
        : null;
    const merchantId = binding.value.merchantId;
    const buyer = new CommerceStorefrontClient({
      baseUrl: base,
      fetch: env.COMMERCE.fetch.bind(env.COMMERCE),
    });
    return { merchantId, buyer };
  } catch {
    return null;
  }
}

export async function readMenuScreenFacts(
  env: Env,
  organisationId: OrganisationId,
): Promise<MenuScreenFacts | null> {
  return (await readPublishedCafeMenu(env, organisationId))?.facts ?? null;
}

type PublishedMenuEntryName = Readonly<{
  menuEntryId: string;
  name: string;
  sectionId: string;
  sectionName: string;
}>;

export async function readPublishedCafeMenu(
  env: Env,
  organisationId: OrganisationId,
): Promise<Readonly<{
  facts: MenuScreenFacts;
  names: readonly PublishedMenuEntryName[];
}> | null> {
  try {
    const shop = await resolveCafeBuyer(env, organisationId);
    if (shop === null || shop === "no_merchant") return null;
    const { merchantId, buyer } = shop;
    const admin = createCommerceClient(env, undefined, {
      kind: "organisation",
      organisationId: String(organisationId),
    });
    const [session, shopName] = await Promise.all([
      buyer.createSession(merchantId, CAFE_STOREFRONT_ID, {
        schemaVersion: "commerce.create-buyer-session.v1",
        buyer: { kind: "guest" },
      }),
      admin === null
        ? null
        : admin.readStorefrontShopName(merchantId, CAFE_STOREFRONT_ID),
    ]);
    if (!session.ok) return null;
    const catalog = await buyer.readCatalog(
      merchantId,
      CAFE_STOREFRONT_ID,
      session.value.token,
    );
    if (!catalog.ok) return null;
    const menu = catalog.value.menus.find(
      (candidate) => candidate.menuId === CAFE_MENU_ID,
    );
    const titles = new Map(
      catalog.value.listings.map((listing) => [
        listing.variantId,
        listing.title,
      ]),
    );
    const photos = new Map(
      catalog.value.listings.flatMap((listing) => {
        const photo = listing.media.find((item) => item.kind === "image");
        return photo === undefined
          ? []
          : [[listing.variantId, { url: photo.url, altText: photo.altText }]];
      }),
    );
    const sectionNames = new Map(
      (menu?.sections ?? []).map((section) => [
        section.sectionId,
        section.name,
      ]),
    );
    const names = (menu?.entries ?? []).map((entry) => ({
      menuEntryId: entry.menuEntryId,
      name: titles.get(entry.variantId) ?? entry.menuEntryId,
      sectionId: entry.sectionId,
      sectionName: sectionNames.get(entry.sectionId) ?? "",
    }));
    const facts: MenuScreenFacts = {
      observedAt: Date.now(),
      entries: (menu?.entries ?? []).map((entry) => ({
        menuEntryId: entry.menuEntryId,
        price: {
          amountMinor: entry.price.amountMinor,
          currency: entry.price.currency,
        },
        ...(entry.compareAtPrice !== null &&
        entry.compareAtPrice.amountMinor > entry.price.amountMinor
          ? {
              compareAtPrice: {
                amountMinor: entry.compareAtPrice.amountMinor,
                currency: entry.compareAtPrice.currency,
              },
            }
          : {}),
        availability: entry.availability,
        ...(photos.has(entry.variantId)
          ? { image: photos.get(entry.variantId) }
          : {}),
      })),
      orderUrl: orderPageUrl(
        env,
        merchantId,
        shopName?.ok === true ? shopName.value.name : null,
      ),
    };
    return { facts, names };
  } catch {
    return null;
  }
}

function pairingCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  let code = "";
  for (const byte of bytes)
    code += MENU_SCREEN_CODE_ALPHABET[byte % MENU_SCREEN_CODE_ALPHABET.length];
  return code;
}

function bearer(request: Request): string | null {
  const header = request.headers.get("Authorization") ?? "";
  const match = /^Bearer ([A-Za-z0-9._:-]{1,512})$/u.exec(header);
  return match === null ? null : (match[1] ?? null);
}

function timingSafeEqualText(left: string, right: string): boolean {
  const leftBytes = new TextEncoder().encode(left);
  const rightBytes = new TextEncoder().encode(right);
  return (
    leftBytes.byteLength === rightBytes.byteLength &&
    crypto.subtle.timingSafeEqual(leftBytes, rightBytes)
  );
}
