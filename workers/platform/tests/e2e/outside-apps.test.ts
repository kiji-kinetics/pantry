import { env, exports } from "cloudflare:workers";
import { http, HttpResponse } from "msw";
import { expect, it } from "vitest";
import { addShopDays } from "@kiji-kinetics/control-api";
import {
  parseOutsideAppsView,
  type OutsideAppsView,
} from "@kiji-kinetics/control-api/portal/outside-apps";
import { SAVED_COSTS } from "@kiji-kinetics/area-kitchen/server/reads/costs-view";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { encodeBase64Url, escapeHtml, isRecord } from "@kiji-kinetics/std";

import { commerceClient, commerceWorkspace } from "./commerce-support";
import { PUBLIC_ORIGIN } from "./hibernatable-socket-support";
import { chatFixture, joinMember, type Member } from "./memory-support";
import { network } from "./network";
import { operate } from "./operation-support";
import { activateOrganisation } from "./organisation-fixture";
import {
  OutsideApp,
  PersonBrowser,
  serveClientDocuments,
  WEEK,
} from "./outside-app-support";
import { changeMember, operateSignedIn } from "./passkey-support";
import { readOnPage, rowsOf } from "./read-journey-support";
import { CARD } from "./read-shops/commerce";
import { ADDRESS, CHAT_TEXT, openMailbox, SUBJECT } from "./read-shops/inbox";
import { fillVault, LOGIN } from "./read-shops/integrations";
import { openTradeShop } from "./read-shops/trade";
import { ORGANISATION_ID } from "./slack-journey-support";
import { installFixture } from "./whatsapp-connector-support";

const OTHER_SHOP = "The other shop";
const CLOSED_WORDS = {
  "the card of a buyer": CARD.split("\n")[0] ?? CARD,
  "the name on a gift": "田中",
  "the address of a buyer": "hana@example.test",
  "the subject of a mail": SUBJECT,
  "the address of the mailbox": ADDRESS,
  "a message of a customer": CHAT_TEXT,
  "the name of a Vault item": "Flour supplier",
  "the user name of a login": LOGIN.username,
  "a password": LOGIN.second,
} as const;
const OF_AN_OPERATOR = [
  "bank_payouts_read",
  "discounts_read",
  "roster_read",
  "sales_read",
  "shop_day_read",
];

const shopAddress = (organisationId: OrganisationId): string =>
  `${PUBLIC_ORIGIN}/mcp/${organisationId}`;

