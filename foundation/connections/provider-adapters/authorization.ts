import { encodeBase64Url, isRecord } from "@kiji-kinetics/std";

export const SHORT_PROVIDER_STATE_TTL_MS = 10 * 60 * 1_000;
export const STRIPE_PROVIDER_STATE_TTL_MS = 2 * 60 * 60 * 1_000;

export function configuredValue(raw: string | undefined): string | null {
  const value = raw?.trim() ?? "";
  return value.length === 0 ? null : value;
}

export function exactScopeIsGranted(
  requiredScope: string,
  grantedScopes: ReadonlySet<string>,
): boolean {
  return grantedScopes.has(requiredScope);
}

/** Whether the granted scopes hold each scope that the adapter requires. */
export function scopesAreComplete(
  adapter: Readonly<{
    requiredScopes: readonly string[];
    scopeIsGranted: (
      requiredScope: string,
      grantedScopes: ReadonlySet<string>,
    ) => boolean;
  }>,
  grantedScopes: readonly string[],
): boolean {
  const granted = new Set(grantedScopes);
  return adapter.requiredScopes.every((requiredScope) =>
    adapter.scopeIsGranted(requiredScope, granted),
  );
}

export function parseProviderOnlyStartContext<
  P extends
    | "airtable"
    | "dropbox"
    | "gmail"
    | "google_drive"
    | "notion"
    | "slack"
    | "square"
    | "stripe"
    | "whatsapp",
>(provider: P, raw: unknown): { readonly provider: P } | null {
  return isRecord(raw) && raw.provider === provider ? { provider } : null;
}

/**
 * The address of Google's consent page for an offline grant with PKCE.
 * `prompt=consent` makes Google return a refresh token on each sign-in, and
 * the grant holds only the scopes of this request.
 */
export function googleOfflineConsentUrl(
  input: Readonly<{
    clientId: string;
    redirectUri: string;
    state: string;
    pkceChallenge: string;
    scopes: readonly string[];
  }>,
): string {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", input.scopes.join(" "));
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("include_granted_scopes", "false");
  url.searchParams.set("state", input.state);
  url.searchParams.set("code_challenge", input.pkceChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

export async function pkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier),
  );
  return encodeBase64Url(new Uint8Array(digest));
}
