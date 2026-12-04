// The Google Business Profile protocol (Plan 105): the sign-in of a shop
// owner and the reads of one location: its name, hours, website and order
// links. Phase 1 reads only. The write of the hours (`locations.patch`)
// belongs in this file too, when the Hours page has a source for it.
//
// Google gives these APIs to a project only after an application. Until
// then every call answers 403 or 429 for the project, which `refusal`
// reports as `not_approved`.
import type { MenuHourDay } from "@kiji-kinetics/control-api";
import {
  configuredValue,
  googleOfflineConsentUrl,
} from "@kiji-kinetics/connections/provider-adapters/authorization";
import type { Result } from "@kiji-kinetics/kernel/result";
import { isNonBlankString, isRecord } from "@kiji-kinetics/std";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const ACCOUNTS_URL =
  "https://mybusinessaccountmanagement.googleapis.com/v1/accounts";
const INFORMATION_URL =
  "https://mybusinessbusinessinformation.googleapis.com/v1";
const PLACE_ACTIONS_URL = "https://mybusinessplaceactions.googleapis.com/v1";

/** The one scope of the Business Profile APIs. It also allows changes. */
const GOOGLE_BUSINESS_PROFILE_SCOPE =
  "https://www.googleapis.com/auth/business.manage";

const LOCATION_READ_MASK =
  "name,title,websiteUri,regularHours,specialHours,metadata,storefrontAddress";
/** The accounts and the locations that one read lists. */
const LIST_LIMIT = 100;

type Configuration = Readonly<{ clientId: string; clientSecret: string }>;

type GoogleBusinessProfileEnv = Readonly<{
  GOOGLE_PROFILE_OAUTH_CLIENT_ID?: string;
  GOOGLE_PROFILE_OAUTH_CLIENT_SECRET?: string;
}>;

/** Null until this deployment has the OAuth client of an approved project. */
export function googleBusinessProfileConfiguration(
  env: GoogleBusinessProfileEnv,
): Configuration | null {
  const clientId = configuredValue(env.GOOGLE_PROFILE_OAUTH_CLIENT_ID);
  const clientSecret = configuredValue(env.GOOGLE_PROFILE_OAUTH_CLIENT_SECRET);
  return clientId === null || clientSecret === null
    ? null
    : { clientId, clientSecret };
}

export type GoogleBusinessProfileError =
  | Readonly<{ code: "google_profile_transport_unavailable" }>
  | Readonly<{ code: "google_profile_http_rejected"; status: number }>
  | Readonly<{ code: "google_profile_response_invalid" }>;

/**
 * What a refused call means for the connection: Google refuses the sign-in,
 * Google has not approved the API for the project (or its quota is zero), or
 * Google did not answer.
 */
export function googleBusinessProfileRefusal(
  error: GoogleBusinessProfileError,
): "sign_in_refused" | "not_approved" | "unavailable" {
  if (error.code !== "google_profile_http_rejected") return "unavailable";
  if (error.status === 400 || error.status === 401) return "sign_in_refused";
  return error.status === 403 || error.status === 429
    ? "not_approved"
    : "unavailable";
}

type Tokens = Readonly<{
  accessToken: string;
  /** Null: a refresh answers no new refresh token. */
  refreshToken: string | null;
  expiresInSeconds: number;
}>;

export function googleBusinessProfileAuthorizationUrl(
  input: Readonly<{
    clientId: string;
    redirectUri: string;
    state: string;
    pkceChallenge: string;
  }>,
): string {
  return googleOfflineConsentUrl({
    ...input,
    scopes: [GOOGLE_BUSINESS_PROFILE_SCOPE],
  });
}

export function exchangeGoogleBusinessProfileCode(
  input: Readonly<{
    configuration: Configuration;
    code: string;
    redirectUri: string;
    pkceVerifier: string;
    fetcher: typeof fetch;
  }>,
): Promise<Result<Tokens, GoogleBusinessProfileError>> {
  return requestTokens(input.configuration, input.fetcher, {
    code: input.code,
    code_verifier: input.pkceVerifier,
    grant_type: "authorization_code",
    redirect_uri: input.redirectUri,
  });
}

export function refreshGoogleBusinessProfileToken(
  input: Readonly<{
    configuration: Configuration;
    refreshToken: string;
    fetcher: typeof fetch;
  }>,
): Promise<Result<Tokens, GoogleBusinessProfileError>> {
  return requestTokens(input.configuration, input.fetcher, {
    refresh_token: input.refreshToken,
    grant_type: "refresh_token",
  });
}