it(
  "answers from the shop records in the person's own AI app, gives no word of a customer, a mail, a chat or the Vault, and ends with the role, a disconnect, the membership and the switch",
  { timeout: 300_000 },
  async (): Promise<void> => {
    await installFixture({
      customerText: CHAT_TEXT,
      reply: "Yes, we moved your pickup to 4 pm.",
      inbox: true,
    });
    const fixture = await chatFixture(
      ORGANISATION_ID,
      await commerceClient("e2e-slack-owner"),
    );
    const { author: owner, viewer, outsider } = fixture;
    const trade = await openTradeShop(fixture);
    await openMailbox(owner, "connected");
    await fillVault(fixture);
    const barista = await joinMember(ORGANISATION_ID, "barista", "operator");
    const leaver = await joinMember(ORGANISATION_ID, "leaver", "operator");
    const documents = serveClientDocuments();
    const address = shopAddress(ORGANISATION_ID);

    const claude = new OutsideApp("claude", address);
    const baristaBrowser = new PersonBrowser(barista.session);
    const closed = await baristaBrowser.open(await claude.findSignIn());
    expect(closed.status).toBe(403);
    expect(await closed.text()).toContain("does not allow outside apps");
    expect(await settingsOf(barista)).toMatchObject({
      allowed: false,
      mayManage: false,
      address,
      connections: [],
    });
    expect((await allow(barista, true)).status).toBe(404);
    const allowed = await allow(owner, true);
    expect(allowed.status, JSON.stringify(allowed.body)).toBe(200);
    expect(documents).toEqual([]);

    const fresh = new PersonBrowser(null);
    const back = await signInWithGoogle(
      fresh,
      await fresh.open(await claude.findSignIn()),
      "barista",
    );
    const asked = await fresh.open(back);
    const page = await asked.text();
    expect(asked.status, page).toBe(200);
    expect(page).toContain("Connect Claude to");
    expect(page).not.toContain("The name that the document gives");
    expect(asked.headers.get("content-security-policy")).toContain(
      "frame-ancestors 'none'",
    );
    const stranger = await new PersonBrowser(outsider.session).open(back);
    expect(stranger.status).toBe(404);

    fresh.signInAs(owner.session);
    expect((await claude.sendAnswer(fresh, page, "allow")).status).toBe(400);
    fresh.signInAs(barista.session);
    const declined = await claude.answerPage(fresh, page, "decline");
    expect(declined.searchParams.get("error")).toBe("access_denied");
    expect(declined.searchParams.get("code")).toBeNull();
    expect((await settingsOf(owner)).connections).toEqual([]);
    await claude.connect(baristaBrowser);
    expect(claude.server().title).toContain("Kiji Pantry");
    expect(claude.server().instructions).toContain("operator");

    const { today } = trade;
    const day = {
      start: new Date(`${today}T00:00:00+09:00`).toISOString(),
      end: new Date(`${addShopDays(today, 1)}T00:00:00+09:00`).toISOString(),
    };
    const jobs = {
      "How much did we sell today?": await sameAsPage(
        claude,
        barista,
        "sales",
        day,
      ),
      "Which money comes from the bank?": await sameAsPage(
        claude,
        barista,
        "bank_payouts",
        { start: trade.cameOn, end: addShopDays(trade.arrivesOn, 1) },
      ),
      "Who works next week?": await sameAsPage(claude, barista, "roster", {
        week: trade.monday,
      }),
    };
    expect(jobs["How much did we sell today?"]).toMatchObject({
      summary: { orders: 4, ordersByChannel: { counter: 1, online: 3 } },
    });
    const bank = JSON.stringify(jobs["Which money comes from the bank?"]);
    expect(bank).toContain(String(trade.came));
    expect(bank).toContain(String(trade.onItsWay));
    const roster = JSON.stringify(jobs["Who works next week?"]);
    expect(roster).toContain("Sota");
    expect(roster).toContain("Mei");

    await expectWordsInPantry(owner, trade.giftOrderId);
    const antigravity = new OutsideApp("antigravity", address, "legacy");
    await antigravity.connect(new PersonBrowser(owner.session));
    const said = await sayEverything(antigravity, {
      bake_plan_read: { timeZone: null },
      bank_payouts_read: { start: trade.cameOn, end: trade.arrivesOn },
      costs_read: SAVED_COSTS,
      discounts_read: {},
      inventory_read: { show: "all", search: null },
      needs_me_read: {},
      recipe_read: {},
      roster_read: { week: trade.monday },
      sales_read: day,
      shop_day_read: {},
      shop_hours_read: WEEK,
    });
    for (const [what, word] of Object.entries(CLOSED_WORDS))
      for (const [question, text] of said)
        expect(text, `${question} gives ${what}`).not.toContain(word);

    const codex = new OutsideApp("codex", address);
    const local = await codex.connect(new PersonBrowser(viewer.session));
    expect(local).toContain("This computer");
    const operatorTools = await claude.tools();
    const ofOperator = operatorTools.map(({ name }) => name);
    const ofViewer = (await codex.tools()).map(({ name }) => name);
    expect(ofOperator).toEqual(expect.arrayContaining(OF_AN_OPERATOR));
    expect(
      ofOperator.filter((name) => !ofViewer.includes(name)).sort(),
    ).toEqual(OF_AN_OPERATOR);
    for (const { name, title = "" } of operatorTools) {
      if (name === "page_read") continue;
      const named = escapeHtml(title);
      expect(page, name).toContain(named);
      if (ofViewer.includes(name)) expect(local, name).toContain(named);
      else expect(local, name).not.toContain(named);
    }
    for (const app of [claude, codex])
      for (const { annotations } of await app.tools())
        expect(annotations).toMatchObject({ readOnlyHint: true });
    const notForViewer = await codex.call("sales_read", day);
    expect(notForViewer.refused).toBe(true);
    const viewerToday = await codex.call("page_read", onPage("overview"));
    expect(viewerToday.text).not.toContain("9230");

    const otherId = await commerceWorkspace(barista, OTHER_SHOP);
    await activateOrganisation(otherId);
    const other = { ...barista, organisationId: otherId };
    expect((await allow(other, true)).status).toBe(200);
    const second = new OutsideApp("claude", shopAddress(otherId));
    await second.connect(baristaBrowser);
    expect(second.server().title).toContain(OTHER_SHOP);
    expect(claude.server().title).not.toContain(OTHER_SHOP);
    expect((await second.call("shop_hours_read", WEEK)).view).toMatchObject({
      set: false,
    });
    expect((await claude.call("shop_hours_read", WEEK)).view).toMatchObject({
      set: true,
    });
    expect(await statusWith(claude.accessToken(), shopAddress(otherId))).toBe(
      401,
    );
    expect(await statusWith(second.accessToken(), address)).toBe(401);

    const unknown = new OutsideApp("stranger", address);
    const notKnown = await baristaBrowser.open(await unknown.findSignIn());
    expect(notKnown.status).toBe(400);
    expect(await notKnown.text()).toContain("does not know this app");
    expect(documents.some((each) => each.includes("stranger"))).toBe(false);
    const otherDocument = new URL(unknown.signInPage());
    otherDocument.searchParams.set("client_id", "https://claude.ai/oauth/x");
    expect((await baristaBrowser.open(otherDocument)).status).toBe(400);
    expect(
      await statusWith(claude.accessToken(), address, {
        origin: "https://stranger.example",
      }),
    ).toBe(403);
    expect(
      await statusWith(claude.accessToken(), address, {}, [
        LIST_TOOLS,
        LIST_TOOLS,
      ]),
    ).toBe(400);

    const settings = await settingsOf(owner);
    expect(settings.connections.map(({ app }) => app).sort()).toEqual([
      "Antigravity",
      "Claude",
      "Codex",
    ]);
    const ofBarista = connectionOf(settings, "Claude");
    expect(ofBarista).toMatchObject({ person: "barista", mine: false });
    expect(ofBarista.reads.map(({ en }) => en)).toEqual(
      expect.arrayContaining(["Sales", "Staff roster", "Shop hours"]),
    );
    const own = await settingsOf(barista);
    expect(own.connections.map(({ app }) => app)).toEqual(["Claude"]);

    const demoted = await changeMember(ORGANISATION_ID, owner, barista, {
      role: "viewer",
    });
    expect(demoted.status, JSON.stringify(demoted.body)).toBe(200);
    const afterRole = await claude.call("sales_read", day);
    expect(afterRole.refused).toBe(true);
    expect((await claude.tools()).map(({ name }) => name).sort()).toEqual(
      ofViewer.sort(),
    );
    expect((await claude.call("shop_hours_read", WEEK)).refused).toBe(false);

    claude.forgetAccessToken();
    expect((await claude.call("shop_hours_read", WEEK)).refused).toBe(false);
    const notMine = await disconnect(
      barista,
      connectionOf(settings, "Codex").connectionId,
    );
    expect(notMine.status).toBe(404);
    expect((await codex.call("shop_hours_read", WEEK)).refused).toBe(false);
    expect((await disconnect(barista, ofBarista.connectionId)).status).toBe(
      200,
    );
    await claude.expectEnded();
    expect((await settingsOf(barista)).connections).toEqual([]);
    expect((await second.call("shop_hours_read", WEEK)).refused).toBe(false);
    await claude.connect(baristaBrowser);
    expect(
      connectionOf(await settingsOf(barista), "Claude").connectionId,
    ).not.toBe(ofBarista.connectionId);

    expect(
      (
        await disconnect(
          owner,
          connectionOf(await settingsOf(owner), "Codex").connectionId,
        )
      ).status,
    ).toBe(200);
    await codex.expectEnded();

    const leaving = new OutsideApp("claude", address);
    await leaving.connect(new PersonBrowser(leaver.session));
    expect((await leaving.call("shop_hours_read", WEEK)).refused).toBe(false);
    const removed = await changeMember(
      ORGANISATION_ID,
      owner,
      leaver,
      "remove",
    );
    expect(removed.status, JSON.stringify(removed.body)).toBe(200);
    await leaving.expectEnded();

    expect(await loopUntilStopped(second)).toBe(429);
    expect((await claude.call("shop_hours_read", WEEK)).refused).toBe(false);

    const off = await allow(owner, false);
    expect(off.body).toMatchObject({ outcome: { changed: true, ended: 2 } });
    await claude.expectEnded();
    await antigravity.expectEnded();
    expect((await baristaBrowser.open(await claude.findSignIn())).status).toBe(
      403,
    );
    expect((await allow(owner, true)).status).toBe(200);
    await claude.expectEnded();
    expect((await settingsOf(owner)).connections).toEqual([]);
    expect((await settingsOf(other)).connections).toHaveLength(1);

    const third = new OutsideApp("codex", shopAddress(otherId));
    await third.connect(baristaBrowser);
    for (const command of ["archive", "restore"] as const) {
      const moved = await operateSignedIn(
        otherId,
        barista,
        `organisation.${command}`,
        {},
      );
      expect(moved.status, JSON.stringify(moved.body)).toBe(200);
      await third.expectEnded();
    }
    expect(await settingsOf(other)).toMatchObject({
      allowed: false,
      connections: [],
    });

    const written = await env.JOURNEY_ARTIFACTS.fetch(
      "http://artifacts/outside-apps/connected-shop.json",
      {
        method: "PUT",
        body: JSON.stringify({
          jobs,
          tools: { operator: ofOperator, viewer: ofViewer },
          closedWords: Object.keys(CLOSED_WORDS),
          answersWithNoClosedWord: said.map(([question, text]) => ({
            question,
            characters: text.length,
          })),
          settings,
          requests: { claude: claude.requests, codex: codex.requests },
        }),
      },
    );
    expect(written.status).toBe(200);
  },
);

