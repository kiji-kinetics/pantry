// The shop's Google Business Profile on the Menu Designer page (Plan 105, phases 0
// and 1). The shop is open Monday to Saturday, 08:00 to 18:00, by its saved
// opening hours (Plan 102); the café menu serves only at lunch, and those
// serving hours do not compare. The shop has two special days ahead. Before
// Google approves Kiji's access, the page gives the values to set by hand.
// Then an admin signs in with Google. Google first refuses the API for the
// project, then answers with two locations. The admin chooses the shop, and
// the page shows each difference: the hours of two days, one special day that
// Google lacks (an old special day on Google does not count) and a missing
// order link. A second open within the hour asks Google nothing. The chat agent reads the
// same differences. A viewer is refused. After the owner corrects the
// profile on Google, the page shows no difference. Pantry sends no change to
// Google at any step. The fake Google only records and answers; product code
// makes each outcome.
import { env, exports } from "cloudflare:workers";
import { http, HttpResponse, type JsonBodyType } from "msw";
import { expect, it } from "vitest";
import {
  addShopDays,
  newConversationId,
  parseGoogleProfilePage,
  shopLocalTime,
  type GoogleProfilePage,
} from "@kiji-kinetics/control-api";
import { encodeBase64Url, isRecord } from "@kiji-kinetics/std";
import {
  chatThrough,
  lastOutput,
  replyToModel,
  toolValue,
  writeArtifact,
  type Script,
} from "./bake-support";
import { publishCafeMenu } from "./cafe-order-support";
import { commerceHeaders, connectCommerceFixture } from "./commerce-support";
import {
  installMemoryFixture,
  joinMember,
  post,
  type Member,
} from "./memory-support";
import { network } from "./network";
import { organisationDatabase } from "./organisation-database";
import { providerClient } from "./pi-sdk-effect-support";
import { saveShopHours } from "./operation-support";

const MERCHANT_ID = "merchant_google_profile";
const RETURN_PATH = "/portal/kiji/cafe/menus?tab=google-maps";
const CALLBACK = "/v1/control/providers/google_business_profile/callback";
const WEEKDAYS = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY"];
const HOUR_MS = 60 * 60 * 1_000;
const TODAY = shopLocalTime("Asia/Tokyo", Date.now()).date;
/** A special day that Google still has from the past: it does not compare. */
const PAST_ON_GOOGLE = addShopDays(TODAY, -3);
/** A closed day on both sides. */
const NEW_YEAR = addShopDays(TODAY, 26);
/** A closed day that only Pantry has at first. */
const TRAINING = addShopDays(TODAY, 9);

type GoogleDate = Readonly<{ year: number; month: number; day: number }>;

function googleDate(date: string): GoogleDate {
  const [year, month, day] = date.split("-").map(Number);
  return { year: year ?? 0, month: month ?? 0, day: day ?? 0 };
}

type GooglePeriod = Readonly<{
  openDay: string;
  openTime: Readonly<{ hours: number }>;
  closeDay: string;
  closeTime: Readonly<{ hours: number }>;
}>;

function period(day: string, opens: number, closes: number): GooglePeriod {
  return {
    openDay: day,
    openTime: { hours: opens },
    closeDay: day,
    closeTime: { hours: closes },
  };
}

/** What the fake Google holds, and each request that reached it. */
type FakeGoogle = {
  approved: boolean;
  accountsWait: Promise<void> | null;
  signInAccepted: boolean;
  shopPeriods: readonly GooglePeriod[];
  shopWebsite: string;
  closedDates: readonly string[];
  orderLinks: readonly Readonly<{ uri: string; placeActionType: string }>[];
  readonly requests: string[];
  readonly tokenForms: Record<string, string>[];
  readonly revoked: string[];
};

