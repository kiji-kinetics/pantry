import { textLimit } from "@kiji-kinetics/contract-schema";
import { parseUserId } from "@kiji-kinetics/control-api/ids";
import { isScreenCode } from "@kiji-kinetics/control-api/portal/screen-pairing";
import {
  claimScreenPairing,
  readOpenScreenPairing,
} from "@kiji-kinetics/control/worker/screen-pairing";
import { pairedScreenToken } from "@kiji-kinetics/control/worker/shared-screen";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRun,
} from "@kiji-kinetics/operations/operation";
import { sha256Hex } from "@kiji-kinetics/std";
import {
  listSharedScreens,
  revokeSharedScreen,
  type SharedScreenSession,
} from "@kiji-kinetics/tenancy/data/control-plane";
import { Type } from "typebox";

export const KITCHEN_SCREEN_ROLE = "admin";
export const KITCHEN_SCREEN_LIMIT = 20;

const SCREEN_NAME_LIMIT = 80;
const SCREEN_NAME = /^[^\p{Cc}\p{Cs}]+$/u;

const screenId = Type.String({ pattern: "^kscreen_[0-9a-f]{24}$" });
const AUTHORITY = {
  capability: null,
  role: KITCHEN_SCREEN_ROLE,
  readRole: "viewer",
} as const;
const CONTENT = {
  scope: "kitchen:screens",
  reaches: "organisation",
  readers: "asker",
} as const;
const SCREEN_LABEL = { en: "Kitchen screen", ja: "キッチンの画面" };
const DECIDES: OperationFact = {
  label: { en: "Who answers on it", ja: "この画面で答える人" },
  before: null,
  after: {
    en: "Each person in the kitchen, for the baking decisions, with your permission",
    ja: "キッチンにいる全員。製造の判断に、あなたの権限で答えます",
  },
};

type PairRefusal =
  | "kitchen_screen_invalid"
  | "kitchen_screen_code_unknown"
  | "kitchen_screen_code_used"
  | "kitchen_screen_limit";

export const kitchenScreenPair = defineOperation({
  id: "kitchen_screen.pair",
  title: { en: "Pair a kitchen screen", ja: "キッチンの画面をペアリング" },
  description:
    "Pair the tablet or the shop Mac that shows a code as a shared kitchen device. No person signs in on it. A person types its code on the page Settings.",
  input: Type.Object(
    {
      code: Type.String(textLimit({ minLength: 1, maxLength: 16 })),
      name: Type.String(
        textLimit({ minLength: 1, maxLength: SCREEN_NAME_LIMIT }),
      ),
    },
    { additionalProperties: false },
  ),
  outcome: Type.Object({ screenId }, { additionalProperties: false }),
  check: ({ code, name }) =>
    isScreenCode(code.trim().toUpperCase()) && SCREEN_NAME.test(name.trim())
      ? null
      : "kitchen_screen_invalid",
  refusals: {
    kitchen_screen_invalid: {
      status: 422,
      words: {
        en: "Give the six characters of the code and a name for the screen.",
        ja: "コードの6文字と画面の名前を入力してください。",
      },
    },
    kitchen_screen_code_unknown: {
      status: 404,
      words: {
        en: "No device shows that code now. A code is good for 10 minutes: read it from the tablet or the Mac again.",
        ja: "そのコードを表示している端末がありません。コードの有効時間は10分です。タブレットかMacでもう一度確認してください。",
      },
    },
    kitchen_screen_code_used: {
      status: 409,
      words: {
        en: "That code is used already.",
        ja: "そのコードはすでに使用されています。",
      },
    },
    kitchen_screen_limit: {
      status: 409,
      words: {
        en: "The shop has the highest number of kitchen screens. Remove one first.",
        ja: "キッチンの画面の数が上限に達しています。先に1台削除してください。",
      },
    },
  },
  subject: () => ({ type: "kitchen_screen", id: null }),
  authority: AUTHORITY,
  humanOnly: "secret",
  content: CONTENT,
  level: 2,
  repeat: "key",
  undo: {
    kind: "operation",
    id: "kitchen_screen.remove",
    input: (_input, outcome) => ({ screenId: outcome.screenId }),
  },
  readBack: "kitchen_screens_read",
  card: (
    _context: OperationCardContext<Env>,
    { name },
  ): Promise<OperationCard<PairRefusal>> =>
    Promise.resolve({
      kind: "card",
      facts: [
        {
          label: SCREEN_LABEL,
          before: null,
          after: name.trim(),
          written: true,
        },
        DECIDES,
      ],
    }),
  say: {
    en: () => "The kitchen screen is paired.",
    ja: () => "キッチンの画面をペアリングしました。",
  },
  run: async (
    { env, scope, actor, key, now }: OperationContext<Env>,
    input,
  ): Promise<OperationRun<Readonly<{ screenId: string }>, PairRefusal>> => {
    const userId =
      actor.kind === "person" ? parseUserId(actor.member.userId) : null;
    if (userId === null || !userId.ok) return { kind: "unavailable" };
    const screens = await listSharedScreens({
      db: env.DB,
      organisationId: scope.organisationId,
      now,
      limit: KITCHEN_SCREEN_LIMIT,
    });
    if (screens.length >= KITCHEN_SCREEN_LIMIT)
      return refused("kitchen_screen_limit");
    const pairing = await readOpenScreenPairing(
      env.DB,
      input.code.trim().toUpperCase(),
      "kitchen",
      now,
    );
    if (pairing === null) return refused("kitchen_screen_code_unknown");
    const id = `kscreen_${(await sha256Hex(`${scope.organisationId}:${key}`)).slice(0, 24)}`;
    const claimed = await claimScreenPairing(env.DB, {
      pairingId: pairing.pairing_id,
      organisationId: scope.organisationId,
      screenToken: pairedScreenToken({
        screenId: id,
        userId: userId.value,
        name: input.name.trim(),
      }),
      now,
    });
    return claimed
      ? { kind: "done", outcome: { screenId: id } }
      : refused("kitchen_screen_code_used");
  },
});