function allow(person: Member, allowed: boolean) {
  return operate(person, person, "outside_apps.allow", { allowed });
}

function disconnect(person: Member, connectionId: string) {
  return operate(person, person, "outside_app.disconnect", { connectionId });
}

async function settingsOf(person: Member): Promise<OutsideAppsView> {
  const { status, body } = await readOnPage(person, "outside_apps.read", {});
  expect(status, JSON.stringify(body)).toBe(200);
  return parseOutsideAppsView(isRecord(body) ? body.view : null);
}

function connectionOf(view: OutsideAppsView, app: string) {
  const found = view.connections.find((each) => each.app === app);
  if (found === undefined) throw new Error(`No connection of ${app}`);
  return found;
}

const onPage = (page: string) => ({
  page,
  record: null,
  tab: null,
  filter: null,
});

async function sameAsPage(
  app: OutsideApp,
  person: Member,
  read: string,
  input: Record<string, unknown>,
): Promise<unknown> {
  const answer = await app.call(`${read}_read`, input);
  expect(answer.refused, answer.text).toBe(false);
  const page = await readOnPage(person, `${read}.read`, input);
  expect(page.status, JSON.stringify(page.body)).toBe(200);
  expect({ ok: true, view: answer.view }).toEqual(page.body);
  return answer.view;
}

