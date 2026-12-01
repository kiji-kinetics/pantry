// Gives the large files of repo-binaries.json to the CI jobs of this
// repository (Plan 99). A job sends the OpenID Connect token that GitHub signs
// for it, so neither side keeps a key. The Worker only reads.
import { decodeBase64Url } from "../../packages/std/src/index.ts";
import { ORIGIN } from "./origin.mjs";

const ISSUER = "https://token.actions.githubusercontent.com";
// The ids do not change when a person renames the organisation or the repository.
const OWNER_ID = "358632792";
const REPOSITORY_ID = "1462523488";

/** The clock of GitHub and the clock here can differ by this many seconds. */
const CLOCK_SKEW_S = 60;
/** The keys of GitHub stay this long, and an unknown key id reads them again only after the second value. */
const KEYS_TTL_MS = 10 * 60_000;
const KEYS_RETRY_MS = 60_000;

let keys = new Map();
let keysReadAt = -Infinity;

export default {
  async fetch(request, env) {
    if (request.method !== "GET") return refuse(405);
    const path = /^\/(sha256\/[0-9a-f]{64})$/.exec(
      new URL(request.url).pathname,
    );
    if (path === null) return refuse(404);
    const token = /^Bearer (\S+)$/.exec(
      request.headers.get("authorization") ?? "",
    );
    if (token === null) return refuse(401);
    const verified = await verify(token[1]);
    if (verified !== "allowed")
      return refuse(verified === "refused" ? 401 : 503);
    const object = await env.FILES.get(path[1]);
    if (object === null) return refuse(404);
    return new Response(object.body, {
      headers: {
        "cache-control": "private, no-store",
        "content-length": String(object.size),
        "content-type": "application/octet-stream",
        "x-content-type-options": "nosniff",
      },
    });
  },
};

function refuse(status) {
  return new Response(null, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

/** "allowed", "refused", or "unavailable" when the keys of GitHub cannot be read. */
async function verify(token) {
  const parts = token.split(".");
  if (parts.length !== 3) return "refused";
  let header;
  let claims;
  let signature;
  try {
    header = JSON.parse(text(parts[0]));
    claims = JSON.parse(text(parts[1]));
    signature = decodeBase64Url(parts[2]);
  } catch {
    return "refused";
  }
  if (signature === null) return "refused";
  if (header?.alg !== "RS256" || typeof header.kid !== "string")
    return "refused";
  if (!claimsAllow(claims)) return "refused";
  const key = await githubKey(header.kid);
  if (key === null) return "refused";
  if (key === undefined) return "unavailable";
  const signed = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    signature,
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
  );
  return signed ? "allowed" : "refused";
}

function claimsAllow(claims) {
  const now = Date.now() / 1000;
  return (
    claims?.iss === ISSUER &&
    claims.aud === ORIGIN &&
    claims.repository_owner_id === OWNER_ID &&
    claims.repository_id === REPOSITORY_ID &&
    typeof claims.exp === "number" &&
    claims.exp > now &&
    typeof claims.nbf === "number" &&
    claims.nbf <= now + CLOCK_SKEW_S
  );
}

/** The key with this id, null when GitHub has none, undefined when its keys cannot be read. */
async function githubKey(kid) {
  const age = Date.now() - keysReadAt;
  if (age > KEYS_TTL_MS || (!keys.has(kid) && age > KEYS_RETRY_MS)) {
    const read = await readKeys();
    if (read === undefined) return undefined;
    keys = read;
    keysReadAt = Date.now();
  }
  return keys.get(kid) ?? null;
}

async function readKeys() {
  try {
    const response = await fetch(`${ISSUER}/.well-known/jwks`);
    if (!response.ok) return undefined;
    const { keys: published } = await response.json();
    return new Map(
      await Promise.all(
        published
          .filter((jwk) => jwk.kty === "RSA")
          .map(async (jwk) => [
            jwk.kid,
            await crypto.subtle.importKey(
              "jwk",
              { kty: "RSA", n: jwk.n, e: jwk.e },
              { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
              false,
              ["verify"],
            ),
          ]),
      ),
    );
  } catch {
    return undefined;
  }
}

function text(base64url) {
  return new TextDecoder().decode(decodeBase64Url(base64url));
}