function installFakeGoogle(): FakeGoogle {
  const google: FakeGoogle = {
    approved: false,
    accountsWait: null,
    signInAccepted: true,
    shopPeriods: [
      ...WEEKDAYS.map((day) => period(day, 8, 18)),
      period("SATURDAY", 9, 17),
      period("SUNDAY", 10, 16),
    ],
    shopWebsite: "https://old.example/menu",
    closedDates: [PAST_ON_GOOGLE, NEW_YEAR],
    orderLinks: [],
    requests: [],
    tokenForms: [],
    revoked: [],
  };
  type Received = Readonly<{ url: string; method: string; headers: Headers }>;
  const record = (request: Received): void => {
    const url = new URL(request.url);
    google.requests.push(`${request.method} ${url.host}${url.pathname}`);
  };
  const api = (request: Received, body: () => JsonBodyType): Response => {
    record(request);
    if (request.headers.get("authorization") !== "Bearer access-of-refresh")
      return HttpResponse.json(
        { error: { status: "UNAUTHENTICATED" } },
        { status: 401 },
      );
    return google.approved
      ? HttpResponse.json(body())
      : HttpResponse.json(
          { error: { status: "PERMISSION_DENIED" } },
          { status: 403 },
        );
  };
  network.use(
    http.post("https://oauth2.googleapis.com/token", async ({ request }) => {
      record(request);
      const form = Object.fromEntries(
        new URLSearchParams(await request.text()),
      );
      google.tokenForms.push(form);
      if (form.grant_type === "authorization_code")
        return HttpResponse.json({
          access_token: "access-of-code",
          refresh_token: "refresh-of-shop-owner",
          expires_in: 3600,
          scope: "https://www.googleapis.com/auth/business.manage",
          token_type: "Bearer",
        });
      return google.signInAccepted &&
        form.refresh_token === "refresh-of-shop-owner"
        ? HttpResponse.json({
            access_token: "access-of-refresh",
            expires_in: 3600,
            token_type: "Bearer",
          })
        : HttpResponse.json({ error: "invalid_grant" }, { status: 400 });
    }),
    http.post("https://oauth2.googleapis.com/revoke", async ({ request }) => {
      record(request);
      google.revoked.push(
        new URLSearchParams(await request.text()).get("token") ?? "",
      );
      return HttpResponse.json({});
    }),
    http.get(
      "https://mybusinessaccountmanagement.googleapis.com/v1/accounts",
      async ({ request }) => {
        const answer = api(request, () => ({
          accounts: [{ name: "accounts/111", accountName: "Kiji Café group" }],
        }));
        await google.accountsWait;
        return answer;
      },
    ),
    http.get(
      "https://mybusinessbusinessinformation.googleapis.com/v1/accounts/111/locations",
      ({ request }) =>
        api(request, () => ({
          locations: [
            {
              name: "locations/222",
              // The same name as Pantry's, in another case and spacing.
              title: "MEMORY  journeys",
              websiteUri: google.shopWebsite,
              regularHours: { periods: google.shopPeriods },
              specialHours: {
                specialHourPeriods: google.closedDates.map((date) => ({
                  startDate: googleDate(date),
                  closed: true,
                })),
              },
              metadata: { mapsUri: "https://maps.google.com/?cid=222" },
              storefrontAddress: {
                addressLines: ["1-2-3 Minami-Aoyama"],
                locality: "Minato",
              },
            },
            {
              name: "locations/333",
              title: "Kiji Café Kyoto",
              regularHours: { periods: [period("MONDAY", 10, 20)] },
            },
          ],
        })),
    ),
    http.get(
      "https://mybusinessplaceactions.googleapis.com/v1/locations/222/placeActionLinks",
      ({ request }) =>
        api(request, () => ({ placeActionLinks: google.orderLinks })),
    ),
  );
  return google;
}

function setEnv(name: string, value: string): void {
  Object.defineProperty(env, name, { configurable: true, value });
}

async function send(
  person: Member,
  path: string,
  method: "GET" | "POST" | "PUT" | "DELETE" = "GET",
  body?: unknown,
): Promise<Readonly<{ status: number; body: unknown }>> {
  const headers = commerceHeaders(person.session);
  if (method !== "GET") headers.set("idempotency-key", crypto.randomUUID());
  const response = await exports.default.fetch(`https://localhost${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: await response.json() };
}

async function callback(query: string): Promise<string> {
  const response = await exports.default.fetch(
    `https://localhost${CALLBACK}?${query}`,
    { redirect: "manual" },
  );
  expect(response.status).toBe(303);
  return response.headers.get("location") ?? "";
}