async function expectWordsInPantry(
  owner: Member,
  giftOrderId: string,
): Promise<void> {
  const inPantry = JSON.stringify(
    await Promise.all([
      readOnPage(owner, "packing_slip.read", { orderId: giftOrderId }),
      readOnPage(owner, "order.read", { orderId: giftOrderId }),
      readOnPage(owner, "inbox_conversations.read", { show: "all" }),
      readOnPage(owner, "mailboxes.read", {}),
      readOnPage(owner, "vault_items.read", {}),
    ]),
  );
  for (const what of [
    "the card of a buyer",
    "the name on a gift",
    "the subject of a mail",
    "the address of the mailbox",
    "the name of a Vault item",
  ] as const)
    expect(inPantry, what).toContain(CLOSED_WORDS[what]);
}

async function sayEverything(
  app: OutsideApp,
  inputs: Readonly<Record<string, Record<string, unknown>>>,
): Promise<readonly (readonly [string, string])[]> {
  const tools = await app.tools();
  expect(tools.map(({ name }) => name).sort()).toEqual(
    [...Object.keys(inputs), "page_read"].sort(),
  );
  const pageTool = tools.find(({ name }) => name === "page_read");
  const pages = pagesOf(pageTool?.inputSchema);
  expect(pages).toEqual(expect.arrayContaining(["overview", "recipes"]));
  expect(pages).not.toContain("inbox");
  const said: (readonly [string, string])[] = [
    ["the list of the tools", JSON.stringify(tools)],
    ["the instructions", app.server().instructions],
  ];
  for (const page of pages) {
    const answer = await app.call("page_read", onPage(page));
    expect(answer.refused, `${page}: ${answer.text}`).toBe(false);
    expect(rowsOf(answer.view, "answers").length, page).toBeGreaterThan(0);
    said.push([`the page ${page}`, answer.text]);
  }
  for (const name of ["inbox", "orders", "vault"])
    said.push([
      `the closed page ${name}`,
      (await app.call("page_read", onPage(name))).text,
    ]);
  for (const [name, input] of Object.entries(inputs)) {
    const answer = await app.call(name, input);
    expect(answer.refused, `${name}: ${answer.text}`).toBe(false);
    said.push([name, answer.text]);
  }
  for (const name of ["packing_slip_read", "vault_items_read"]) {
    const answer = await app.call(name);
    expect(answer.refused, name).toBe(true);
    said.push([name, answer.text]);
  }
  return said;
}