async function requestTokens(
  configuration: Configuration,
  fetcher: typeof fetch,
  fields: Readonly<Record<string, string>>,
): Promise<Result<Tokens, GoogleBusinessProfileError>> {
  const body = new URLSearchParams({
    client_id: configuration.clientId,
    client_secret: configuration.clientSecret,
    ...fields,
  });
  const raw = await requestJson(fetcher, TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!raw.ok) return raw;
  const value = raw.value;
  if (
    !isRecord(value) ||
    !isNonBlankString(value.access_token) ||
    typeof value.expires_in !== "number" ||
    !(value.expires_in > 0) ||
    !grantsProfileScope(value.scope)
  )
    return invalid();
  return {
    ok: true,
    value: {
      accessToken: value.access_token,
      refreshToken: isNonBlankString(value.refresh_token)
        ? value.refresh_token
        : null,
      expiresInSeconds: value.expires_in,
    },
  };
}

/** A token answer that names its scopes must name the profile scope. */
function grantsProfileScope(scope: unknown): boolean {
  return (
    scope === undefined ||
    (typeof scope === "string" &&
      scope.split(/\s+/u).includes(GOOGLE_BUSINESS_PROFILE_SCOPE))
  );
}

export type GoogleBusinessAccount = Readonly<{
  /** `accounts/123`. */
  account: string;
  name: string;
}>;

export async function listGoogleBusinessAccounts(
  input: Readonly<{ accessToken: string; fetcher: typeof fetch }>,
): Promise<
  Result<readonly GoogleBusinessAccount[], GoogleBusinessProfileError>
> {
  const url = new URL(ACCOUNTS_URL);
  url.searchParams.set("pageSize", "20");
  const raw = await requestJson(input.fetcher, url, bearer(input.accessToken));
  if (!raw.ok) return raw;
  if (!isRecord(raw.value)) return invalid();
  const accounts: GoogleBusinessAccount[] = [];
  for (const entry of list(raw.value.accounts)) {
    if (!isRecord(entry) || !isResourceName(entry.name, "accounts"))
      return invalid();
    accounts.push({
      account: entry.name,
      name: isNonBlankString(entry.accountName)
        ? entry.accountName
        : entry.name,
    });
  }
  return { ok: true, value: accounts };
}

/** One opening period of the profile. An overnight period ends on the next day. */
export type GoogleBusinessPeriod = Readonly<{
  openDay: MenuHourDay;
  opens: string;
  closeDay: MenuHourDay;
  closes: string;
}>;

type GoogleBusinessSpecialDay = Readonly<{
  date: string;
  closed: boolean;
  opens: string | null;
  closes: string | null;
}>;

export type GoogleBusinessLocation = Readonly<{
  /** `locations/456`. */
  location: string;
  title: string;
  websiteUri: string | null;
  mapsUri: string | null;
  address: string | null;
  /** Null: the profile has no regular hours. */
  periods: readonly GoogleBusinessPeriod[] | null;
  specialDays: readonly GoogleBusinessSpecialDay[];
}>;

/** The locations of one account, at most `LIST_LIMIT`. */
export async function listGoogleBusinessLocations(
  input: Readonly<{
    accessToken: string;
    account: string;
    fetcher: typeof fetch;
  }>,
): Promise<
  Result<readonly GoogleBusinessLocation[], GoogleBusinessProfileError>
> {
  const url = new URL(`${INFORMATION_URL}/${input.account}/locations`);
  url.searchParams.set("readMask", LOCATION_READ_MASK);
  url.searchParams.set("pageSize", String(LIST_LIMIT));
  const raw = await requestJson(input.fetcher, url, bearer(input.accessToken));
  if (!raw.ok) return raw;
  if (!isRecord(raw.value)) return invalid();
  const locations: GoogleBusinessLocation[] = [];
  for (const entry of list(raw.value.locations)) {
    const location = parseLocation(entry);
    if (location === null) return invalid();
    locations.push(location);
  }
  return { ok: true, value: locations };
}

/** The addresses of the links that a customer orders through. */
export async function listGoogleBusinessOrderLinks(
  input: Readonly<{
    accessToken: string;
    location: string;
    fetcher: typeof fetch;
  }>,
): Promise<Result<readonly string[], GoogleBusinessProfileError>> {
  const url = new URL(
    `${PLACE_ACTIONS_URL}/${input.location}/placeActionLinks`,
  );
  url.searchParams.set("pageSize", String(LIST_LIMIT));
  const raw = await requestJson(input.fetcher, url, bearer(input.accessToken));
  if (!raw.ok) return raw;
  if (!isRecord(raw.value)) return invalid();
  const links: string[] = [];
  for (const entry of list(raw.value.placeActionLinks)) {
    if (!isRecord(entry)) return invalid();
    if (
      isNonBlankString(entry.uri) &&
      ORDER_ACTION_TYPES.has(String(entry.placeActionType))
    )
      links.push(entry.uri);
  }
  return { ok: true, value: links };
}

const ORDER_ACTION_TYPES: ReadonlySet<string> = new Set([
  "FOOD_ORDERING",
  "FOOD_DELIVERY",
  "FOOD_TAKEOUT",
  "SHOP_ONLINE",
]);

