// The person asks about any screen of the Portal, from any screen (FND-12).
// The owner has one order open and asks when the money of the card sales
// arrives, when the shop is closed and what goes into a recipe. The agent
// reads the page that shows each answer on the server, and the screen does not
// move. "Show me" then opens Recipes on that recipe. For a thing that the shop
// does not have, the agent has looked before it says so, and it can name each
// place and the role that sees more. Staff ask the same in Slack, with no
// screen at all: they get the same answers, and the role that a page needs
// when it is not theirs.
import { env } from "cloudflare:workers";
import { http, HttpResponse } from "msw";
import { expect, it } from "vitest";
import {
  newConversationId,
  PORTAL_PAGE_LABELS,
  type PortalPage,
  type SurfaceObservationV2,
  type SurfaceRecord,
} from "@kiji-kinetics/control-api";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { createBakerySurfaceReceipt } from "@kiji-kinetics/bakery-model/bakery-surface";
import { parseRecipeCollection } from "@kiji-kinetics/kitchen-control-api";

import { pageCommandCount, pendingPageCommand } from "./chat-journey-support";
import { activateOrganisation } from "./kitchen-slack-support";
import {
  controlPaths,
  createConversation,
  installMemoryFixture,
  post,
  postJson,
  type Member,
} from "./memory-support";
import { network } from "./network";
import {
  allowRecordReads,
  grantToRoles,
  SHOP_TIME_ZONE,
  saveShopHours,
} from "./operation-support";
import {
  askInSlack,
  DM_CHANNEL_ID,
  openReadShop,
  ReadAgent,
  type AskedRead,
} from "./read-journey-support";
import {
  discoverSlackChannel,
  installSlackActorFixture,
  ORGANISATION_ID,
  slackSimulator,
} from "./slack-journey-support";
import {
  connectSquare,
  FakeSquare,
  refreshResources,
  squareAccount,
} from "./square-cafe-support";

const BROWSER = "browser-any-screen";
const DAY_MS = 86_400_000;
const day = (days: number): string =>
  new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
const CLOSED_ON = day(9);
const ARRIVES_ON = day(2);
/** Three card sales, less the fee of Square. */
const SENT = { gross: 41_600, fee: 1_352 };

/** The shop: its recipes, one closed day, and money that is on its way. */
async function openShop(
  owner: Pick<Member, "organisationId" | "userId" | "session">,
): Promise<void> {
  await openReadShop(owner);
  const square = new FakeSquare();
  network.use(
    http.all("https://connect.squareupsandbox.com/*", ({ request }) =>
      square.answer(request),
    ),
  );
  await connectSquare(owner.organisationId, owner.session);
  await refreshResources(
    owner.organisationId,
    owner.session,
    await squareAccount(owner.organisationId),
  );
  square.pay({
    id: "po_this_week",
    status: "SENT",
    arrivalDate: ARRIVES_ON,
    entries: [{ type: "CHARGE", ...SENT }],
  });
  const open = { closed: false, opensAtMinute: 480, closesAtMinute: 1_080 };
  const saved = await saveShopHours(owner, owner, {
    hours: {
      timeZone: SHOP_TIME_ZONE,
      week: [open, open, open, open, open, open, open],
      specialDays: [
        { ...open, date: CLOSED_ON, closed: true, reason: "Oven service" },
      ],
    },
    specialDaysFrom: day(0),
  });
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
  // The owner allowed the agent to read the hours and the records before.
  await grantToRoles(
    owner,
    [CAPABILITY_KEYS.shopHoursRead],
    ["owner", "admin", "operator"],
  );
  await allowRecordReads(
    owner,
    ["order", "product", "recipe_revision"],
    ["owner", "admin", "operator"],
  );
}

/** The three questions: none of them is about the page on the screen. */
const PAYOUTS: AskedRead = {
  question: "When does the money of the card sales reach our bank?",
  page: { page: "payouts" },
  tool: "bank_payouts_read",
  input: { start: day(-7), end: day(8) },
};
const HOURS: AskedRead = {
  question: "On which day are we closed soon, and why?",
  page: { page: "shop-hours" },
  tool: "shop_hours_read",
  input: { from: null, days: 14 },
};
const RECIPE: AskedRead = {
  question: "What goes into our cookie?",
  page: { page: "recipes" },
  tool: "recipe_read",
};

