import type { Variant } from "@kiji-kinetics/type-utils";
import {
  defineOperation,
  type OperationCardContext,
  type OperationContext,
  type OperationRun,
} from "@kiji-kinetics/operations/operation";
import type { Env } from "@kiji-kinetics/kernel/env";
import { encodeBase64Url, sha256Hex } from "@kiji-kinetics/std";
import {
  claimScreenPairing,
  readOpenScreenPairing,
} from "@kiji-kinetics/control/worker/screen-pairing";
import {
  layoutSchema,
  layoutIdSchema,
  layoutNameSchema,
  panelIdSchema,
  revisionSchema,
  validLayout,
} from "@kiji-kinetics/control-api/portal/touchscreen";
import { Type } from "typebox";
import { panelCommand, type PanelCommand } from "../actors/touchscreens";

const strict = { additionalProperties: false };
const refusals = {
  layout_name_taken: {
    status: 409,
    words: {
      en: "A layout already has this name.",
      ja: "このレイアウト名は使用済みです。",
    },
  },
  layout_limit: {
    status: 409,
    words: {
      en: "The shop already has 40 layouts.",
      ja: "レイアウトが40件に達しました。",
    },
  },
  panel_changed: {
    status: 409,
    words: {
      en: "The draft or release changed. Reopen the designer before trying again.",
      ja: "下書きまたは公開版が変更されました。デザイナーを開き直してください。",
    },
  },
  panel_invalid: {
    status: 422,
    words: {
      en: "Check the device bindings and open Preview to verify that the layout fits the screen.",
      ja: "デバイスの設定を確認し、プレビューで画面に収まるか確認してください。",
    },
  },
  panel_missing: {
    status: 404,
    words: {
      en: "This panel or pairing code is no longer available.",
      ja: "このパネルまたはペアリングコードは無効です。",
    },
  },
  panel_limit: {
    status: 409,
    words: {
      en: "The shop already has 40 panels.",
      ja: "登録済みのパネルが40台に達しました。",
    },
  },
} as const;
type Result = OperationRun<{ revision: number }, keyof typeof refusals>;
const common = {
  refusals,
  content: {
    scope: "devices:touchscreens",
    reaches: "organisation",
    readers: "asker",
  },
  humanOnly: "approval",
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "device_read",
  authority: { capability: null, role: "admin", readRole: "operator" },
  outcome: Type.Object({ revision: revisionSchema }, strict),
} as const;

async function change(
  { env, scope }: OperationContext<Env>,
  command: Variant<
    PanelCommand,
    "save" | "remove" | "publish" | "rename" | "identify"
  >,
): Promise<Result> {
  const reply = await panelCommand(env, scope.organisationId, command);
  if (reply.kind === "refused") return reply;
  if (reply.kind !== "saved") return { kind: "unavailable" };
  return { kind: "done", outcome: { revision: reply.revision } };
}

export const savePanel = defineOperation({
  ...common,
  id: "touchscreen.save",
  authority: { capability: null, role: "operator", readRole: "operator" },
  title: { en: "Save touchscreen draft", ja: "タッチパネルの下書きを保存" },
  description:
    "Save the organisation’s touchscreen draft at the revision that the editor read.",
  input: Type.Object(
    {
      layoutId: layoutIdSchema,
      name: layoutNameSchema,
      expected: revisionSchema,
      widgets: layoutSchema,
    },
    strict,
  ),
  check: (input) => (validLayout(input.widgets) ? null : "panel_invalid"),
  subject: ({ layoutId }) => ({ type: "touchscreen_draft", id: layoutId }),
  card: async (_context: OperationCardContext<Env>, { widgets }) => ({
    kind: "card",
    facts: [
      {
        label: { en: "Widgets", ja: "ウィジェット" },
        before: null,
        after: String(widgets.length),
      },
    ],
  }),
  say: {
    en: () => "Draft saved in Pantry.",
    ja: () => "下書きを保存しました。",
  },
  run: (context: OperationContext<Env>, input) =>
    change(context, {
      kind: "save",
      layoutId: input.layoutId,
      name: input.name.trim(),
      expected: input.expected,
      widgets: input.widgets,
    }),
});

export const publishPanel = defineOperation({
  ...common,
  id: "touchscreen.publish",
  title: {
    en: "Publish a touchscreen layout",
    ja: "タッチパネルのレイアウトを公開",
  },
  description: "Send the reviewed draft revision to one paired touchscreen.",
  input: Type.Object(
    {
      id: panelIdSchema,
      layoutId: layoutIdSchema,
      draft: Type.Integer({ minimum: 1 }),
      expected: revisionSchema,
    },
    strict,
  ),
  subject: ({ id }) => ({ type: "touchscreen", id }),
  card: async (_context: OperationCardContext<Env>, input) => ({
    kind: "card",
    facts: [
      {
        label: { en: "Revision", ja: "バージョン" },
        before: String(input.expected),
        after: String(input.expected + 1),
      },
    ],
  }),
  say: {
    en: () => "Layout published. Check the panel for confirmation.",
    ja: () => "公開しました。パネルの反映状況を確認してください。",
  },
  run: (context: OperationContext<Env>, input) =>
    change(context, {
      kind: "publish",
      layoutId: input.layoutId,
      id: input.id,
      expected: input.expected,
      draft: input.draft,
    }),
});