function pagesOf(schema: unknown): readonly string[] {
  const page =
    isRecord(schema) && isRecord(schema.properties)
      ? schema.properties.page
      : null;
  if (!isRecord(page)) throw new Error("page_read names no page");
  if (Array.isArray(page.enum)) return page.enum.map(String);
  if (Array.isArray(page.anyOf))
    return page.anyOf.map((each: unknown) =>
      isRecord(each) ? String(each.const) : "",
    );
  throw new Error(`page_read names no page: ${JSON.stringify(page)}`);
}

const LIST_TOOLS = { jsonrpc: "2.0", id: 1, method: "tools/list" };

async function statusWith(
  accessToken: string,
  address: string,
  headers: Readonly<Record<string, string>> = {},
  message: unknown = LIST_TOOLS,
): Promise<number> {
  const response = await exports.default.fetch(address, {
    method: "POST",
    headers: {
      authorization: `Bearer ${accessToken}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...headers,
    },
    body: JSON.stringify(message),
  });
  await response.text();
  return response.status;
}

async function loopUntilStopped(app: OutsideApp): Promise<number> {
  let status = 0;
  for (let call = 0; call < 125 && status !== 429; call += 1)
    status = await statusWith(app.accessToken(), app.address);
  return status;
}

async function signInWithGoogle(
  browser: PersonBrowser,
  sentAway: Response,
  subject: string,
): Promise<string> {
  expect(sentAway.status).toBe(302);
  const started = await browser.open(sentAway.headers.get("location") ?? "");
  const google = new URL(started.headers.get("location") ?? "");
  expect(google.host).toBe("accounts.google.com");
  const { publicKey, privateKey } = (await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const text = (value: object): string =>
    encodeBase64Url(new TextEncoder().encode(JSON.stringify(value)));
  const now = Math.floor(Date.now() / 1_000);
  const signed = `${text({ alg: "RS256", kid: "journey" })}.${text({
    iss: "https://accounts.google.com",
    aud: google.searchParams.get("client_id"),
    sub: subject,
    email: `${subject}@example.test`,
    email_verified: true,
    name: subject,
    nonce: google.searchParams.get("nonce"),
    iat: now,
    exp: now + 600,
  })}`;
  const signature = encodeBase64Url(
    new Uint8Array(
      await crypto.subtle.sign(
        "RSASSA-PKCS1-v1_5",
        privateKey,
        new TextEncoder().encode(signed),
      ),
    ),
  );
  network.use(
    http.post(
      "https://oauth2.googleapis.com/token",
      () => HttpResponse.json({ id_token: `${signed}.${signature}` }),
      { once: true },
    ),
    http.get("https://www.googleapis.com/oauth2/v3/certs", async () =>
      HttpResponse.json({
        keys: [
          {
            ...((await crypto.subtle.exportKey(
              "jwk",
              publicKey,
            )) as JsonWebKey),
            kid: "journey",
            use: "sig",
            alg: "RS256",
          },
        ],
      }),
    ),
  );
  const returned = await browser.open(
    `/v1/control/auth/google/callback?${new URLSearchParams({
      code: "journey",
      state: google.searchParams.get("state") ?? "",
    })}`,
  );
  expect(returned.status, await returned.clone().text()).toBe(302);
  return returned.headers.get("location") ?? "";
}
