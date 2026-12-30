import sdkCore from "../../.generated/vault-onepassword/core_bg.wasm";

import type * as sdkTypes from "@1password/sdk";
import { sha256Hex } from "@kiji-kinetics/std";
import {
  handleOnePasswordOperation,
  parseOnePasswordRequest,
  type OnePasswordClient,
} from "@kiji-kinetics/authority/vault-onepassword/handler";

export default {
  fetch: handleRequest,
} satisfies ExportedHandler<VaultOnePasswordEnv>;

type VaultOnePasswordEnv = { readonly PANTRY_DEPLOYMENT_PROFILE: string };

Reflect.set(globalThis, "__opSdkWasm", sdkCore);

const CLIENT_LIFETIME_MS = 10 * 60_000;
const clients = new Map<
  string,
  Readonly<{ client: Promise<OnePasswordClient>; expiresAt: number }>
>();

async function handleRequest(request: Request): Promise<Response> {
  if (request.method !== "POST")
    return Response.json(
      { ok: false, code: "onepassword_request_invalid" },
      { status: 405 },
    );
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const operation = parseOnePasswordRequest(body);
  if (operation === null)
    return Response.json({ ok: false, code: "onepassword_request_invalid" });
  let client: OnePasswordClient;
  try {
    client = await signedInClient(operation.token);
  } catch {
    return Response.json({ ok: false, code: "onepassword_auth_failed" });
  }
  return Response.json(await handleOnePasswordOperation(operation, client));
}

async function signedInClient(token: string): Promise<OnePasswordClient> {
  const key = await sha256Hex(token);
  const now = Date.now();
  const cached = clients.get(key);
  if (cached !== undefined && cached.expiresAt > now) return cached.client;
  const client = createClient(token);
  clients.set(key, { client, expiresAt: now + CLIENT_LIFETIME_MS });
  client.catch(() => clients.delete(key));
  return client;
}

async function createClient(token: string): Promise<OnePasswordClient> {
  const sdk = await import("@1password/sdk");
  const client = await sdk.createClient({
    auth: token,
    integrationName: "Kiji Vault",
    integrationVersion: "1",
  });
  return {
    vaults: { list: () => client.vaults.list() },
    items: {
      list: (vaultId) =>
        client.items.list(vaultId, {
          type: "ByState",
          content: { active: true, archived: false },
        }),
      get: (vaultId, itemId) => client.items.get(vaultId, itemId),
      create: (params) =>
        client.items.create(params as unknown as sdkTypes.ItemCreateParams),
      put: (item) => client.items.put(item as unknown as sdkTypes.Item),
      archive: (vaultId, itemId) => client.items.archive(vaultId, itemId),
    },
  };
}