function agentScripts(): Readonly<Record<string, Script>> {
  return {
    READPROFILE: {
      tool: "google_profile_read",
      args: () => ({}),
      ask: ["commerce.entity_plane.context"],
    },
  };
}

it(
  "shows the shop's Google profile beside Pantry, reads Google at most once an hour and changes nothing on Google",
  { timeout: 300_000 },
  async () => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, viewer } = fixture;
    const staff = await joinMember(
      fixture.organisationId,
      "google-profile-staff",
      "operator",
    );
    const orgPath = `/v1/control/organisations/${encodeURIComponent(fixture.organisationId)}`;
    const profilePath = `${orgPath}/google-profile`;
    await connectCommerceFixture(
      owner.organisationId,
      owner.userId,
      MERCHANT_ID,
    );
    const demo = await providerClient().provisionDemo({
      schemaVersion: "commerce.provision-demo.v2",
      externalReference: owner.organisationId,
      merchantId: MERCHANT_ID,
      profile: "cafe_patisserie",
      createdAt: new Date().toISOString(),
    });
    expect(demo.ok).toBe(true);
    await publishCafeMenu(MERCHANT_ID, {
      kind: "schedule",
      timeZone: "Asia/Tokyo",
      slots: [
        {
          days: ["mon", "tue", "wed", "thu", "fri", "sat"],
          startsAt: "11:00",
          endsAt: "14:00",
        },
      ],
    });
    const openDay = {
      closed: false,
      opensAtMinute: 8 * 60,
      closesAtMinute: 18 * 60,
    };
    const closedDay = (date: string, reason: string) => ({
      date,
      ...openDay,
      closed: true,
      reason,
    });
    const savedHours = await saveShopHours(fixture, owner, {
      hours: {
        timeZone: "Asia/Tokyo",
        week: [
          ...Array.from({ length: 6 }, () => openDay),
          { ...openDay, closed: true },
        ],
        specialDays: [
          closedDay(TRAINING, "Staff training"),
          closedDay(NEW_YEAR, "New Year"),
        ],
      },
      specialDaysFrom: TODAY,
    });
    expect(savedHours.status, JSON.stringify(savedHours.body)).toBe(200);
    const google = installFakeGoogle();
    const readPage = async (person: Member): Promise<GoogleProfilePage> => {
      const answer = await send(person, profilePath);
      expect(answer.status, JSON.stringify(answer.body)).toBe(200);
      return parseGoogleProfilePage(answer.body);
    };
    /** One hour passes for the saved profile: the test has no other clock. */
    const anHourPasses = async (): Promise<void> => {
      await organisationDatabase(fixture.organisationId)
        .prepare(
          "UPDATE google_profile_link SET profile_read_at = profile_read_at - ? WHERE organisation_id = ?",
        )
        .bind(HOUR_MS + 1, fixture.organisationId)
        .run();
    };

    // 1. Phase 0: Google has not approved Kiji, so this deployment has no
    //    Google sign-in. The page gives the values to set by hand.
    const menuPage = await send(owner, `${orgPath}/commerce/menu-publication`);
    const orderPageUrl = isRecord(menuPage.body) ? menuPage.body.shopUrl : null;
    expect(typeof orderPageUrl).toBe("string");
    const open = [{ opens: "08:00", closes: "18:00" }];
    const closedOn = (date: string) => ({
      date,
      closed: true,
      opens: null,
      closes: null,
    });
    const byHand = await readPage(staff);
    expect(byHand).toMatchObject({
      state: "not_configured",
      canManage: false,
      pantry: {
        name: "Memory journeys",
        hours: { mon: open, fri: open, sat: open, sun: [] },
        timeZone: "Asia/Tokyo",
        specialDays: [closedOn(TRAINING), closedOn(NEW_YEAR)],
        orderPageUrl,
      },
      profile: null,
      differences: [],
    });
    expect(
      await send(admin, `${profilePath}/start`, "POST", {
        returnPath: RETURN_PATH,
      }),
    ).toMatchObject({
      status: 409,
      body: { error: "google_profile_not_configured" },
    });

    // 2. Google approves the OAuth client. A viewer has no page, and staff
    //    cannot sign in.
    setEnv("GOOGLE_PROFILE_OAUTH_CLIENT_ID", "kiji-profile-client");
    setEnv("GOOGLE_PROFILE_OAUTH_CLIENT_SECRET", "kiji-profile-secret");
    const viewerPage = await send(viewer, profilePath);
    expect(viewerPage).toMatchObject({
      status: 404,
      body: { error: "organisation_role_insufficient" },
    });
    expect((await readPage(staff)).state).toBe("not_connected");
    const staffStart = await send(staff, `${profilePath}/start`, "POST", {});
    expect(staffStart.body).toMatchObject({
      error: "organisation_role_insufficient",
    });

    // 3. A sign-in that the person refuses on Google's page ends with no
    //    connection, and its return address stays inside the Portal.
    const refusedStart = await send(admin, `${profilePath}/start`, "POST", {
      returnPath: "//evil.example/portal",
    });
    const refusedUrl = new URL(
      (refusedStart.body as { authorizationUrl: string }).authorizationUrl,
    );
    const refusedState = refusedUrl.searchParams.get("state") ?? "";
    expect(
      await callback(
        `error=access_denied&state=${encodeURIComponent(refusedState)}`,
      ),
    ).toBe(
      "https://localhost/portal?google_profile=google_profile_sign_in_refused",
    );
    expect((await readPage(admin)).state).toBe("not_connected");

    // 4. The admin signs in. The request to Google asks for the profile
    //    scope, and the code exchange proves the PKCE pair.
    const started = await send(admin, `${profilePath}/start`, "POST", {
      returnPath: RETURN_PATH,
    });
    expect(started.status, JSON.stringify(started.body)).toBe(200);
    const consent = new URL(
      (started.body as { authorizationUrl: string }).authorizationUrl,
    );
    const state = consent.searchParams.get("state") ?? "";
    expect(`${consent.origin}${consent.pathname}`).toBe(
      "https://accounts.google.com/o/oauth2/v2/auth",
    );
    expect(Object.fromEntries(consent.searchParams)).toMatchObject({
      client_id: "kiji-profile-client",
      redirect_uri: `https://localhost${CALLBACK}`,
      scope: "https://www.googleapis.com/auth/business.manage",
      access_type: "offline",
      code_challenge_method: "S256",
    });
    expect(
      await callback(`code=wrong&state=${encodeURIComponent(`${state}x`)}`),
    ).toBe(
      "https://localhost/portal?google_profile=google_profile_state_invalid",
    );
    expect(google.tokenForms).toHaveLength(0);
    const query = `code=code-of-owner&state=${encodeURIComponent(state)}`;
    expect(await callback(query)).toBe(`https://localhost${RETURN_PATH}`);
    const exchange = google.tokenForms[0] ?? {};
    expect(exchange).toMatchObject({
      grant_type: "authorization_code",
      code: "code-of-owner",
      client_id: "kiji-profile-client",
      client_secret: "kiji-profile-secret",
      redirect_uri: `https://localhost${CALLBACK}`,
    });
    const challenge = encodeBase64Url(
      new Uint8Array(
        await crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(exchange.code_verifier ?? ""),
        ),
      ),
    );
    expect(challenge).toBe(consent.searchParams.get("code_challenge"));
    // A state works one time.
    expect(await callback(query)).toBe(
      "https://localhost/portal?google_profile=google_profile_state_invalid",
    );
    expect(google.tokenForms).toHaveLength(1);

    // 5. Google refuses the API for Kiji's project: the page waits, and it
    //    asks again only after an hour.
    const waiting = await readPage(admin);
    expect(waiting).toMatchObject({
      state: "waiting_for_google",
      canManage: true,
      profile: null,
    });
    const requestsWhileWaiting = google.requests.length;
    expect((await readPage(staff)).state).toBe("waiting_for_google");
    expect(google.requests).toHaveLength(requestsWhileWaiting);

    // 6. Google approves the API. The account manages two locations, so the
    //    admin chooses the shop.
    google.approved = true;
    await anHourPasses();
    const choice = await readPage(admin);
    expect(choice).toMatchObject({
      state: "choose_location",
      account: "Kiji Café group",
      locations: [
        {
          location: "locations/222",
          title: "MEMORY  journeys",
          address: "1-2-3 Minami-Aoyama, Minato",
        },
        { location: "locations/333", title: "Kiji Café Kyoto", address: null },
      ],
      profile: null,
    });
    expect(
      await send(staff, `${profilePath}/location`, "POST", {
        location: "locations/222",
      }),
    ).toMatchObject({ body: { error: "organisation_role_insufficient" } });
    expect(
      await send(admin, `${profilePath}/location`, "POST", {
        location: "locations/999",
      }),
    ).toMatchObject({
      status: 422,
      body: { error: "google_profile_location_unknown" },
    });
    const slowGoogle = Promise.withResolvers<void>();
    google.accountsWait = slowGoogle.promise;
    await anHourPasses();
    const requestsBeforeSlowRead = google.requests.length;
    const slowRead = readPage(staff);
    await expect
      .poll(() => google.requests.length, { timeout: 20_000 })
      .toBe(requestsBeforeSlowRead + 2);
    expect(
      (
        await send(admin, `${profilePath}/location`, "POST", {
          location: "locations/222",
        })
      ).status,
    ).toBe(200);
    google.accountsWait = null;
    slowGoogle.resolve();
    expect((await slowRead).state).toBe("choose_location");

    // 7. The page shows the profile and each difference: Saturday and Sunday
    //    differ, and the profile does not have the order page. The names are
    //    the same name.
    const differing = await readPage(staff);
    const expectedDifferences = [
      {
        field: "hours",
        day: "sat",
        pantry: open,
        google: [{ opens: "09:00", closes: "17:00" }],
      },
      {
        field: "hours",
        day: "sun",
        pantry: [],
        google: [{ opens: "10:00", closes: "16:00" }],
      },
      {
        field: "special_day",
        date: TRAINING,
        pantry: closedOn(TRAINING),
        google: null,
      },
      {
        field: "order_link",
        pantry: orderPageUrl,
        google: ["https://old.example/menu"],
      },
    ];
    expect(differing).toMatchObject({
      state: "connected",
      canManage: false,
      account: "Kiji Café group",
      locations: [],
      profile: {
        location: "locations/222",
        websiteUri: "https://old.example/menu",
        mapsUri: "https://maps.google.com/?cid=222",
        specialDays: [closedOn(PAST_ON_GOOGLE), closedOn(NEW_YEAR)],
      },
      stale: false,
    });
    expect(differing.differences).toEqual(expectedDifferences);

    // 8. A second open within the hour asks Google nothing.
    const requestsAfterRead = google.requests.length;
    const again = await readPage(owner);
    expect(again.differences).toEqual(expectedDifferences);
    expect(again.readAt).toBe(differing.readAt);
    expect(google.requests).toHaveLength(requestsAfterRead);

    // 9. The chat agent reads the same differences for the owner, also
    //    without a request to Google. A viewer has no Portal chat.
    const journey = { outputs: {}, offered: new Set<string>() };
    network.use(
      http.post(
        "https://openrouter.ai/api/v1/chat/completions",
        replyToModel.bind(null, journey, agentScripts),
      ),
    );
    await chatThrough(fixture, owner, "READPROFILE", 2);
    const agentRead = toolValue(lastOutput(journey, "READPROFILE"));
    expect(agentRead).toMatchObject({
      state: "connected",
      differences: expectedDifferences,
      pantry: { orderPageUrl },
    });
    expect(agentRead).not.toHaveProperty("canManage");
    expect(google.requests).toHaveLength(requestsAfterRead);
    const viewerChat = await post(viewer, fixture.paths.chat, {
      kind: "message",
      conversationId: newConversationId(),
      requestId: "request_viewer_google_profile",
      model: fixture.route.model,
      text: "READPROFILE now.",
      browserContext: { kind: "unavailable" },
    });
    expect(await viewerChat.json()).toMatchObject({
      error: "organisation_role_insufficient",
    });

    // 10. The owner corrects the profile on Google by hand, the special day
    //     too. After an hour the page reads Google one time and shows no
    //     difference.
    google.shopPeriods = [
      ...WEEKDAYS.map((day) => period(day, 8, 18)),
      period("SATURDAY", 8, 18),
    ];
    google.closedDates = [PAST_ON_GOOGLE, TRAINING, NEW_YEAR];
    google.orderLinks = [
      {
        uri: String(orderPageUrl).replace(/\/$/u, ""),
        placeActionType: "FOOD_ORDERING",
      },
    ];
    expect((await readPage(staff)).differences).toEqual(expectedDifferences);
    await anHourPasses();
    const matching = await readPage(staff);
    expect(matching).toMatchObject({ state: "connected", differences: [] });
    expect(matching.readAt).toBeGreaterThan(differing.readAt ?? 0);
    const readRequests = google.requests.slice(requestsAfterRead);
    expect(readRequests).toEqual([
      "POST oauth2.googleapis.com/token",
      "GET mybusinessaccountmanagement.googleapis.com/v1/accounts",
      "GET mybusinessbusinessinformation.googleapis.com/v1/accounts/111/locations",
      "GET mybusinessplaceactions.googleapis.com/v1/locations/222/placeActionLinks",
    ]);

    await anHourPasses();
    const olderAnswer = Promise.withResolvers<void>();
    google.approved = false;
    google.accountsWait = olderAnswer.promise;
    const requestsBeforeOlderRead = google.requests.length;
    const olderRead = readPage(staff);
    await expect
      .poll(() => google.requests.length, { timeout: 20_000 })
      .toBe(requestsBeforeOlderRead + 2);
    google.approved = true;
    google.accountsWait = null;
    const newerRead = await readPage(owner);
    expect(newerRead).toMatchObject({ state: "connected", differences: [] });
    olderAnswer.resolve();
    expect(await olderRead).toMatchObject({
      state: "connected",
      readAt: newerRead.readAt,
    });
    expect(await readPage(owner)).toEqual(newerRead);

    // 11. Google stops the sign-in. The page asks for a new one and reads no
    //     profile until then.
    google.signInAccepted = false;
    await anHourPasses();
    expect(await readPage(admin)).toMatchObject({
      state: "reconnect",
      profile: null,
      differences: [],
    });
    const requestsWhenRefused = google.requests.length;
    await anHourPasses();
    expect((await readPage(admin)).state).toBe("reconnect");
    expect(google.requests).toHaveLength(requestsWhenRefused);

    // 12. An admin disconnects: Kiji's access at Google ends, and the page
    //     is not connected. Staff cannot disconnect.
    expect((await send(staff, profilePath, "DELETE", {})).body).toMatchObject({
      error: "organisation_role_insufficient",
    });
    expect((await send(admin, profilePath, "DELETE", {})).status).toBe(200);
    expect(google.revoked).toEqual(["refresh-of-shop-owner"]);
    expect(await readPage(owner)).toMatchObject({
      state: "not_connected",
      account: null,
      profile: null,
    });

    // Pantry sent no change to Google: each request is a read of the three
    // profile APIs or a call of the OAuth endpoints.
    const kinds = [...new Set(google.requests)].sort();
    expect(kinds).toEqual([
      "GET mybusinessaccountmanagement.googleapis.com/v1/accounts",
      "GET mybusinessbusinessinformation.googleapis.com/v1/accounts/111/locations",
      "GET mybusinessplaceactions.googleapis.com/v1/locations/222/placeActionLinks",
      "POST oauth2.googleapis.com/revoke",
      "POST oauth2.googleapis.com/token",
    ]);

    await writeArtifact("plan-105/google-profile.json", {
      byHand: byHand.pantry,
      viewerPage,
      choice: choice.locations,
      differences: differing.differences,
      agentDifferences: agentRead.differences,
      afterCorrection: matching.differences,
      googleRequests: google.requests,
    });
  },
);
