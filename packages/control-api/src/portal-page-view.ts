import { Type, type Static } from "typebox";
import { NonNegativeInteger, textLimit } from "@kiji-kinetics/contract-schema";

const label = textLimit(Type.String({ minLength: 1, maxLength: 120 }));
const cell = textLimit(Type.String({ maxLength: 400 }));

const portalPageViewFactSchema = Type.Object({
  label,
  value: cell,
});

const portalPageViewTableSchema = Type.Object({
  columns: Type.Array(label, { minItems: 1, maxItems: 24 }),
  rows: Type.Array(Type.Array(cell, { maxItems: 24 }), { maxItems: 200 }),
  totalRows: NonNegativeInteger,
});

export const portalPageViewSectionSchema = Type.Object({
  title: label,
  facts: Type.Array(portalPageViewFactSchema, { maxItems: 40 }),
  table: Type.Union([portalPageViewTableSchema, Type.Null()]),
});

const portalPageViewSchema = Type.Object({
  kind: Type.Literal("portal-page-view"),
  schemaVersion: Type.Literal(1),
  page: textLimit(
    Type.String({ minLength: 1, maxLength: 60, pattern: "^[a-z0-9-]+$" }),
  ),
  title: label,
  path: textLimit(Type.String({ minLength: 1, maxLength: 400, pattern: "^/" })),
  capturedAt: NonNegativeInteger,
  sections: Type.Array(portalPageViewSectionSchema, { maxItems: 12 }),
});

export type PortalPageViewFact = Static<typeof portalPageViewFactSchema>;
export type PortalPageViewSection = Static<typeof portalPageViewSectionSchema>;
export type PortalPageViewV1 = Static<typeof portalPageViewSchema>;
