import { PAGE_READ_TOOL_NAME } from "@kiji-kinetics/agent-tools/reads/page-read";
import { readToolName } from "@kiji-kinetics/agent-tools/reads/reads";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  boundedList,
  defineRead,
  ISO_TIME,
  isoTime,
  isoTimeOrNull,
  orNull,
  RECORD_ID,
  writtenText,
  type Read,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import {
  listOrganisationMemberProfiles,
  roleReaches,
} from "@kiji-kinetics/tenancy/data/control-plane";
import { Type } from "typebox";
import { outsideAppName } from "../apps";
import { PAGE_TOOL_TITLE } from "../mcp/tools";
import { outsideAppsAddress } from "../oauth/shop-server";
import { MANAGER_ROLE } from "../operations/outside-apps";
import {
  IDLE_CONNECTION_DAYS,
  listConnections,
  readShopPermission,
} from "../store";

const CONNECTIONS = 100;

/**
 * What Settings › Connected apps shows. `reads` gives the names of what an app
 * read, so it holds each read that may leave Pantry.
 */
export function defineOutsideAppsRead(
  reads: readonly Pick<Read, "id" | "title" | "mayLeave">[],
) {
  const leaving = reads.filter(({ mayLeave }) => mayLeave);
  const titles = new Map([
    [PAGE_READ_TOOL_NAME, PAGE_TOOL_TITLE],
    ...leaving.map(({ id, title }) => [readToolName(id), title] as const),
  ]);
  return defineRead({
    id: "outside_apps.read",
    title: { en: "Connected apps", ja: "接続済みアプリ" },
    description:
      "Read which AI apps outside Pantry, such as Claude, ChatGPT and Antigravity, are connected to the shop: if the shop allows them, the address that the person adds to an app, and each connection with its app, its person, its first day, its last use and what it read. An admin sees each connection, and another person sees their own. " +
      `A connection ends after ${String(IDLE_CONNECTION_DAYS)} days with no use. Only a person allows outside apps or ends a connection, on the page Settings.`,
    words: {
      en: "connected apps, use Claude Desktop with Pantry, connect ChatGPT, connect Antigravity, MCP address, MCP server, which AI apps can read our data, outside apps, disconnect an app",
      ja: "接続したアプリ、Claude で Pantry を使いたい、ChatGPT を接続、Antigravity を接続、MCP のアドレス、MCP サーバー、どの AI アプリがデータを読めますか、外部アプリ、アプリの接続を解除",
    },
    role: "viewer",
    readers: "asker",
    input: Type.Object({}, { additionalProperties: false }),
    subject: () => ({ type: "outside_apps", id: null }),
    view: Type.Object({
      allowed: Type.Boolean(),
      /** The person may allow outside apps and end each connection. */
      mayManage: Type.Boolean(),
      address: writtenText("pantry", 300),
      ...boundedList(
        "connections",
        Type.Object({
          connectionId: RECORD_ID,
          app: writtenText("pantry", 60),
          person: writtenText("member", 200),
          mine: Type.Boolean(),
          connectedAt: ISO_TIME,
          lastUsedAt: orNull(ISO_TIME),
          ...boundedList(
            "reads",
            Type.Object({
              en: writtenText("pantry", 120),
              ja: writtenText("pantry", 120),
              lastUsedAt: ISO_TIME,
            }),
            titles.size,
          ),
        }),
        CONNECTIONS,
      ),
    }),
    run: async ({ env, scope, member, now }: ReadContext<Env>) => {
      const mayManage = roleReaches(member.role, MANAGER_ROLE);
      const [shop, connections] = await Promise.all([
        readShopPermission(scope.database, scope.organisationId),
        listConnections(
          scope.database,
          scope.organisationId,
          mayManage ? null : member.personId,
          now,
        ),
      ]);
      const people =
        connections.length === 0
          ? []
          : await listOrganisationMemberProfiles({
              db: scope.database,
              identityDatabase: env.DB,
              organisationId: scope.organisationId,
            });
      const names = new Map(
        people.map(({ personId, displayName }) => [
          String(personId),
          displayName,
        ]),
      );
      return {
        kind: "found",
        view: {
          allowed: shop.outsideAppsAllowed,
          mayManage,
          address: outsideAppsAddress(env, scope.organisationId),
          connections: connections.map((connection) => {
            const used = Object.entries(connection.readsUsed).sort(
              ([, one], [, other]) => other - one,
            );
            return {
              connectionId: connection.connectionId,
              app: outsideAppName(connection.app),
              person: names.get(connection.personId) ?? "",
              mine: connection.personId === member.personId,
              connectedAt: isoTime(connection.connectedAt),
              lastUsedAt: isoTimeOrNull(used[0]?.[1]),
              reads: used.flatMap(([tool, at]) => {
                const title = titles.get(tool);
                return title === undefined
                  ? []
                  : [{ ...title, lastUsedAt: isoTime(at) }];
              }),
              // The list has a place for each read that may leave Pantry.
              more: false,
            };
          }),
          more: connections.length > CONNECTIONS,
        },
      };
    },
  });
}
