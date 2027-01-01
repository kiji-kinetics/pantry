import { textLimit } from "@kiji-kinetics/contract-schema";
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";

const Base64Url = (maxLength: number) =>
  textLimit(
    Type.String({ pattern: "^[A-Za-z0-9_-]+$", minLength: 1, maxLength }),
  );

export const MAX_PASSKEYS = 10;
const PASSKEY_NAME_MAX_CHARS = 60;

const CredentialId = Base64Url(1_400);
const ClientData = Base64Url(4_000);
const AuthenticatorData = Base64Url(4_000);
const Transports = Type.Array(Type.String({ pattern: "^[a-z-]{1,20}$" }), {
  maxItems: 8,
});

const PasskeyAssertionSchema = Type.Object(
  {
    credentialId: CredentialId,
    authenticatorData: AuthenticatorData,
    clientData: ClientData,
    signature: Base64Url(1_400),
  },
  { additionalProperties: false },
);

export type PasskeyAssertion = Static<typeof PasskeyAssertionSchema>;

export const PASSKEY_ALGORITHMS = [-7, -257] as const;

export type PasskeyAlgorithm = (typeof PASSKEY_ALGORITHMS)[number];

const NewPasskeySchema = Type.Object(
  {
    credentialId: CredentialId,
    publicKey: Base64Url(2_000),
    algorithm: Type.Union([Type.Literal(-7), Type.Literal(-257)]),
    authenticatorData: AuthenticatorData,
    clientData: ClientData,
    transports: Transports,
    name: textLimit(
      Type.String({ minLength: 1, maxLength: PASSKEY_NAME_MAX_CHARS }),
    ),
  },
  { additionalProperties: false },
);

export type NewPasskey = Static<typeof NewPasskeySchema>;

const PasskeySchema = Type.Object(
  {
    credentialId: CredentialId,
    name: Type.String(),
    transports: Transports,
    createdAt: Type.Integer({ minimum: 0 }),
    lastUsedAt: Type.Union([Type.Integer({ minimum: 0 }), Type.Null()]),
  },
  { additionalProperties: false },
);

export type Passkey = Static<typeof PasskeySchema>;

const PasskeySetUpSchema = Type.Object(
  {
    challenge: Base64Url(100),
    relyingPartyId: Type.String({ minLength: 1 }),
    userHandle: Base64Url(200),
    userName: Type.String(),
  },
  { additionalProperties: false },
);

export type PasskeySetUp = Static<typeof PasskeySetUpSchema>;

const PasskeyListSchema = Type.Object({
  passkeys: Type.Array(PasskeySchema),
  setUp: Type.Union([PasskeySetUpSchema, Type.Null()]),
});

export type PasskeyList = Static<typeof PasskeyListSchema>;

const PasskeyRequestSchema = Type.Object({
  challenge: Base64Url(100),
  relyingPartyId: Type.String({ minLength: 1 }),
  credentials: Type.Array(
    Type.Object({ credentialId: CredentialId, transports: Transports }),
    { minItems: 1 },
  ),
});

export type PasskeyRequest = Static<typeof PasskeyRequestSchema>;

const StrongSignInOfferSchema = Type.Object({
  passkey: Type.Union([PasskeyRequestSchema, Type.Null()]),
});

type StrongSignInOffer = Static<typeof StrongSignInOfferSchema>;

export function parsePasskeyAssertion(raw: unknown): PasskeyAssertion | null {
  return Value.Check(PasskeyAssertionSchema, raw) ? raw : null;
}

export function parseNewPasskey(raw: unknown): NewPasskey | null {
  return Value.Check(NewPasskeySchema, raw) ? raw : null;
}

export function parsePasskeyList(raw: unknown): PasskeyList {
  if (!Value.Check(PasskeyListSchema, raw))
    throw new Error("The server returned an invalid list of passkeys.");
  return raw;
}

export function parseStrongSignInOffer(raw: unknown): StrongSignInOffer {
  if (!Value.Check(StrongSignInOfferSchema, raw))
    throw new Error("The server returned an invalid sign-in request.");
  return raw;
}
