import { isRecord } from "@kiji-kinetics/std";
import {
  COMMERCE_API_SCOPES,
  COMMERCE_APP_TOKEN_PREFIX,
  CommerceAdminClient,
  CommerceEntityPlaneClient,
  commerceAppInstallationToken,
  type CommerceCredential,
} from "@kiji-kinetics/commerce-client";
import { PANTRY_COMMERCE_APP_ID } from "@kiji-kinetics/commerce-contracts/records/pantry-app";

export type CommerceCaller =
  | Readonly<{ kind: "operator" }>
  | Readonly<{
      kind: "organisation";
      organisationId: string;
      actor?: string;
    }>;

export function commerceClientConfig(
  env: Readonly<{
    COMMERCE_BASE_URL?: string;
    COMMERCE_SERVICE_TOKEN?: string;
    COMMERCE: Readonly<{ fetch: CommerceFetch }>;
  }>,
  fetcher: CommerceFetch | undefined,
  caller: CommerceCaller,
): Readonly<{
  baseUrl: string;
  serviceToken: CommerceCredential;
  fetch: CommerceFetch;
  actor?: string;
}> | null {
  if (
    env.COMMERCE_BASE_URL === undefined ||
    env.COMMERCE_SERVICE_TOKEN === undefined
  )
    return null;
  const commerceFetch = fetcher ?? env.COMMERCE.fetch.bind(env.COMMERCE);
  return caller.kind === "operator"
    ? {
        baseUrl: env.COMMERCE_BASE_URL,
        serviceToken: env.COMMERCE_SERVICE_TOKEN,
        fetch: commerceFetch,
      }
    : {
        baseUrl: env.COMMERCE_BASE_URL,
        ...pantryCommerceAccess(
          env.COMMERCE_SERVICE_TOKEN,
          caller.organisationId,
          commerceFetch,
          caller.actor,
        ),
      };
}

