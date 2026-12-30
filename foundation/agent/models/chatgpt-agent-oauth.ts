import { encodeBase64Url, isRecord, parseJsonOrNull } from "@kiji-kinetics/std";
import { jwtClaims } from "@kiji-kinetics/kernel/lenient-base64";
import { pkceChallenge } from "@kiji-kinetics/connections/provider-adapters/authorization";
import type { Result } from "@kiji-kinetics/kernel/result";
import { RequestDeadline } from "@kiji-kinetics/kernel/request-deadline";

const AUTHORIZE_URL = "https://auth.openai.com/api/accounts/authorize";
const TOKEN_URL = "https://auth.openai.com/api/accounts/oauth/token";
const RESOURCE = "https://api.openai.com/v1";
const DYNAMIC_CLIENT_ID = "dynamic_agent_client";
const AGENT_NAME = "Kiji Sous Chef";
const DIRECT_TOKEN_SCOPE = "chatgpt.tokens.use.direct";
const SCOPE = `openid profile email offline_access resource.invoke ${DIRECT_TOKEN_SCOPE}`;
const CHATGPT_AGENT_REDIRECT_URI = "http://127.0.0.1:1455/auth/callback";
const JWT_AUTH_CLAIM = "https://api.openai.com/auth";
const MAX_PASTED_ADDRESS_LENGTH = 8_192;

export type ChatGptAgentSignIn = Readonly<{
  authorizationUrl: string;
  state: string;
  nonce: string;
  codeVerifier: string;
  clientId: string | null;
  hostId: string;
}>;

export type ChatGptAgentProfile = Readonly<{
  clientId: string;
  hostId: string;
  idToken: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  scopes: readonly string[];
}>;

export type ChatGptAgentReuse = Pick<
  ChatGptAgentProfile,
  "clientId" | "hostId" | "idToken"
>;

type ChatGptAgentCallbackError = Readonly<{
  code:
    | "chatgpt_sign_in_address_invalid"
    | "chatgpt_sign_in_denied"
    | "chatgpt_sign_in_client_mismatch";
}>;

type ChatGptAgentTokenError = Readonly<{
  code:
    | "chatgpt_oauth_provider_unavailable"
    | "chatgpt_oauth_grant_refused"
    | "chatgpt_oauth_scope_missing";
}>;

export async function startChatGptAgentSignIn(
  reuse: ChatGptAgentReuse | null,
): Promise<Readonly<{ signIn: ChatGptAgentSignIn }>> {
  const signIn = {
    state: randomValue(),
    nonce: randomValue(),
    codeVerifier: randomValue(),
    clientId: reuse?.clientId ?? null,
    hostId: reuse?.hostId ?? `urn:uuid:${crypto.randomUUID()}`,
  };
  const url = new URL(AUTHORIZE_URL);
  url.search = new URLSearchParams({
    client_id: signIn.clientId ?? DYNAMIC_CLIENT_ID,
    ...(reuse === null
      ? { agent_name_hint: AGENT_NAME }
      : { id_token_hint: reuse.idToken }),
    ext_agent_host_id: signIn.hostId,
    response_type: "code",
    redirect_uri: CHATGPT_AGENT_REDIRECT_URI,
    resource: RESOURCE,
    scope: SCOPE,
    state: signIn.state,
    nonce: signIn.nonce,
    code_challenge: await pkceChallenge(signIn.codeVerifier),
    code_challenge_method: "S256",
  }).toString();
  return { signIn: { ...signIn, authorizationUrl: url.toString() } };
}

export function parseChatGptAgentCallback(
  pasted: unknown,
  signIn: ChatGptAgentSignIn,
): Result<
  Readonly<{ code: string; clientId: string }>,
  ChatGptAgentCallbackError
> {
  const invalid = {
    ok: false,
    error: { code: "chatgpt_sign_in_address_invalid" },
  } as const;
  if (typeof pasted !== "string" || pasted.length > MAX_PASTED_ADDRESS_LENGTH)
    return invalid;
  let url: URL;
  try {
    url = new URL(pasted.trim());
  } catch {
    return invalid;
  }
  const expected = new URL(CHATGPT_AGENT_REDIRECT_URI);
  if (url.origin !== expected.origin || url.pathname !== expected.pathname)
    return invalid;
  if (url.searchParams.get("state") !== signIn.state) return invalid;
  if (url.searchParams.get("error") !== null)
    return { ok: false, error: { code: "chatgpt_sign_in_denied" } };
  const code = url.searchParams.get("code");
  if (code === null || code.length === 0) return invalid;
  const named = url.searchParams.get("client_id")?.trim() || null;
  const clientId = named ?? signIn.clientId;
  if (clientId === null) return invalid;
  if (signIn.clientId !== null && clientId !== signIn.clientId)
    return { ok: false, error: { code: "chatgpt_sign_in_client_mismatch" } };
  return { ok: true, value: { code, clientId } };
}

export async function exchangeChatGptAgentCode(
  providerFetch: typeof fetch,
  signIn: ChatGptAgentSignIn,
  callback: Readonly<{ code: string; clientId: string }>,
): Promise<Result<ChatGptAgentProfile, ChatGptAgentTokenError>> {
  const tokens = await requestTokens(providerFetch, {
    grant_type: "authorization_code",
    client_id: callback.clientId,
    code: callback.code,
    code_verifier: signIn.codeVerifier,
    redirect_uri: CHATGPT_AGENT_REDIRECT_URI,
    resource: RESOURCE,
  });
  if (!tokens.ok) return tokens;
  const idToken = tokens.value.idToken;
  if (idToken === null || jwtClaims(idToken)?.nonce !== signIn.nonce)
    return unavailable();
  return {
    ok: true,
    value: {
      clientId: callback.clientId,
      hostId: signIn.hostId,
      idToken,
      accessToken: tokens.value.accessToken,
      refreshToken: tokens.value.refreshToken,
      expiresAt: tokens.value.expiresAt,
      scopes: tokens.value.scopes,
    },
  };
}

