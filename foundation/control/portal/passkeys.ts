import {
  PASSKEY_ALGORITHMS,
  parsePasskeyList,
  type NewPasskey,
  type Passkey,
  type PasskeyAssertion,
  type PasskeyList,
  type PasskeyRequest,
  type PasskeySetUp,
} from "@kiji-kinetics/control-api";
import { decodeBase64Url, encodeBase64Url } from "@kiji-kinetics/std";
import { controlRead, controlWrite } from "./control-client";

const PASSKEYS_PATH = "/v1/control/passkeys";
const ANSWER_TIME_MS = 5 * 60 * 1000;

export function passkeysSupported(): boolean {
  return (
    typeof PublicKeyCredential === "function" &&
    typeof AuthenticatorAttestationResponse === "function" &&
    "getPublicKey" in AuthenticatorAttestationResponse.prototype
  );
}

export async function readPasskeys(signal?: AbortSignal): Promise<PasskeyList> {
  return parsePasskeyList(await controlRead(PASSKEYS_PATH, signal));
}

export async function removePasskey(credentialId: string): Promise<void> {
  await controlWrite(`${PASSKEYS_PATH}/${credentialId}`, "DELETE", {});
}

export async function signWithPasskey(
  request: PasskeyRequest,
): Promise<PasskeyAssertion | null> {
  const credential = await answered(() =>
    navigator.credentials.get({
      publicKey: {
        challenge: bytes(request.challenge),
        rpId: request.relyingPartyId,
        allowCredentials: request.credentials.map(described),
        userVerification: "required",
        timeout: ANSWER_TIME_MS,
      },
    }),
  );
  if (!(credential?.response instanceof AuthenticatorAssertionResponse))
    return null;
  const { authenticatorData, clientDataJSON, signature } = credential.response;
  return {
    credentialId: text(credential.rawId),
    authenticatorData: text(authenticatorData),
    clientData: text(clientDataJSON),
    signature: text(signature),
  };
}

export async function createPasskey(
  setUp: PasskeySetUp,
  passkeys: readonly Passkey[],
): Promise<boolean> {
  const credential = await answered(() =>
    navigator.credentials.create({
      publicKey: {
        challenge: bytes(setUp.challenge),
        rp: { id: setUp.relyingPartyId, name: "Kiji Pantry" },
        user: {
          id: bytes(setUp.userHandle),
          name: setUp.userName,
          displayName: setUp.userName,
        },
        pubKeyCredParams: PASSKEY_ALGORITHMS.map((alg) => ({
          type: "public-key",
          alg,
        })),
        excludeCredentials: passkeys.map(described),
        authenticatorSelection: {
          residentKey: "preferred",
          userVerification: "required",
        },
        attestation: "none",
        timeout: ANSWER_TIME_MS,
      },
    }),
  );
  if (!(credential?.response instanceof AuthenticatorAttestationResponse))
    return false;
  const { response } = credential;
  const publicKey = response.getPublicKey();
  const algorithm = PASSKEY_ALGORITHMS.find(
    (each) => each === response.getPublicKeyAlgorithm(),
  );
  if (publicKey === null || algorithm === undefined) return false;
  const passkey: NewPasskey = {
    credentialId: text(credential.rawId),
    publicKey: text(publicKey),
    algorithm,
    authenticatorData: text(response.getAuthenticatorData()),
    clientData: text(response.clientDataJSON),
    transports: response.getTransports(),
    name: deviceName(navigator.userAgent),
  };
  await controlWrite(PASSKEYS_PATH, "POST", passkey);
  return true;
}

async function answered(
  ask: () => Promise<Credential | null>,
): Promise<PublicKeyCredential | null> {
  try {
    const credential = await ask();
    return credential instanceof PublicKeyCredential ? credential : null;
  } catch (error) {
    if (error instanceof DOMException) return null;
    throw error;
  }
}

function described({
  credentialId,
  transports,
}: Pick<
  Passkey,
  "credentialId" | "transports"
>): PublicKeyCredentialDescriptor {
  return {
    type: "public-key",
    id: bytes(credentialId),
    transports: transports as AuthenticatorTransport[],
  };
}

const DEVICES = [
  [/iPhone/u, "iPhone"],
  [/iPad/u, "iPad"],
  [/Android/u, "Android"],
  [/Macintosh/u, "Mac"],
  [/Windows/u, "Windows"],
  [/CrOS/u, "Chromebook"],
  [/Linux/u, "Linux"],
] as const;

function deviceName(userAgent: string): string {
  return DEVICES.find(([pattern]) => pattern.test(userAgent))?.[1] ?? "Browser";
}

function bytes(value: string): Uint8Array<ArrayBuffer> {
  const decoded = decodeBase64Url(value);
  if (decoded === null) throw new Error("The passkey request is not valid.");
  return new Uint8Array(decoded);
}

function text(value: ArrayBuffer): string {
  return encodeBase64Url(new Uint8Array(value));
}
