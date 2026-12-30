import { Type, type Static } from "typebox";
import {
  recordParser,
  NonNegativeInteger,
  textLimit,
} from "@kiji-kinetics/contract-schema";
import {
  surfaceAreaSchema,
  surfaceSourceSchema,
} from "./surface-observation.ts";

const caseScreenObservationSchema = Type.Object({
  page: textLimit(Type.String({ minLength: 1, maxLength: 120 })),
  area: surfaceAreaSchema,
  record: Type.Union([
    textLimit(Type.String({ minLength: 1, maxLength: 120 })),
    Type.Null(),
  ]),
  capturedAt: NonNegativeInteger,
  sentAt: NonNegativeInteger,
  sources: Type.Array(surfaceSourceSchema, { maxItems: 200 }),
});

const caseScreenObservationsResponseSchema = Type.Object({
  ok: Type.Literal(true),
  observations: Type.Array(caseScreenObservationSchema, { maxItems: 200 }),
});

export type CaseScreenObservationView = Static<
  typeof caseScreenObservationSchema
>;

const decodeResponse = recordParser(caseScreenObservationsResponseSchema);

export function parseCaseScreenObservationsResponse(
  raw: unknown,
): readonly CaseScreenObservationView[] {
  const decoded = decodeResponse(raw);
  if (!decoded.ok) throw new Error("The On screen list is invalid.");
  return decoded.value.observations;
}
