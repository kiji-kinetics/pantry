import { encodeBase64Url } from "@kiji-kinetics/std";

const KEY_ID = "google-fixture";

export async function googleAccount(
  account: Readonly<{
    clientId: string;
    subject: string;
    email: string;
    name?: string;
  }>,
  authorizationUrl: string,
): Promise<(input: RequestInfo | URL) => Promise<Response>> {
  const nonce = new URL(authorizationUrl).searchParams.get("nonce");
  if (nonce === null) throw new Error("Missing OIDC nonce");
  const pair = await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  );
  if (!("publicKey" in pair)) throw new Error("Expected RSA key pair");
  const issuedAt = Math.floor(Date.now() / 1000);
  const signingInput = `${encodeJson({ alg: "RS256", kid: KEY_ID })}.${encodeJson(
    {
      iss: "https://accounts.google.com",
      aud: account.clientId,
      sub: account.subject,
      exp: issuedAt + 600,
      iat: issuedAt,
      auth_time: issuedAt,
      nonce,
      email: account.email,
      email_verified: true,
      name: account.name ?? account.subject,
    },
  )}`;
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    pair.privateKey,
    new TextEncoder().encode(signingInput),
  );
  const token = `${signingInput}.${encodeBase64Url(new Uint8Array(signature))}`;
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  if (jwk instanceof ArrayBuffer) throw new Error("Expected JWK export");
  return async (input) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url === "https://oauth2.googleapis.com/token")
      return Response.json({ id_token: token });
    if (url === "https://www.googleapis.com/oauth2/v3/certs")
      return Response.json({
        keys: [{ ...jwk, kid: KEY_ID, alg: "RS256", use: "sig" }],
      });
    throw new Error(`Unexpected Google request: ${url}`);
  };
}

function encodeJson(value: unknown): string {
  return encodeBase64Url(new TextEncoder().encode(JSON.stringify(value)));
}
