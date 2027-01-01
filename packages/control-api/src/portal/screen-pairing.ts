import { Type, type Static } from "typebox";
import { Value } from "typebox/value";

export const SCREEN_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const SCREEN_CODE = "^[A-HJ-NP-Z2-9]{6}$";
const strict = { additionalProperties: false };

const screenCodeSchema = Type.String({ pattern: SCREEN_CODE });

const screenPairingSchema = Type.Object(
  {
    pairingId: Type.String({ pattern: "^[a-z]{1,16}_[a-f0-9]{24}$" }),
    code: screenCodeSchema,
    secret: Type.String({ pattern: "^[A-Za-z0-9_-]{43}$" }),
    expiresAt: Type.Integer({ minimum: 1 }),
  },
  strict,
);

export type ScreenPairing = Readonly<Static<typeof screenPairingSchema>>;

export function isScreenCode(value: unknown): value is string {
  return Value.Check(screenCodeSchema, value);
}

export function parseScreenPairing(value: unknown): ScreenPairing | null {
  return Value.Check(screenPairingSchema, value) ? value : null;
}
