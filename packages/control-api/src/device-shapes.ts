import { textLimit } from "@kiji-kinetics/contract-schema";
import { Type } from "typebox";

export const strict = { additionalProperties: false } as const;
export const shortText = textLimit(
  Type.String({ minLength: 1, maxLength: 120 }),
);
export const sourceKey = textLimit(
  Type.String({
    minLength: 1,
    maxLength: 120,
    pattern: "^[A-Za-z0-9][A-Za-z0-9._:-]*$",
  }),
);