export const removePanel = defineOperation({
  ...common,
  id: "touchscreen.remove",
  title: { en: "Unpair a touchscreen", ja: "タッチパネルの登録解除" },
  description:
    "Revoke the selected touchscreen’s access to releases and readings.",
  input: Type.Object({ id: panelIdSchema }, strict),
  subject: ({ id }) => ({ type: "touchscreen", id }),
  card: async (_context: OperationCardContext<Env>, { id }) => ({
    kind: "card",
    facts: [{ label: { en: "Panel", ja: "パネル" }, before: id, after: null }],
  }),
  say: {
    en: () => "Touchscreen unpaired.",
    ja: () => "パネルの登録を解除しました。",
  },
  run: (context: OperationContext<Env>, { id }) =>
    change(context, { kind: "remove", id }),
});

export const renamePanel = defineOperation({
  ...common,
  id: "touchscreen.rename",
  title: { en: "Rename a touchscreen", ja: "タッチパネル名を変更" },
  description:
    "Change the name of a paired touchscreen without changing its published layout.",
  input: Type.Object(
    {
      id: panelIdSchema,
      expectedName: layoutNameSchema,
      name: layoutNameSchema,
    },
    strict,
  ),
  subject: ({ id }) => ({ type: "touchscreen", id }),
  card: async (
    _context: OperationCardContext<Env>,
    { name, expectedName },
  ) => ({
    kind: "card",
    facts: [
      {
        label: { en: "Panel name", ja: "パネル名" },
        before: expectedName,
        after: name,
        written: true,
      },
    ],
  }),
  say: {
    en: () => "Touchscreen renamed.",
    ja: () => "パネル名を変更しました。",
  },
  run: (context: OperationContext<Env>, { id, name, expectedName }) =>
    change(context, { kind: "rename", id, name: name.trim(), expectedName }),
});

export const identifyPanel = defineOperation({
  ...common,
  id: "touchscreen.identify",
  title: { en: "Identify a touchscreen", ja: "タッチパネルを識別" },
  description:
    "Show the name and short identifier on the chosen panel for up to 45 seconds.",
  input: Type.Object({ id: panelIdSchema }, strict),
  subject: ({ id }) => ({ type: "touchscreen", id }),
  repeat: "key",
  card: async (_context: OperationCardContext<Env>, { id }) => ({
    kind: "card",
    facts: [{ label: { en: "Panel", ja: "パネル" }, before: null, after: id }],
  }),
  say: {
    en: () => "Identification requested.",
    ja: () => "パネルに識別表示を要求しました。",
  },
  run: (context: OperationContext<Env>, { id }) =>
    change(context, { kind: "identify", id, key: context.key }),
});

export const pairPanel = defineOperation({
  ...common,
  id: "touchscreen.pair",
  humanOnly: "secret",
  title: { en: "Pair a touchscreen", ja: "タッチパネルを登録" },
  description:
    "Claim a one-time code shown by a bakery panel. Pairing does not publish a layout.",
  input: Type.Object(
    {
      name: layoutNameSchema,
      code: Type.String({ pattern: "^[A-HJ-NP-Z2-9]{6}$" }),
    },
    strict,
  ),
  subject: () => ({ type: "touchscreen", id: null }),
  card: async (_context: OperationCardContext<Env>, { name }) => ({
    kind: "card",
    facts: [
      {
        label: { en: "Panel", ja: "パネル" },
        before: null,
        after: name,
        written: true,
      },
    ],
  }),
  say: { en: () => "Touchscreen paired.", ja: () => "パネルを登録しました。" },
  run: async (
    { env, scope }: OperationContext<Env>,
    { name, code },
  ): Promise<Result> => {
    const pairing = await readOpenScreenPairing(
      env.DB,
      code,
      "panel",
      Date.now(),
    );
    if (!pairing || pairing.claimed_at !== null)
      return { kind: "refused", code: "panel_missing" };
    const id = `panel_${crypto.randomUUID().replaceAll("-", "").slice(0, 24)}`;
    const secret = encodeBase64Url(crypto.getRandomValues(new Uint8Array(32)));
    const { organisationId } = scope;
    const reply = await panelCommand(env, organisationId, {
      kind: "pair",
      name: name.trim(),
      id,
      hash: await sha256Hex(secret),
    });
    if (reply.kind === "refused") return reply;
    const claimed = await claimScreenPairing(env.DB, {
      pairingId: pairing.pairing_id,
      organisationId,
      screenToken: `pnl1.${organisationId}.${id}.${secret}`,
      now: Date.now(),
    });
    if (!claimed) {
      await panelCommand(env, organisationId, { kind: "remove", id });
      return { kind: "refused", code: "panel_missing" };
    }
    return { kind: "done", outcome: { revision: 0 } };
  },
});