/** What each answer must hold, from the shop and not from the script. */
function expectAnswers(
  asked: Readonly<{
    payouts: { page: unknown; text: string };
    hours: { page: unknown; text: string };
    recipe: { page: unknown; text: string };
  }>,
  cookie: Readonly<{ recipeId: string; ingredients: readonly string[] }>,
): void {
  expect(asked.payouts.page).toMatchObject({ title: "Payouts" });
  expect(asked.payouts.text).toContain(ARRIVES_ON);
  expect(asked.payouts.text).toContain(String(SENT.gross - SENT.fee));
  expect(asked.payouts.text).toContain("on_its_way");
  expect(asked.hours.page).toMatchObject({ title: "Hours & roster" });
  expect(asked.hours.text).toContain(CLOSED_ON);
  expect(asked.hours.text).toContain("Oven service");
  expect(asked.recipe.page).toMatchObject({ title: "Recipes" });
  expect(asked.recipe.text).toContain(cookie.recipeId);
  expect(cookie.ingredients.length).toBeGreaterThan(0);
  for (const name of cookie.ingredients)
    expect(asked.recipe.text).toContain(name);
}

/** The cookie as the Recipes page shows it to this person. */
async function cookieRecipe(
  person: Member,
): Promise<
  Readonly<{ recipeId: string; name: string; ingredients: readonly string[] }>
> {
  const read = await postJson(
    person,
    `${controlPaths(person.organisationId).organisation}/commerce/recipes`,
    null,
  );
  expect(read.status, JSON.stringify(read.body)).toBe(200);
  const { recipes, items } = parseRecipeCollection(read.body);
  const recipe = recipes.find(({ name }) => /cookie/iu.test(name));
  if (recipe === undefined)
    throw new Error(`No cookie in ${recipes.map(({ name }) => name).join()}`);
  return {
    recipeId: recipe.recipeId,
    name: recipe.name,
    ingredients: recipe.inputs.map(
      ({ inventoryItemId }) =>
        items.find(({ id }) => id === inventoryItemId)?.name ?? "no item",
    ),
  };
}

it(
  "answers about Payouts, Hours and a recipe from the Orders page, and opens the recipe only when the person asks to see it",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, paths, route } = fixture;
    await openShop(owner);
    const cookie = await cookieRecipe(owner);
    const agent = new ReadAgent();
    agent.listen();
    const conversationId = newConversationId();
    await createConversation(owner, conversationId, route);
    const onScreen = pageOnScreen("orders", {
      kind: "customer_order",
      id: "order_1042",
      label: "#1042",
    });
    const askHere = (read: AskedRead) =>
      agent.askIn(fixture, owner, conversationId, { ...read, onScreen });

    // 1. Three questions with an order on the screen. The message says where
    //    the person is, and the answers come from three other pages.
    const payouts = await askHere(PAYOUTS);
    const hours = await askHere(HOURS);
    const recipe = await askHere(RECIPE);
    expect(payouts.request).toContain("order_1042");
    expectAnswers({ payouts, hours, recipe }, cookie);
    // No answer moved the screen of the person.
    expect(await pageCommandCount(owner)).toBe(0);

    // 2. "Show me": Recipes opens on the cookie, beside the chat.
    const showing = askHere({
      question: "Show me.",
      tool: "portal_open_page",
      input: { page: "recipes", recordId: cookie.recipeId },
    });
    const effect = await pendingPageCommand(
      owner,
      paths.chat,
      conversationId,
      BROWSER,
    );
    expect(effect.command).toMatchObject({
      command: {
        name: "open_page",
        page: "recipes",
        recordId: cookie.recipeId,
      },
    });
    const opened = async (id: string): Promise<number> =>
      (
        await post(
          owner,
          `${paths.chat}/surface-effects/${effect.effectId}/receipt`,
          {
            receipt: await createBakerySurfaceReceipt(effect, {
              kind: "page_completed",
              observation: pageOnScreen("recipes", {
                kind: "recipe",
                id,
                label: cookie.name,
              }),
            }),
          },
        )
      ).status;
    // A browser that shows another recipe did not do it.
    expect(await opened("recipe_other")).toBe(409);
    expect(await opened(cookie.recipeId)).toBe(200);
    const shown = await showing;
    expect(shown.text).toContain("page_completed");
    expect(shown.text).toContain(cookie.recipeId);
    expect(await pageCommandCount(owner)).toBe(1);

    // 3. The shop does not make it. The agent looked on the page that would
    //    show it before it answers, and its instructions say to name the place.
    const missing = await askHere({
      question: "How much butter goes into our kouign-amann?",
      page: { page: "recipes" },
      tool: "recipe_read",
    });
    expect(missing.request).toContain(
      "say which pages and records you looked at and which role may see it",
    );
    expect(missing.page).toMatchObject({ title: "Recipes" });
    expect(missing.text).toContain(cookie.name);
    expect(missing.text).not.toMatch(/kouign/iu);
    expect(await pageCommandCount(owner)).toBe(1);

    await keep("chat-any-screen.json", {
      payouts,
      hours,
      recipe,
      shown: shown.answer,
      missing: { page: missing.page, answer: missing.answer },
    });
  },
);

