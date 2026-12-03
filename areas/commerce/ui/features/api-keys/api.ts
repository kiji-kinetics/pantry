import { isRecord } from "@kiji-kinetics/std";
import {
  controlMutation,
  controlRead,
} from "@kiji-kinetics/control/portal/control-client";
import { type CommerceApiKey, parseKey, unexpected } from "@kiji-kinetics/control-api/portal/api-keys";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { shopErrorText, shopRefusalCode } from "../shop-errors";
import { API_KEY_MESSAGES, type GrantableScope } from "./api-key-messages";

export type { GrantableScope } from "./api-key-messages";

/** Every scope that an owner can give a key, in the order the form shows them. */
export const GRANTABLE_SCOPES = Object.keys(
  API_KEY_MESSAGES.en.scopes,
) as readonly GrantableScope[];

/** A new key and its secret. The Platform answers the secret one time only. */
type IssuedCommerceApiKey = Readonly<{
  apiKey: CommerceApiKey;
  key: string | null;
}>;

function keysPath(organisationId: string): string {
  return `/v1/control/organisations/${encodeURIComponent(organisationId)}/commerce/api-keys`;
}

export async function readCommerceApiKeys(
  organisationId: string,
): Promise<readonly CommerceApiKey[]> {
  const raw = await controlRead(keysPath(organisationId));
  const list = isRecord(raw) ? raw.apiKeys : undefined;
  if (!Array.isArray(list)) throw unexpected();
  return list.map((item: unknown) => parseKey(item));
}

export async function issueCommerceApiKey(
  organisationId: string,
  draft: Readonly<{ label: string; scopes: readonly GrantableScope[] }>,
): Promise<IssuedCommerceApiKey> {
  const raw = await controlMutation(
    keysPath(organisationId),
    "POST",
    { label: draft.label, scopes: draft.scopes },
    undefined,
    // Each submission is a new key; a retry of a failed send uses a new key.
    { kind: "prepared", idempotencyKey: `portal-${crypto.randomUUID()}` },
  );
  if (!isRecord(raw)) throw unexpected();
  return {
    apiKey: parseKey(raw.apiKey),
    key: typeof raw.key === "string" ? raw.key : null,
  };
}

export async function revokeCommerceApiKey(
  organisationId: string,
  credentialId: string,
): Promise<CommerceApiKey> {
  const raw = await controlMutation(
    `${keysPath(organisationId)}/${encodeURIComponent(credentialId)}/revocation`,
    "POST",
    {},
    undefined,
    `commerce_api_key.revoke:${credentialId}`,
  );
  if (!isRecord(raw)) throw unexpected();
  return parseKey(raw.apiKey);
}

export function apiKeyErrorMessage(error: unknown): string {
  const text = API_KEY_MESSAGES[portalLanguage()];
  switch (shopRefusalCode(error)) {
    case "api_key_rejected":
      return text.scopesRefused;
    case "api_key_not_found":
      return text.notListed;
    case "api_key_request_invalid":
      return text.needNameAndScope;
    case "commerce_binding_missing":
      return shopErrorText().noShop;
    case "commerce_unavailable":
      return shopErrorText().unreachable;
    default:
      return error instanceof Error
        ? error.message
        : shopErrorText().unreachable;
  }
}