type RemoveRefusal = "kitchen_screen_missing";

export const kitchenScreenRemove = defineOperation({
  id: "kitchen_screen.remove",
  title: { en: "Remove a kitchen screen", ja: "キッチンの画面を削除" },
  description:
    "End the session of a shared kitchen screen. The tablet or the Mac knows nothing of the shop from that moment.",
  input: Type.Object({ screenId }, { additionalProperties: false }),
  outcome: Type.Object({ screenId }, { additionalProperties: false }),
  refusals: {
    kitchen_screen_missing: {
      status: 404,
      words: {
        en: "This kitchen screen is not signed in.",
        ja: "このキッチンの画面はサインインしていません。",
      },
    },
  },
  subject: (input) => ({ type: "kitchen_screen", id: input.screenId }),
  authority: AUTHORITY,
  humanOnly: "approval",
  content: CONTENT,
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "kitchen_screens_read",
  card: async (
    context: OperationCardContext<Env>,
    input,
  ): Promise<OperationCard<RemoveRefusal>> => {
    const screen = await findScreen(context, input.screenId);
    return screen === null
      ? refused("kitchen_screen_missing")
      : {
          kind: "card",
          facts: [
            {
              label: SCREEN_LABEL,
              before: screen.name,
              after: null,
              written: true,
            },
          ],
        };
  },
  say: {
    en: () => "The kitchen screen is removed.",
    ja: () => "キッチンの画面を削除しました。",
  },
  run: async (
    { env, scope, now }: OperationContext<Env>,
    input,
  ): Promise<OperationRun<Readonly<{ screenId: string }>, RemoveRefusal>> =>
    (await revokeSharedScreen({
      db: env.DB,
      organisationId: scope.organisationId,
      screenId: input.screenId,
      now,
    }))
      ? { kind: "done", outcome: { screenId: input.screenId } }
      : refused("kitchen_screen_missing"),
});

async function findScreen(
  { env, scope, now }: OperationCardContext<Env>,
  id: string,
): Promise<SharedScreenSession | null> {
  const screens = await listSharedScreens({
    db: env.DB,
    organisationId: scope.organisationId,
    now,
    limit: KITCHEN_SCREEN_LIMIT,
  });
  return screens.find((screen) => screen.screenId === id) ?? null;
}
