import type { Env } from "@kiji-kinetics/kernel/env";
import {
  defineOperation,
  type OperationCardContext,
  type OperationContext,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { roleReaches } from "@kiji-kinetics/tenancy/data/control-plane";
import { Type } from "typebox";
import { outsideAppName } from "../apps";
import {
  endConnection,
  isConnectionId,
  listConnections,
  readShopPermission,
  setOutsideAppsAllowed,
  type OutsideAppConnection,
} from "../store";

/**
 * Settings › Connected apps (MCP-01), as operations (FND-12). Both are for
 * people only: an agent that read a text from outside must not open a way out
 * of Pantry, and a connection is the sign-in of a person.
 */

/** Who may allow outside apps, and end the connection of another person. */
export const MANAGER_ROLE = "admin";

const ALLOWED: Words = { en: "allowed", ja: "許可" };
const NOT_ALLOWED: Words = { en: "not allowed", ja: "許可しない" };

export const outsideAppsAllow = defineOperation({
  id: "outside_apps.allow",
  title: { en: "Allow outside apps", ja: "外部アプリを許可" },
  description:
    "Allow or stop the AI apps outside Pantry, such as Claude, ChatGPT and Antigravity. A stop ends each connection.",
  input: Type.Object(
    { allowed: Type.Boolean() },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    { changed: Type.Boolean(), ended: Type.Integer({ minimum: 0 }) },
    { additionalProperties: false },
  ),
  refusals: {},
  subject: () => ({ type: "outside_apps", id: null }),
  authority: { capability: null, role: MANAGER_ROLE, readRole: "viewer" },
  humanOnly: "approval",
  content: {
    scope: "organisation:outside-apps",
    reaches: "organisation",
    readers: "asker",
  },
  level: 3,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "outside_apps_read",
  card: async ({ scope }: OperationCardContext<Env>, { allowed }) => {
    const shop = await readShopPermission(scope.database, scope.organisationId);
    return {
      kind: "card",
      facts: [
        {
          label: { en: "Outside apps", ja: "外部アプリ" },
          before: shop.outsideAppsAllowed ? ALLOWED : NOT_ALLOWED,
          after: allowed ? ALLOWED : NOT_ALLOWED,
        },
      ],
    };
  },
  say: {
    en: (_, { allowed }) =>
      allowed
        ? "Members can now connect outside apps."
        : "Outside apps are off, and each connection has ended.",
    ja: (_, { allowed }) =>
      allowed
        ? "メンバーが外部アプリを接続できるようになりました。"
        : "外部アプリをオフにし、すべての接続を解除しました。",
  },
  run: async ({ scope, actor, now }: OperationContext<Env>, { allowed }) => ({
    kind: "done",
    outcome: await setOutsideAppsAllowed(scope, {
      allowed,
      userId: actor.member.userId,
      now,
    }),
  }),
});

export const outsideAppDisconnect = defineOperation({
  id: "outside_app.disconnect",
  title: { en: "Disconnect an app", ja: "アプリの接続を解除" },
  description:
    "End the connection of one AI app outside Pantry. A person ends their own, and an admin ends each one of the shop.",
  input: Type.Object(
    { connectionId: Type.String({ pattern: "^oac_[0-9a-f]{32}$" }) },
    { additionalProperties: false },
  ),
  outcome: Type.Object({}, { additionalProperties: false }),
  refusals: {
    outside_app_connection_not_found: {
      status: 404,
      words: {
        en: "This connection has ended already.",
        ja: "この接続はすでに解除されています。",
      },
    },
  },
  subject: ({ connectionId }) => ({
    type: "outside_app_connection",
    id: connectionId,
  }),
  authority: { capability: null, role: "viewer", readRole: MANAGER_ROLE },
  humanOnly: "sign_in",
  content: {
    scope: "organisation:outside-apps",
    reaches: "organisation",
    readers: "asker",
  },
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "outside_apps_read",
  card: async (context: OperationCardContext<Env>, { connectionId }) => {
    const connection = await connectionToEnd(context, connectionId);
    return connection === null
      ? { kind: "refused", code: "outside_app_connection_not_found" }
      : {
          kind: "card",
          facts: [
            {
              label: { en: "App", ja: "アプリ" },
              before: outsideAppName(connection.app),
              after: null,
            },
          ],
        };
  },
  say: {
    en: () => "The app is disconnected.",
    ja: () => "アプリの接続を解除しました。",
  },
  run: async (context: OperationContext<Env>, { connectionId }) => {
    const connection = await connectionToEnd(context, connectionId);
    if (connection === null)
      return { kind: "refused", code: "outside_app_connection_not_found" };
    await endConnection(context.scope, connection.connectionId);
    return { kind: "done", outcome: {} };
  },
});

/**
 * The connection that this person may end. Null is also the answer for the
 * connection of another member, so nobody learns that it exists.
 */
async function connectionToEnd(
  { scope, actor, now }: OperationCardContext<Env>,
  connectionId: string,
): Promise<OutsideAppConnection | null> {
  if (!isConnectionId(connectionId) || actor.kind !== "person") return null;
  const connections = await listConnections(
    scope.database,
    scope.organisationId,
    roleReaches(actor.member.role, MANAGER_ROLE) ? null : actor.member.personId,
    now,
  );
  return connections.find((each) => each.connectionId === connectionId) ?? null;
}
