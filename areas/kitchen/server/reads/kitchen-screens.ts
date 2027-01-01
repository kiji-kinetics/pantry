import type { Env } from "@kiji-kinetics/kernel/env";
import {
  boundedList,
  defineRead,
  ISO_TIME,
  isoTime,
  RECORD_ID,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import {
  listOrganisationMemberProfiles,
  listSharedScreens,
  roleReaches,
} from "@kiji-kinetics/tenancy/data/control-plane";
import { Type } from "typebox";
import {
  KITCHEN_SCREEN_LIMIT,
  KITCHEN_SCREEN_ROLE,
} from "../operations/kitchen-screens";

export const kitchenScreensRead = defineRead({
  id: "kitchen_screens.read",
  title: { en: "Kitchen screens", ja: "キッチンの画面" },
  description:
    "Read the shared kitchen screens of the shop: the tablets on the wall that no person signs in on. Each line has its name, the person who paired it, its first day and the day on which it signs out if nobody uses it. Each person in the kitchen can answer a baking decision there with the permission of the person who paired it. Only a person pairs or removes a screen, on the page Settings.",
  words: {
    en: "kitchen screen, wall tablet, kitchen tablet, who is signed in on the kitchen tablet, shared tablet, pair a tablet, remove the kitchen screen, kitchen mode",
    ja: "キッチンの画面、壁のタブレット、キッチンのタブレット、誰がサインインしていますか、共有タブレット、タブレットをペアリング、キッチンの画面を削除、キッチンモード",
  },
  role: "viewer",
  readers: "page_roles",
  input: Type.Object({}, { additionalProperties: false }),
  subject: () => ({ type: "kitchen_screens", id: null }),
  view: Type.Object({
    mayManage: Type.Boolean(),
    ...boundedList(
      "screens",
      Type.Object({
        screenId: RECORD_ID,
        name: writtenText("member", 80),
        pairedBy: writtenText("member", 200),
        pairedAt: ISO_TIME,
        signedInUntil: ISO_TIME,
      }),
      KITCHEN_SCREEN_LIMIT,
    ),
  }),
  run: async ({ env, scope, member, now }: ReadContext<Env>) => {
    const screens = await listSharedScreens({
      db: env.DB,
      organisationId: scope.organisationId,
      now,
      limit: KITCHEN_SCREEN_LIMIT,
    });
    const people =
      screens.length === 0
        ? []
        : await listOrganisationMemberProfiles({
            db: scope.database,
            identityDatabase: env.DB,
            organisationId: scope.organisationId,
          });
    const names = new Map(
      people.map(({ userId, displayName }) => [String(userId), displayName]),
    );
    return {
      kind: "found",
      view: {
        mayManage: roleReaches(member.role, KITCHEN_SCREEN_ROLE),
        screens: screens.map((screen) => ({
          screenId: screen.screenId,
          name: screen.name,
          pairedBy: names.get(String(screen.userId)) ?? "",
          pairedAt: isoTime(screen.createdAt),
          signedInUntil: isoTime(screen.expiresAt),
        })),
        more: false,
      },
    };
  },
});
