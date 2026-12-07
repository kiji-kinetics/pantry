// The shop's Google Business Profile beside what Pantry has (Plan 105,
// phases 0 and 1). The Menu Designer page and the chat agent read through
// `readGoogleProfilePage`, so both see the same differences.
//
// Cost rule: nothing here runs on a timer. A read of the page asks Google
// only when the saved profile is older than one hour, and it then writes one
// row. An Organisation where nobody opens the page reads and writes nothing.
// Phase 1 changes nothing on the profile.
import { readCafeShopFacts } from "@kiji-kinetics/area-cafe-contract/server/shop-facts";
import { shopHours } from "@kiji-kinetics/area-cafe-contract/server/shop-hours";
import { revokeGoogleOAuthToken } from "@kiji-kinetics/area-integrations-contract/server/google-oauth-revocation";
import {
  resolveVaultHandle,
  revokeVaultSecret,
  storeOrganisationPlacementVaultSecret,
} from "@kiji-kinetics/authority/credential-vault/service";
import {
  SHORT_PROVIDER_STATE_TTL_MS,
  pkceChallenge,
} from "@kiji-kinetics/connections/provider-adapters/authorization";
import {
  shopLocalTime,
  specialDaysOfShop,
  weekOfShopHours,
  type GoogleProfilePage,
  type GoogleProfileSnapshot,
} from "@kiji-kinetics/control-api";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  parseVaultHandle,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import { requirePublicOrigin } from "@kiji-kinetics/kernel/public-origin";
import type { Result } from "@kiji-kinetics/kernel/result";
import { encodeBase64Url } from "@kiji-kinetics/std";
import { hashOpaqueSecret } from "@kiji-kinetics/tenancy/data/control-plane";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import {
  exchangeGoogleBusinessProfileCode,
  googleBusinessProfileAuthorizationUrl,
  googleBusinessProfileConfiguration,
  googleBusinessProfileRefusal,
  listGoogleBusinessAccounts,
  listGoogleBusinessLocations,
  listGoogleBusinessOrderLinks,
  refreshGoogleBusinessProfileToken,
  type GoogleBusinessLocation,
  type GoogleBusinessProfileError,
} from "../provider-adapters/google-business-profile";
import { googleProfileDifferences, weekOfGooglePeriods } from "./compare";
import {
  deleteGoogleProfileLink,
  finishGoogleProfileSignIn,
  readGoogleProfileLink,
  readGoogleProfileSignIn,
  saveGoogleProfileLocation,
  saveGoogleProfileRead,
  saveGoogleProfileSignInStart,
  touchGoogleProfileRead,
  type GoogleProfileLink,
} from "./store";

/** Pantry asks Google for the profile at most one time in this interval. */
const GOOGLE_PROFILE_READ_INTERVAL_MS = 60 * 60 * 1_000;
/** The accounts of one sign-in whose locations a read lists. */
const ACCOUNT_LIMIT = 5;

export const GOOGLE_PROFILE_CALLBACK_PATH =
  "/v1/control/providers/google_business_profile/callback";

type Configuration = NonNullable<
  ReturnType<typeof googleBusinessProfileConfiguration>
>;

/** What one read of the page needs. */
export type GoogleProfileRead = Readonly<{
  env: Env;
  db: OrganisationDatabase;
  organisationId: OrganisationId;
  /** The commerce engine client of the person, for the shop's merchant. */
  merchant: Parameters<typeof readCafeShopFacts>[1];
  fetcher: typeof fetch;
  now: number;
}>;

export async function readGoogleProfilePage(
  read: GoogleProfileRead,
  canManage: boolean,
): Promise<
  Result<
    GoogleProfilePage,
    Readonly<{ code: "commerce_unavailable" | "organisation_not_found" }>
  >
