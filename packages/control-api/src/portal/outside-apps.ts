import { Type, type Static } from "typebox";
import { Value } from "typebox/value";

const outsideAppsViewSchema = Type.Object({
  allowed: Type.Boolean(),
  mayManage: Type.Boolean(),
  address: Type.String({ minLength: 1 }),
  connections: Type.Array(
    Type.Object({
      connectionId: Type.String({ minLength: 1 }),
      app: Type.String({ minLength: 1 }),
      person: Type.String(),
      mine: Type.Boolean(),
      connectedAt: Type.String(),
      lastUsedAt: Type.Union([Type.String(), Type.Null()]),
      reads: Type.Array(
        Type.Object({
          en: Type.String(),
          ja: Type.String(),
          lastUsedAt: Type.String(),
        }),
      ),
    }),
  ),
  more: Type.Boolean(),
});

export type OutsideAppsView = Static<typeof outsideAppsViewSchema>;

export function parseOutsideAppsView(raw: unknown): OutsideAppsView {
  if (!Value.Check(outsideAppsViewSchema, raw))
    throw new Error("The connected apps are unavailable.");
  return raw;
}