export async function refreshChatGptAgentProfile(
  providerFetch: typeof fetch,
  profile: ChatGptAgentProfile,
): Promise<Result<ChatGptAgentProfile, ChatGptAgentTokenError>> {
  const tokens = await requestTokens(providerFetch, {
    grant_type: "refresh_token",
    client_id: profile.clientId,
    refresh_token: profile.refreshToken,
    resource: RESOURCE,
  });
  if (!tokens.ok) return tokens;
  return {
    ok: true,
    value: {
      ...profile,
      idToken: tokens.value.idToken ?? profile.idToken,
      accessToken: tokens.value.accessToken,
      refreshToken: tokens.value.refreshToken,
      expiresAt: tokens.value.expiresAt,
      scopes: tokens.value.scopes,
    },
  };
}

export function chatGptAgentPlanType(
  profile: ChatGptAgentProfile,
): string | null {
  const auth = jwtClaims(profile.idToken)?.[JWT_AUTH_CLAIM];
  return isRecord(auth) &&
    typeof auth.chatgpt_plan_type === "string" &&
    auth.chatgpt_plan_type.length > 0
    ? auth.chatgpt_plan_type
    : null;
}

export function serializeChatGptAgentSignIn(
  signIn: ChatGptAgentSignIn,
): string {
  return JSON.stringify(signIn);
}

export function parseChatGptAgentSignIn(
  raw: string,
): ChatGptAgentSignIn | null {
  const value = parseJsonOrNull(raw);
  return isRecord(value) &&
    nonEmptyString(value.authorizationUrl) &&
    nonEmptyString(value.state) &&
    nonEmptyString(value.nonce) &&
    nonEmptyString(value.codeVerifier) &&
    (value.clientId === null || nonEmptyString(value.clientId)) &&
    nonEmptyString(value.hostId)
    ? {
        authorizationUrl: value.authorizationUrl,
        state: value.state,
        nonce: value.nonce,
        codeVerifier: value.codeVerifier,
        clientId: value.clientId,
        hostId: value.hostId,
      }
    : null;
}

export function serializeChatGptAgentProfile(
  profile: ChatGptAgentProfile,
): string {
  return JSON.stringify(profile);
}

export function parseChatGptAgentProfile(
  raw: string,
): ChatGptAgentProfile | null {
  const value = parseJsonOrNull(raw);
  return isRecord(value) &&
    nonEmptyString(value.clientId) &&
    nonEmptyString(value.hostId) &&
    nonEmptyString(value.idToken) &&
    nonEmptyString(value.accessToken) &&
    nonEmptyString(value.refreshToken) &&
    typeof value.expiresAt === "number" &&
    Number.isSafeInteger(value.expiresAt) &&
    Array.isArray(value.scopes) &&
    value.scopes.every(nonEmptyString)
    ? {
        clientId: value.clientId,
        hostId: value.hostId,
        idToken: value.idToken,
        accessToken: value.accessToken,
        refreshToken: value.refreshToken,
        expiresAt: value.expiresAt,
        scopes: value.scopes,
      }
    : null;
}

type TokenResponse = Readonly<{
  idToken: string | null;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  scopes: readonly string[];
}>;

async function requestTokens(
  providerFetch: typeof fetch,
  body: Readonly<Record<string, string>>,
): Promise<Result<TokenResponse, ChatGptAgentTokenError>> {
  const deadline = new RequestDeadline(15_000);
  let status: number;
  let raw: unknown;
  try {
    const response = await providerFetch(TOKEN_URL, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams(body).toString(),
      signal: deadline.signal,
      redirect: "manual",
    });
    status = response.status;
    raw = parseJsonOrNull(await response.text());
  } catch {
    return unavailable();
  } finally {
    deadline.end();
  }
  if (
    status >= 400 &&
    status < 500 &&
    isRecord(raw) &&
    typeof raw.error === "string"
  )
    return { ok: false, error: { code: "chatgpt_oauth_grant_refused" } };
  if (
    status !== 200 ||
    !isRecord(raw) ||
    !nonEmptyString(raw.access_token) ||
    !nonEmptyString(raw.refresh_token) ||
    typeof raw.expires_in !== "number" ||
    !Number.isFinite(raw.expires_in) ||
    raw.expires_in <= 0 ||
    typeof raw.scope !== "string"
  )
    return unavailable();
  const scopes = raw.scope.trim().split(/\s+/u).filter(nonEmptyString);
  if (!scopes.includes(DIRECT_TOKEN_SCOPE))
    return { ok: false, error: { code: "chatgpt_oauth_scope_missing" } };
  return {
    ok: true,
    value: {
      idToken: nonEmptyString(raw.id_token) ? raw.id_token : null,
      accessToken: raw.access_token,
      refreshToken: raw.refresh_token,
      expiresAt: Date.now() + raw.expires_in * 1000,
      scopes,
    },
  };
}

function randomValue(): string {
  return encodeBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function unavailable(): Readonly<{ ok: false; error: ChatGptAgentTokenError }> {
  return { ok: false, error: { code: "chatgpt_oauth_provider_unavailable" } };
}