> {
  const [facts, row, stored] = await Promise.all([
    readCafeShopFacts(read.env, read.merchant),
    readGoogleProfileLink(read.db, read.organisationId),
    shopHours.use().readAt(read.db, read.organisationId, read.now),
  ]);
  if (facts === null)
    return { ok: false, error: { code: "commerce_unavailable" } };
  if (row === null)
    return { ok: false, error: { code: "organisation_not_found" } };
  const hours = stored === null ? null : weekOfShopHours(stored);
  const today =
    stored === null ? "" : shopLocalTime(stored.timeZone, read.now).date;
  const specialDays = stored === null ? [] : specialDaysOfShop(stored, today);
  const page: GoogleProfilePage = {
    ok: true,
    state: "not_connected",
    canManage,
    pantry: {
      name: row.organisationName,
      hours,
      timeZone: stored?.timeZone ?? null,
      specialDays: [...specialDays],
      orderPageUrl: facts.orderPageUrl,
    },
    account: null,
    locations: [],
    profile: null,
    differences: [],
    readAt: null,
    stale: false,
  };
  const configuration = googleBusinessProfileConfiguration(read.env);
  if (configuration === null)
    return { ok: true, value: { ...page, state: "not_configured" } };
  if (row.link === null) return { ok: true, value: page };
  const current = await currentLink(read, configuration, row.link);
  const profile =
    current.link.state === "connected"
      ? (current.link.saved?.profile ?? null)
      : null;
  return {
    ok: true,
    value: {
      ...page,
      state: current.link.state,
      account: current.link.accountName,
      locations:
        current.link.state === "choose_location"
          ? (current.link.saved?.locations ?? [])
          : [],
      profile,
      differences:
        profile === null
          ? []
          : [
              ...googleProfileDifferences(
                {
                  name: page.pantry.name,
                  hours,
                  specialDays,
                  today,
                  orderPageUrl: facts.orderPageUrl,
                },
                profile,
              ),
            ],
      readAt: current.link.readAt,
      stale: current.stale,
    },
  };
}

type CurrentLink = Readonly<{ link: GoogleProfileLink; stale: boolean }>;

/**
 * The connection as the page shows it. The saved one while it is younger
 * than the interval, and after a refused sign-in until a person signs in
 * again. Else one read of Google, and one row.
 */
async function currentLink(
  read: GoogleProfileRead,
  configuration: Configuration,
  link: GoogleProfileLink,
): Promise<CurrentLink> {
  if (
    link.state === "reconnect" ||
    (link.readAt !== null &&
      read.now - link.readAt < GOOGLE_PROFILE_READ_INTERVAL_MS)
  )
    return { link, stale: false };
  const outcome = await readFromGoogle(read, configuration, link);
  // Google did not answer: the page shows the saved profile.
  if (outcome === null) return { link, stale: link.readAt !== null };
  const next: GoogleProfileLink = { ...link, ...outcome, readAt: read.now };
  if (
    link.state === next.state &&
    link.accountName === next.accountName &&
    link.locationName === next.locationName &&
    JSON.stringify(link.saved) === JSON.stringify(next.saved)
  )
    await touchGoogleProfileRead(read.db, read.organisationId, read.now);
  else
    await saveGoogleProfileRead(read.db, {
      organisationId: read.organisationId,
      state: next.state,
      accountName: next.accountName,
      locationName: next.locationName,
      saved: next.saved,
      readAt: read.now,
    });
  return { link: next, stale: false };
}

type GoogleOutcome = Pick<
  GoogleProfileLink,
  "state" | "accountName" | "locationName" | "saved"
>;

/** Null when Google did not answer, so that nothing changes. */
async function readFromGoogle(
  read: GoogleProfileRead,
  configuration: Configuration,
  link: GoogleProfileLink,
): Promise<GoogleOutcome | null> {
  const refused = (error: GoogleBusinessProfileError): GoogleOutcome | null => {
    switch (googleBusinessProfileRefusal(error)) {
      case "sign_in_refused":
        return { ...link, state: "reconnect", saved: null };
      case "not_approved":
        return { ...link, state: "waiting_for_google", saved: null };
      default:
        return null;
    }
  };
  const secret = await resolveVaultHandle({
    db: read.db,
    keys: read.env,
    organisationId: read.organisationId,
    handle: link.credentialRef,
  });
  if (!secret.ok || secret.value.kind !== "oauth_tokens")
    return { ...link, state: "reconnect", saved: null };
  // The access token is not saved: a read is at most hourly, and the token
  // lasts one hour, so a saved one would be a row for nothing.
  const tokens = await refreshGoogleBusinessProfileToken({
    configuration,
    refreshToken: secret.value.refreshToken,
    fetcher: read.fetcher,
  });
  if (!tokens.ok) return refused(tokens.error);
  const { accessToken } = tokens.value;
  const accounts = await listGoogleBusinessAccounts({
    accessToken,
    fetcher: read.fetcher,
  });
  if (!accounts.ok) return refused(accounts.error);
  const found: Readonly<{
    accountName: string;
    location: GoogleBusinessLocation;
  }>[] = [];
  for (const account of accounts.value.slice(0, ACCOUNT_LIMIT)) {
    const locations = await listGoogleBusinessLocations({
      accessToken,
      account: account.account,
      fetcher: read.fetcher,
    });
    if (!locations.ok) return refused(locations.error);
    for (const location of locations.value)
      found.push({ accountName: account.name, location });
  }
  const chosen =
    found.find((entry) => entry.location.location === link.locationName) ??
    (found.length === 1 ? found[0] : undefined);
  if (chosen === undefined)
    return {
      state: "choose_location",
      accountName: accounts.value[0]?.name ?? null,
      locationName: null,
      saved: {
        locations: found.map(({ location }) => ({
          location: location.location,
          title: location.title,
          address: location.address,
        })),
        profile: null,
      },
    };
  const orderLinks = await listGoogleBusinessOrderLinks({
    accessToken,
    location: chosen.location.location,
    fetcher: read.fetcher,
  });
  if (!orderLinks.ok) return refused(orderLinks.error);
  return {
    state: "connected",
    accountName: chosen.accountName,
    locationName: chosen.location.location,
    saved: {
      locations: [],
      profile: snapshotOf(chosen.location, orderLinks.value),
    },
  };
}

