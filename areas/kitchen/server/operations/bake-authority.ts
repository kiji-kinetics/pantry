import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  bakeKitchenSchema,
  type BakeAuthorityMode,
  type BakeKitchen,
} from "@kiji-kinetics/kitchen-control-api";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationRefusal,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { oneOf } from "@kiji-kinetics/operations/read";
import { Type } from "typebox";
import { readKitchenAuthority, setBakeAuthority } from "../bakes/authority";
import { bakeWords as words } from "./texts";

const MODE_WORDS: Readonly<Record<BakeAuthorityMode, Words>> = {
  shadow: {
    en: "Watch only: the devices get no command",
    ja: "監視のみ：デバイスに指示を送りません",
  },
  approval: {
    en: "An approved bake starts the devices",
    ja: "承認した焼成でデバイスが動きます",
  },
};

const REFUSALS = {
  bake_kitchen_unknown: {
    status: 404,
    words: {
      en: "No kitchen has this name. Nothing changed.",
      ja: "この名前のキッチンはありません。変更していません。",
    },
    agent: "Use a kitchenLocation from authority of bake_read.",
  },
  bake_authority_stale: {
    status: 409,
    words: words(
      "Someone changed the authority of this kitchen after you read it. Read it again.",
    ),
    agent: "Call bake_read, and tell the person the mode of the kitchen now.",
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

type Refusal = keyof typeof REFUSALS;

type AuthoritySet = Readonly<{
  mode: BakeAuthorityMode;
  changed: boolean;
}>;

const sameKitchen = ({ kitchenLocation }: BakeKitchen) => ({ kitchenLocation });

function authorityStep<Mode extends BakeAuthorityMode>(mode: Mode) {
  return {
    input: bakeKitchenSchema,
    outcome: Type.Object(
      {
        mode: oneOf(["shadow", "approval"] as const),
        changed: Type.Boolean(),
      },
      { additionalProperties: false },
    ),
    refusals: REFUSALS,
    subject: ({ kitchenLocation }: BakeKitchen) => ({
      type: "bake_authority",
      id: kitchenLocation,
    }),
    authority: {
      capability: CAPABILITY_KEYS.bakeAuthorityChange,
      role: "admin",
      readRole: "viewer",
    },
    content: {
      scope: "kitchen:bakes",
      reaches: "organisation",
      readers: "every_member",
    },
    repeat: "value",
    readBack: "bake_read",
    card: async (
      { scope, now }: OperationCardContext<Env>,
      { kitchenLocation }: BakeKitchen,
    ): Promise<OperationCard<Refusal, AuthoritySet>> => {
      const kitchen = (await readKitchenAuthority(scope, now)).find(
        (each) => each.kitchenLocation === kitchenLocation,
      );
      if (kitchen === undefined) return refused("bake_kitchen_unknown");
      const facts = [
        {
          label: { en: "Kitchen", ja: "キッチン" },
          before: null,
          after: kitchenLocation,
          written: true,
        },
        {
          label: { en: "Bake runs", ja: "焼成の実行" },
          before: MODE_WORDS[kitchen.mode],
          after: MODE_WORDS[mode],
        },
      ] as const;
      return kitchen.mode === mode
        ? {
            kind: "unchanged",
            facts,
            outcome: { mode, changed: false },
          }
        : { kind: "card", facts };
    },
    run: async (
      { scope, actor, now }: OperationContext<Env>,
      { kitchenLocation }: BakeKitchen,
    ): Promise<OperationRun<AuthoritySet, Refusal>> => {
      const kitchens = await readKitchenAuthority(scope, now);
      if (!kitchens.some((each) => each.kitchenLocation === kitchenLocation))
        return refused("bake_kitchen_unknown");
      const set = await setBakeAuthority(
        scope,
        { kitchenLocation, mode },
        actor.member.userId,
        now,
      );
      return set === "stale"
        ? refused("bake_authority_stale")
        : {
            kind: "done",
            outcome: { mode, changed: set === "changed" },
          };
    },
  } as const;
}

export const bakeAuthorityGive = defineOperation({
  id: "bake_authority.give",
  title: {
    en: "Let approved bakes start the devices",
    ja: "承認した焼成でデバイスを動かす",
  },
  description:
    "Let an approved bake start the oven and the cobots of one kitchen, as an admin or the owner does under Authority on the Bakes page. Until then an approved bake only watches the devices. Give kitchenLocation from authority of bake_read. Machines move at the next bake that a person approves and starts, so tell the person that before you ask.",
  words: {
    en: "leave shadow mode, turn on approval mode, let the robots bake, allow the oven to start",
    ja: "シャドーモードをやめる、承認モードにする、ロボットに焼かせる",
  },
  ...authorityStep("approval"),
  level: 4,
  undo: {
    kind: "operation",
    id: "bake_authority.take_back",
    input: sameKitchen,
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "An approved bake starts the devices of this kitchen now."
        : "An approved bake starts the devices of this kitchen already.",
    ja: ({ changed }) =>
      changed
        ? "このキッチンでは、承認した焼成でデバイスが動きます。"
        : "このキッチンでは、すでに承認した焼成でデバイスが動きます。",
  },
});

export const bakeAuthorityTakeBack = defineOperation({
  id: "bake_authority.take_back",
  title: {
    en: "Keep new bakes away from the devices",
    ja: "新しい焼成でデバイスを動かさない",
  },
  description:
    "Put one kitchen back in shadow mode, as an admin or the owner does under Authority on the Bakes page: the next bakes only watch the devices and send them nothing. Give kitchenLocation from authority of bake_read. A bake run that started before goes on: pause or stop it with bake_run_pause or bake_run_stop. This is not an emergency stop.",
  words: {
    en: "turn on shadow mode, watch only, do not let the robots bake",
    ja: "シャドーモードにする、監視だけにする、ロボットを使わない",
  },
  ...authorityStep("shadow"),
  level: 1,
  undo: {
    kind: "operation",
    id: "bake_authority.give",
    input: sameKitchen,
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The next bakes in this kitchen only watch the devices. A run that started before goes on."
        : "Bakes in this kitchen only watch the devices already.",
    ja: ({ changed }) =>
      changed
        ? "このキッチンの次の焼成は監視だけです。すでに始まった実行は続きます。"
        : "このキッチンはすでに監視だけです。",
  },
});