it(
  "gives staff the same answers in Slack, and names what a person without the right needs",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const { ownerSession } = await installSlackActorFixture();
    const owner = {
      organisationId: ORGANISATION_ID,
      userId: ownerSession.session.userId,
      session: ownerSession,
    } as Member;
    await openShop(owner);
    await activateOrganisation();
    await discoverSlackChannel("public_channel", Date.now() - 60_000);
    const cookie = await cookieRecipe(owner);
    const slack = slackSimulator();
    const agent = new ReadAgent();
    agent.listen();
    network.use(
      slack.handler,
      http.get("https://slack.com/api/conversations.info", () =>
        HttpResponse.json({
          ok: true,
          channel: { is_private: false, is_ext_shared: false },
        }),
      ),
    );
    let asked = 0;
    const askSlack = async (read: AskedRead) => {
      asked += 1;
      const script = agent.expectQuestion(read);
      await askInSlack(
        `Ev_ANY_SCREEN_${String(asked)}`,
        DM_CHANNEL_ID,
        `17875003${String(asked).padStart(2, "0")}.000001`,
        read.question,
      );
      await expect
        .poll(() => script.output, { timeout: 30_000 })
        .not.toBeNull();
      return script.outcome();
    };

    // 1. A barista, with no Portal open.
    const payouts = await askSlack(PAYOUTS);
    const hours = await askSlack(HOURS);
    const recipe = await askSlack(RECIPE);
    expectAnswers({ payouts, hours, recipe }, cookie);

    // 2. The month close is for an administrator: the answer names that role.
    const close = await askSlack({
      question: "What stops the close of December?",
      page: { page: "books", tab: "close" },
      tool: "books_month_checks_read",
      input: { month: "2026-12" },
    });

    await keep("chat-any-screen-slack.json", {
      payouts,
      hours,
      recipe,
      close,
    });
    expect(close.text).toContain("needs the admin role or higher");
  },
);

/** The page on the person's screen, as the browser sends it: no content. */
function pageOnScreen(
  page: PortalPage,
  record: SurfaceRecord,
): SurfaceObservationV2 {
  return {
    kind: "surface-observation",
    schemaVersion: 2,
    surface: page,
    area: "commerce",
    instance: {
      browserInstanceId: BROWSER,
      surfaceSessionId: `page-${page}`,
      epoch: 0,
    },
    title: PORTAL_PAGE_LABELS[page],
    path: `/portal/nuki/shop/${page}`,
    record,
    place: { tab: null, filter: null, selected: [], unsaved: false },
    capturedAt: Date.now(),
    view: [],
    state: null,
    commands: [],
    sources: [],
  };
}

async function keep(name: string, record: unknown): Promise<void> {
  const written = await env.JOURNEY_ARTIFACTS.fetch(
    `http://artifacts/plan-200/${name}`,
    { method: "PUT", body: JSON.stringify(record) },
  );
  expect(written.status).toBe(200);
}