function snapshotOf(
  location: GoogleBusinessLocation,
  orderLinks: readonly string[],
): GoogleProfileSnapshot {
  return {
    location: location.location,
    title: location.title,
    websiteUri: location.websiteUri,
    mapsUri: location.mapsUri,
    hours:
      location.periods === null ? null : weekOfGooglePeriods(location.periods),
    orderLinks: [...orderLinks],
    specialDays: [...location.specialDays],
  };
}

function callbackUri(env: Env): string {
  return `${requirePublicOrigin(env.PANTRY_OAUTH_CALLBACK_ORIGIN ?? env.PANTRY_PUBLIC_ORIGIN)}${GOOGLE_PROFILE_CALLBACK_PATH}`;
}

function randomToken(bytes: number): string {
  return encodeBase64Url(crypto.getRandomValues(new Uint8Array(bytes)));
}

/** A path of the Portal, so that the callback never leaves Pantry. */
function portalReturnPath(raw: unknown): string {
  return typeof raw === "string" &&
    raw.startsWith("/portal") &&
    !raw.startsWith("//") &&
    !raw.includes("\\")
    ? raw
    : "/portal";
}

/**
 * Starts the Google sign-in of an admin. The state names the Organisation,
 * so that the callback finds its database with no session.
 */
export async function startGoogleProfileSignIn(
  input: Readonly<{
    env: Env;
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    userId: string;
    returnPath: unknown;
    now: number;
  }>,
): Promise<
  Result<
    Readonly<{ authorizationUrl: string }>,
    Readonly<{ code: "google_profile_not_configured" }>
  >
> {
  const configuration = googleBusinessProfileConfiguration(input.env);
  if (configuration === null)
    return { ok: false, error: { code: "google_profile_not_configured" } };
  const state = `${input.organisationId}.${randomToken(32)}`;
  const pkceVerifier = randomToken(48);
  await saveGoogleProfileSignInStart(input.db, {
    organisationId: input.organisationId,
    stateHash: await hashOpaqueSecret(state),
    pkceVerifier,
    expiresAt: input.now + SHORT_PROVIDER_STATE_TTL_MS,
    userId: input.userId,
    returnPath: portalReturnPath(input.returnPath),
    now: input.now,
  });
  return {
    ok: true,
    value: {
      authorizationUrl: googleBusinessProfileAuthorizationUrl({
        clientId: configuration.clientId,
        redirectUri: callbackUri(input.env),
        state,
        pkceChallenge: await pkceChallenge(pkceVerifier),
      }),
    },
  };
}

type SignInError = Readonly<{
  code:
    | "google_profile_state_invalid"
    | "google_profile_not_configured"
    | "google_profile_sign_in_refused"
    | "google_profile_unavailable";
  /** Where the person goes back to, when the state named a sign-in. */
  returnPath: string;
}>;

/**
 * Ends a sign-in with the answer of Google: the tokens go to the Vault, and
 * the row keeps their handle. The next read of the page asks Google for the
 * locations. A state works one time.
 */
