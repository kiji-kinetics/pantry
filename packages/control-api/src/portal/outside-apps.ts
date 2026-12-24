import { Type, type Static } from "typebox";
import { Value } from "typebox/value";

/**
 * The outside AI apps of a shop (MCP-01): the read `outside_apps.read`, as the
 * page Settings and the agent get it.
 */
const outsideAppsViewSchema = Type.Object({
  /** The shop allows outside apps. */
  allowed: Type.Boolean(),
  /** The person may allow them, and end the connection of each member. */
  mayManage: Type.Boolean(),
  /** The address that a person adds to an app. */
  address: Type.String({ minLength: 1 }),
  connections: Type.Array(
    Type.Object({
      connectionId: Type.String({ minLength: 1 }),
      app: Type.String({ minLength: 1 }),
      person: Type.String(),
      mine: Type.Boolean(),
      connectedAt: Type.String(),
      lastUsedAt: Type.Union([Type.String(), Type.Null()]),
      /** The names of what the app read, the newest first. */
      reads: Type.Array(
        Type.Object({
          en: Type.String(),
          ja: Type.String(),
          lastUsedAt: Type.String(),
        }),
      ),
    }),
  ),
  /** The shop has more connections than the list. */
  more: Type.Boolean(),
});

export type OutsideAppsView = Static<typeof outsideAppsViewSchema>;

export function parseOutsideAppsView(raw: unknown): OutsideAppsView {
  if (!Value.Check(outsideAppsViewSchema, raw))
    throw new Error("The connected apps are unavailable.");
  return raw;
}