type CommerceFetch = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export function pantryCommerceAccess(
  operatorToken: string,
  organisationId: string,
  commerceFetch: CommerceFetch,
  actor?: string,
): Readonly<{
  serviceToken: CommerceCredential;
  fetch: CommerceFetch;
  actor?: string;
}> {
  return {
    ...(actor === undefined ? {} : { actor }),
    serviceToken: async (merchantId) =>
      readInstallationToken(organisationId, merchantId) ??
      commerceAppInstallationToken(operatorToken, {
        appId: PANTRY_COMMERCE_APP_ID,
        merchantId,
        externalReference: organisationId,
      }),
    fetch: async (input, init) => {
      const retry = input instanceof Request ? input.clone() : input;
      const response = await commerceFetch(input, init);
      if (response.status !== 401 && response.status !== 403) return response;
      const url = new URL(input instanceof Request ? input.url : input);
      const merchant = /^\/v1\/(?:admin|internal)\/merchants\/([^/]+)/u.exec(
        url.pathname,
      )?.[1];
      if (merchant === undefined) return response;
      if (await refusedToken(response)) {
        const token = await readActiveInstallationToken(
          commerceFetch,
          url.origin,
          operatorToken,
          organisationId,
          merchant,
        );
        return token === null || token === sentToken(input, init)
          ? response
          : commerceFetch(...withBearerToken(retry, init, token));
      }
      if (!(await needsInstall(response))) return response;
      const installed = await commerceFetch(
        `${url.origin}/v1/admin/merchants/${merchant}/app-installations/${PANTRY_COMMERCE_APP_ID}`,
        {
          method: "PUT",
          headers: {
            authorization: `Bearer ${operatorToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            scopes: COMMERCE_API_SCOPES,
            externalReference: organisationId,
            label: "Pantry",
          }),
        },
      );
      return installed.ok ? commerceFetch(retry, init) : response;
    },
  };
}

export function createCommerceClient(
  env: Parameters<typeof commerceClientConfig>[0],
  fetcher: typeof fetch | undefined,
  caller: CommerceCaller,
): CommerceAdminClient | null {
  const config = commerceClientConfig(env, fetcher, caller);
  if (config === null) return null;
  try {
    return new CommerceAdminClient(config);
  } catch {
    return null;
  }
}

export function createCommerceEntityPlaneClient(
  env: Parameters<typeof commerceClientConfig>[0],
  fetcher: typeof fetch | undefined,
  caller: CommerceCaller,
): CommerceEntityPlaneClient | null {
  const config = commerceClientConfig(env, fetcher, caller);
  if (config === null) return null;
  try {
    return new CommerceEntityPlaneClient(config);
  } catch {
    return null;
  }
}

export async function installPantryCommerceApp(
  operator: CommerceAdminClient,
  organisationId: string,
  merchantId: string,
): Promise<boolean> {
  const installed = await operator.installApp(
    merchantId,
    PANTRY_COMMERCE_APP_ID,
    {
      scopes: COMMERCE_API_SCOPES,
      externalReference: organisationId,
      label: "Pantry",
    },
  );
  return installed.ok;
}

const INSTALLATION_TOKENS = new Map<string, string>();
const MAX_INSTALLATION_TOKENS = 256;

function installationTokenKey(organisationId: string, merchantId: string) {
  return `${organisationId}\n${merchantId}`;
}

function readInstallationToken(
  organisationId: string,
  merchantId: string,
): string | undefined {
  return INSTALLATION_TOKENS.get(
    installationTokenKey(organisationId, merchantId),
  );
}

async function readActiveInstallationToken(
  commerceFetch: CommerceFetch,
  origin: string,
  operatorToken: string,
  organisationId: string,
  merchant: string,
): Promise<string | null> {
  const key = installationTokenKey(
    organisationId,
    decodeURIComponent(merchant),
  );
  INSTALLATION_TOKENS.delete(key);
  const read = await commerceFetch(
    `${origin}/v1/admin/merchants/${merchant}/app-installations/${PANTRY_COMMERCE_APP_ID}?externalReference=${encodeURIComponent(organisationId)}`,
    { headers: { authorization: `Bearer ${operatorToken}` } },
  );
  if (!read.ok) return null;
  let body: unknown;
  try {
    body = await read.json();
  } catch {
    return null;
  }
  if (
    !isRecord(body) ||
    typeof body.token !== "string" ||
    !body.token.startsWith(`${COMMERCE_APP_TOKEN_PREFIX}_`)
  )
    return null;
  if (INSTALLATION_TOKENS.size >= MAX_INSTALLATION_TOKENS)
    INSTALLATION_TOKENS.clear();
  INSTALLATION_TOKENS.set(key, body.token);
  return body.token;
}

async function refusedToken(response: Response): Promise<boolean> {
  if (response.status !== 401) return false;
  try {
    const body: unknown = await response.clone().json();
    return isRecord(body) && body.code === "unauthorized";
  } catch {
    return false;
  }
}

function sentToken(
  input: string | URL | Request,
  init: RequestInit | undefined,
): string | null {
  const headers = new Headers(
    init?.headers ?? (input instanceof Request ? input.headers : undefined),
  );
  return /^Bearer (.+)$/u.exec(headers.get("authorization") ?? "")?.[1] ?? null;
}

function withBearerToken(
  input: string | URL | Request,
  init: RequestInit | undefined,
  token: string,
): [string | URL | Request, RequestInit | undefined] {
  const headers = new Headers(
    init?.headers ?? (input instanceof Request ? input.headers : undefined),
  );
  headers.set("authorization", `Bearer ${token}`);
  return [input, { ...init, headers }];
}

async function needsInstall(response: Response): Promise<boolean> {
  try {
    const body: unknown = await response.clone().json();
    return (
      typeof body === "object" &&
      body !== null &&
      "code" in body &&
      ((response.status === 401 && body.code === "app_not_installed") ||
        (response.status === 403 && body.code === "missing_scope"))
    );
  } catch {
    return false;
  }
}