export async function completeGoogleProfileSignIn(
  input: Readonly<{
    env: Env;
    scope: OrganisationExecutionScope;
    url: URL;
    fetcher: typeof fetch;
    now: number;
  }>,
): Promise<Result<Readonly<{ returnPath: string }>, SignInError>> {
  const { env, scope, now } = input;
  const failed = (
    code: SignInError["code"],
    returnPath = "/portal",
  ): Result<never, SignInError> => ({
    ok: false,
    error: { code, returnPath },
  });
  const state = input.url.searchParams.get("state") ?? "";
  const stateHash = await hashOpaqueSecret(state);
  const organisationId = scope.organisationId;
  const signIn = await readGoogleProfileSignIn(scope.database, {
    organisationId,
    stateHash,
    now,
  });
  if (signIn === null) return failed("google_profile_state_invalid");
  const finish = (
    credentialRef: Parameters<
      typeof finishGoogleProfileSignIn
    >[1]["credentialRef"],
  ) =>
    finishGoogleProfileSignIn(scope.database, {
      organisationId,
      stateHash,
      credentialRef,
      userId: signIn.userId,
      now,
    });
  const configuration = googleBusinessProfileConfiguration(env);
  const code = input.url.searchParams.get("code");
  if (configuration === null || code === null || code.length === 0) {
    // The person refused the consent, or the deployment lost its client.
    await finish(null);
    return failed(
      configuration === null
        ? "google_profile_not_configured"
        : "google_profile_sign_in_refused",
      signIn.returnPath,
    );
  }
  const tokens = await exchangeGoogleBusinessProfileCode({
    configuration,
    code,
    redirectUri: callbackUri(env),
    pkceVerifier: signIn.pkceVerifier,
    fetcher: input.fetcher,
  });
  if (!tokens.ok || tokens.value.refreshToken === null) {
    await finish(null);
    return failed(
      !tokens.ok && googleBusinessProfileRefusal(tokens.error) === "unavailable"
        ? "google_profile_unavailable"
        : "google_profile_sign_in_refused",
      signIn.returnPath,
    );
  }
  const handle = parseVaultHandle(
    `vault:google_business_profile:oauth:${crypto.randomUUID()}`,
  );
  if (!handle.ok) throw new Error("generated vault handle invariant failed");
  const stored = await storeOrganisationPlacementVaultSecret({
    scope,
    keys: env,
    handle: handle.value,
    secret: {
      kind: "oauth_tokens",
      accessToken: tokens.value.accessToken,
      refreshToken: tokens.value.refreshToken,
      expiry: {
        kind: "expires",
        expiresAt: now + tokens.value.expiresInSeconds * 1_000,
      },
    },
    now,
  });
  if (!stored.ok) {
    await finish(null);
    return failed("google_profile_unavailable", signIn.returnPath);
  }
  const forget = (credentialRef: typeof handle.value) =>
    revokeVaultSecret({
      db: scope.database,
      organisationId,
      handle: credentialRef,
      now,
    });
  if (!(await finish(handle.value))) {
    await forget(handle.value);
    return failed("google_profile_state_invalid", signIn.returnPath);
  }
  if (signIn.earlierCredentialRef !== null)
    await forget(signIn.earlierCredentialRef);
  return { ok: true, value: { returnPath: signIn.returnPath } };
}

/** The location that an admin chose from the list of the page. */
export async function chooseGoogleProfileLocation(
  input: Readonly<{
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    location: unknown;
    now: number;
  }>,
): Promise<
  Result<null, Readonly<{ code: "google_profile_location_unknown" }>>
> {
  const row = await readGoogleProfileLink(input.db, input.organisationId);
  const offered = row?.link?.saved?.locations ?? [];
  const { location } = input;
  if (
    typeof location !== "string" ||
    !offered.some((entry) => entry.location === location)
  )
    return { ok: false, error: { code: "google_profile_location_unknown" } };
  await saveGoogleProfileLocation(input.db, {
    organisationId: input.organisationId,
    locationName: location,
    now: input.now,
  });
  return { ok: true, value: null };
}

/**
 * Removes the connection: Kiji's access at Google, the tokens and the saved
 * profile. It changes nothing on the profile. A Google that does not answer
 * does not stop the removal here; the person can also remove the access in
 * their Google account.
 */
export async function disconnectGoogleProfile(
  input: Readonly<{
    env: Env;
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    fetcher: typeof fetch;
    now: number;
  }>,
): Promise<void> {
  const row = await readGoogleProfileLink(input.db, input.organisationId);
  const link = row?.link ?? null;
  if (link !== null) {
    const secret = await resolveVaultHandle({
      db: input.db,
      keys: input.env,
      organisationId: input.organisationId,
      handle: link.credentialRef,
    });
    if (secret.ok && secret.value.kind === "oauth_tokens")
      await revokeGoogleOAuthToken(secret.value.refreshToken, input.fetcher);
    await revokeVaultSecret({
      db: input.db,
      organisationId: input.organisationId,
      handle: link.credentialRef,
      now: input.now,
    });
  }
  await deleteGoogleProfileLink(input.db, input.organisationId);
}