const GOOGLE_DAYS: Readonly<Record<string, MenuHourDay>> = {
  MONDAY: "mon",
  TUESDAY: "tue",
  WEDNESDAY: "wed",
  THURSDAY: "thu",
  FRIDAY: "fri",
  SATURDAY: "sat",
  SUNDAY: "sun",
};

function parseLocation(raw: unknown): GoogleBusinessLocation | null {
  if (
    !isRecord(raw) ||
    !isResourceName(raw.name, "locations") ||
    typeof raw.title !== "string"
  )
    return null;
  const periods = parsePeriods(raw.regularHours);
  const specialDays = parseSpecialDays(raw.specialHours);
  if (periods === undefined || specialDays === null) return null;
  return {
    location: raw.name,
    title: raw.title,
    websiteUri: isNonBlankString(raw.websiteUri) ? raw.websiteUri : null,
    mapsUri:
      isRecord(raw.metadata) && isNonBlankString(raw.metadata.mapsUri)
        ? raw.metadata.mapsUri
        : null,
    address: addressLine(raw.storefrontAddress),
    periods,
    specialDays,
  };
}

/** Undefined: the value is not hours. Null: the profile has none. */
function parsePeriods(
  raw: unknown,
): readonly GoogleBusinessPeriod[] | null | undefined {
  if (raw === undefined) return null;
  if (!isRecord(raw)) return undefined;
  const periods: GoogleBusinessPeriod[] = [];
  for (const entry of list(raw.periods)) {
    if (!isRecord(entry)) return undefined;
    const openDay = GOOGLE_DAYS[String(entry.openDay)];
    const closeDay = GOOGLE_DAYS[String(entry.closeDay)];
    const opens = clockTime(entry.openTime);
    const closes = clockTime(entry.closeTime);
    if (
      openDay === undefined ||
      closeDay === undefined ||
      opens === null ||
      closes === null
    )
      return undefined;
    periods.push({ openDay, opens, closeDay, closes });
  }
  return periods;
}

function parseSpecialDays(
  raw: unknown,
): readonly GoogleBusinessSpecialDay[] | null {
  if (raw === undefined) return [];
  if (!isRecord(raw)) return null;
  const days: GoogleBusinessSpecialDay[] = [];
  for (const entry of list(raw.specialHourPeriods)) {
    if (!isRecord(entry) || !isRecord(entry.startDate)) return null;
    const { year, month, day } = entry.startDate;
    if (
      typeof year !== "number" ||
      typeof month !== "number" ||
      typeof day !== "number"
    )
      return null;
    const closed = entry.closed === true;
    days.push({
      date: `${String(year).padStart(4, "0")}-${twoDigits(month)}-${twoDigits(day)}`,
      closed,
      opens: closed ? null : clockTime(entry.openTime),
      closes: closed ? null : clockTime(entry.closeTime),
    });
  }
  return days;
}

/** Google leaves out a zero: `{}` is midnight, and `{hours: 24}` ends a day. */
function clockTime(raw: unknown): string | null {
  if (raw === undefined) return "00:00";
  if (!isRecord(raw)) return null;
  const hours = raw.hours ?? 0;
  const minutes = raw.minutes ?? 0;
  if (
    typeof hours !== "number" ||
    typeof minutes !== "number" ||
    !Number.isInteger(hours) ||
    !Number.isInteger(minutes) ||
    hours < 0 ||
    hours > 24 ||
    minutes < 0 ||
    minutes > 59
  )
    return null;
  return `${twoDigits(hours)}:${twoDigits(minutes)}`;
}

function twoDigits(value: number): string {
  return String(value).padStart(2, "0");
}

function addressLine(raw: unknown): string | null {
  if (!isRecord(raw)) return null;
  const parts = [
    ...list(raw.addressLines),
    raw.locality,
    raw.administrativeArea,
    raw.postalCode,
  ].filter(isNonBlankString);
  return parts.length === 0 ? null : parts.join(", ");
}

function isResourceName(value: unknown, collection: string): value is string {
  return (
    typeof value === "string" &&
    new RegExp(`^${collection}/[A-Za-z0-9_-]{1,64}$`, "u").test(value)
  );
}

function list(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

function bearer(accessToken: string): RequestInit {
  return { headers: { authorization: `Bearer ${accessToken}` } };
}

function invalid(): Result<never, GoogleBusinessProfileError> {
  return { ok: false, error: { code: "google_profile_response_invalid" } };
}

async function requestJson(
  fetcher: typeof fetch,
  url: string | URL,
  init: RequestInit,
): Promise<Result<unknown, GoogleBusinessProfileError>> {
  let response: Response;
  try {
    response = await fetcher(url, init);
  } catch {
    return {
      ok: false,
      error: { code: "google_profile_transport_unavailable" },
    };
  }
  if (!response.ok) {
    await response.body?.cancel();
    return {
      ok: false,
      error: { code: "google_profile_http_rejected", status: response.status },
    };
  }
  try {
    return { ok: true, value: await response.json() };
  } catch {
    return invalid();
  }
}
