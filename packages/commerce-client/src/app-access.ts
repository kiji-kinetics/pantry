import { encodeBase64Url, sha256Hex } from "@kiji-kinetics/std";
import {
  COMMERCE_API_SCOPES,
  type CommerceApiScope,
} from "@kiji-kinetics/commerce-contracts/records/api-access";

export {
  COMMERCE_API_SCOPES,
  type CommerceApiScope,
} from "@kiji-kinetics/commerce-contracts/records/api-access";

export const COMMERCE_APP_TOKEN_PREFIX = "uca";

export function isCommerceApiScope(
  value: unknown,
): value is CommerceApiScope {
  return COMMERCE_API_SCOPES.some((scope) => scope === value);
}

export async function commerceAppInstallationId(
  appId: string,
  merchantId: string,
): Promise<string> {
  return (
    await sha256Hex(`commerce.app-installation.v1\n${appId}\n${merchantId}`)
  ).slice(0, 24);
}

export async function commerceAppInstallationToken(
  operatorToken: string,
  installation: Readonly<{
    appId: string;
    merchantId: string;
    externalReference: string;
    nonce?: string;
  }>,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(operatorToken),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const secret = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(
      commerceAppTokenMessage(
        installation.appId,
        installation.merchantId,
        installation.externalReference,
        installation.nonce,
      ),
    ),
  );
  const id = await commerceAppInstallationId(
    installation.appId,
    installation.merchantId,
  );
  return `${COMMERCE_APP_TOKEN_PREFIX}_${id}_${encodeBase64Url(new Uint8Array(secret))}`;
}

export function commerceAppTokenMessage(
  appId: string,
  merchantId: string,
  externalReference: string,
  nonce: string | undefined,
): string {
  return nonce === undefined
    ? `commerce.app-token.v1\n${appId}\n${merchantId}\n${externalReference}`
    : `commerce.app-token.v2\n${appId}\n${merchantId}\n${externalReference}\n${nonce}`;
}

export type CommerceCredential =
  string | ((merchantId: string) => Promise<string>);

export async function commerceBearerToken(
  credential: CommerceCredential,
  path: string,
): Promise<string> {
  if (typeof credential === "string") return credential;
  const segment = /^\/v1\/(?:admin|internal|public)\/merchants\/([^/?]+)/u.exec(
    path,
  )?.[1];
  if (segment === undefined) throw new Error("The request names no merchant");
  return credential(decodeURIComponent(segment));
}

const encoder = new TextEncoder();
