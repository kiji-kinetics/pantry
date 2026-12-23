import type { Env } from "@kiji-kinetics/kernel/env";
import {
  CODE_WORD,
  defineRead,
  ISO_TIME,
  isoTime,
  oneOf,
  orNull,
  RECORD_ID,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import { Type } from "typebox";
import {
  isSupportReference,
  readMerchantSupportDiagnostics,
} from "../data/onboarding-support";
import { readChosenPreferences } from "../data/user-preferences";

const MODE = oneOf(["system", "light", "dark"]);

/** How Pantry looks and speaks for the person who asks. */
export const preferencesRead = defineRead({
  id: "preferences.read",
  title: { en: "My settings of Pantry", ja: "自分の表示設定" },
  description:
    "Read how Pantry looks and speaks for the person who asks: the language, the light or dark mode, the theme, the labels and the small map of the kitchen scene, and whether each recipe shows its method. kitchen.mode null means that the kitchen scene follows the mode of Pantry. These settings belong to one person and change nothing for others. The person changes them in the Settings of the Portal.",
  words: {
    en: "my settings, my preferences, dark mode, light mode, theme, which language is Pantry in, change the language, colours of the screen, labels in the kitchen scene",
    ja: "自分の設定、ダークモード、ライトモード、テーマ、表示の言語、言語を変える、画面の色、画面が暗い、キッチンのラベル",
  },
  role: "viewer",
  readers: "asker",
  input: Type.Object({}, { additionalProperties: false }),
  subject: () => ({ type: "preferences", id: null }),
  view: Type.Object({
    language: oneOf(["en", "ja"]),
    mode: MODE,
    theme: oneOf(["paper", "slate-coral", "espresso"]),
    kitchen: Type.Object({
      mode: orNull(MODE),
      labels: oneOf(["auto", "all", "off"]),
      smallMap: Type.Boolean(),
    }),
    recipesShowMethod: Type.Boolean(),
  }),
  run: async ({ env, member }: ReadContext<Pick<Env, "DB">>) => {
    const { appearance, kitchen, language, recipes } =
      await readChosenPreferences(env.DB, member.userId);
    return {
      kind: "found",
      view: {
        language: language.language,
        mode: appearance.mode,
        theme: appearance.palette,
        kitchen: {
          mode:
            kitchen.appearance.kind === "custom"
              ? kitchen.appearance.value.mode
              : null,
          labels: kitchen.scene.labels,
          smallMap: kitchen.scene.minimap,
        },
        recipesShowMethod: recipes.methodShown,
      },
    };
  },
});

/** What stands behind the support number of a connection that failed. */
export const supportReferenceRead = defineRead({
  id: "support_reference.read",
  title: { en: "Support reference", ja: "サポート用の参照番号" },
  description:
    "Read what went wrong behind one support reference, the number that starts with PANTRY- and stands on a page when a connection failed: the provider, the reason, when it last happened, the last step that worked, and whether to try again. retry retryable means that the person can try again now; terminal means that a setting must change first or that the support of Pantry must help. webhooks counts the notifications of all providers of the shop by their state.",
  words: {
    en: "support reference, PANTRY- number, error code on the page, the connection failed, what does this number mean, reference for the support",
    ja: "サポート用の参照番号、PANTRY-の番号、エラー番号、接続に失敗しました、この番号は何ですか、サポートへの問い合わせ番号",
  },
  role: "viewer",
  readers: "page_roles",
  input: Type.Object(
    { supportReference: RECORD_ID },
    { additionalProperties: false },
  ),
  subject: ({ supportReference }) => ({
    type: "support_reference",
    id: supportReference,
  }),
  view: Type.Object({
    supportReference: RECORD_ID,
    provider: orNull(CODE_WORD),
    account: orNull(writtenText("member", 200)),
    reason: CODE_WORD,
    lastHappenedAt: ISO_TIME,
    lastStepThatWorked: orNull(CODE_WORD),
    retry: oneOf(["retryable", "terminal"]),
    webhooks: Type.Object({
      live: Type.Integer(),
      degraded: Type.Integer(),
      disabled: Type.Integer(),
      revoked: Type.Integer(),
    }),
  }),
  run: async ({ scope }: ReadContext<unknown>, { supportReference }) => {
    if (!isSupportReference(supportReference)) return { kind: "missing" };
    const read = await readMerchantSupportDiagnostics({
      db: scope.database,
      organisationId: scope.organisationId,
      supportReference,
    });
    if (!read.ok) return { kind: "missing" };
    const { value } = read;
    return {
      kind: "found",
      view: {
        supportReference,
        provider: value.provider,
        account: value.displayAccount,
        reason: value.reasonCode,
        lastHappenedAt: isoTime(value.occurredAt),
        lastStepThatWorked: value.lastSuccessfulPhase,
        retry: value.retryStatus,
        webhooks: value.webhookHealth,
      },
    };
  },
});
