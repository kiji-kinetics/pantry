import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import {
  operationEntityPlane,
  operationMerchant,
} from "@kiji-kinetics/area-commerce-contract/server/operation-merchant";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { DRAFT_EDIT_ID_PATTERN } from "@kiji-kinetics/collaboration";
import { resolveCollaborationAgent } from "@kiji-kinetics/collaboration/worker/collaboration-agent";
import { textLimit } from "@kiji-kinetics/contract-schema";
import type { Env } from "@kiji-kinetics/kernel/env";
import { runtimeFetch } from "@kiji-kinetics/kernel/runtime-fetch";
import type { CostsGoogleSheetLink } from "@kiji-kinetics/kitchen-control-api";
import {
  draftChangeCall,
  draftChangeOutcome,
} from "@kiji-kinetics/operations/draft-change";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRefused,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { orNull } from "@kiji-kinetics/operations/read";
import { Type } from "typebox";
import type { KitchenOrganisationActor } from "../actors/organisation-kitchen-rpc";
import {
  readCostsGoogleSheetLink,
  runCostsGoogleSheetAction,
  type CostsGoogleSheetAction,
  type CostsGoogleSheetActionResult,
  type CostsGoogleSheetContext,
  type CostsGoogleSheetSyncError,
  type CostsSheetPullWrite,
} from "../costs-google-sheets/sync";
import { TIME } from "./stock-parts";

/**
 * The Google Sheet of Costs & margins (KIT-04), as operations (FND-12): the
 * link to a Sheet, its setting, the push of the saved model and the pull of
 * the cells that people changed there. Each one uses the Google Drive
 * connection of the shop. No token, no address of a Sheet and no text of it
 * is in an input that the agent did not get from the person, in an outcome or
 * in an activity line.
 */

/** The id of a Sheet, as Google writes it in the address of the Sheet. */
const SHEET_ID = "^[A-Za-z0-9_-]{10,200}$";

const AUTHORITY = {
  capability: CAPABILITY_KEYS.commerceSupplyCostSave,
  // The page lets an operator link, push and pull.
  role: "operator",
  readRole: "viewer",
} as const;

/** The Sheet is in the Google Drive that the shop connected. */
const CONTENT = {
  scope: "costs-google-sheet:shop",
  reaches: "organisation",
  readers: "asker",
} as const;

const YES: Words = { en: "yes", ja: "はい" };
const NO: Words = { en: "no", ja: "いいえ" };
const NONE: Words = { en: "None", ja: "なし" };

const LABELS = {
  sheet: { en: "Google Sheet", ja: "Googleスプレッドシート" },
  push: { en: "Send the saved model now", ja: "保存済みの内容を今すぐ送信" },
  autoPush: { en: "Send after each save", ja: "保存のたびに送信" },
  lastPushed: { en: "Last sent", ja: "前回の送信" },
  lastPulled: { en: "Last pulled", ja: "前回の取り込み" },
  draft: { en: "Draft of Costs & margins", ja: "コストと利益の下書き" },
} as const satisfies Readonly<Record<string, Words>>;

const NEW_SHEET: Words = { en: "A new Sheet", ja: "新しいシート" };

const SHEET_REFUSALS = {
  google_drive_not_connected: {
    status: 409,
    words: {
      en: "Google Drive is not connected, or its access ended. Connect it in Settings › Integrations. Nothing was sent.",
      ja: "Googleドライブが接続されていないか、アクセスが終了しています。「設定 › 連携」で接続してください。送信していません。",
    },
    agent: "Tell the person. Do not call the tool again in this turn.",
  },
  google_sheet_not_linked: {
    status: 409,
    words: {
      en: "No Google Sheet is linked to Costs & margins.",
      ja: "コストと利益にGoogleスプレッドシートがリンクされていません。",
    },
    agent:
      "costs_google_sheet_link makes a new Sheet or links one that the person names. Ask the person first.",
  },
  google_sheet_no_access: {
    status: 409,
    words: {
      en: "Google Sheets cannot find the Sheet, or Pantry has no access to it.",
      ja: "Googleスプレッドシートでシートが見つからないか、Pantryにアクセス権がありません。",
    },
    agent:
      "Tell the person. Pantry reaches only a Sheet that it made, or one that the person opened for it. Do not call the tool again in this turn.",
  },
  google_sheet_refused: {
    status: 409,
    words: {
      en: "Google Sheets did not take the request. The Sheets button on the Costs & margins page shows the reason.",
      ja: "Googleスプレッドシートがリクエストを受け付けませんでした。「コストと利益」ページのシートボタンに理由が表示されます。",
    },
    agent: "Tell the person. Do not call the tool again in this turn.",
  },
  sheet_access_ended: {
    status: 409,
    words: {
      en: "You can no longer change the draft of Costs & margins.",
      ja: "コストと利益の下書きを変更できなくなりました。",
    },
  },
} as const;

type SheetRefusal = keyof typeof SHEET_REFUSALS;

type Unavailable = Readonly<{ kind: "unavailable" }>;

/** The end of a step that the Sheets module refused. */
function notDone(
  error: CostsGoogleSheetSyncError,
): OperationRefused<SheetRefusal> | Unavailable {
  switch (error.code) {
    case "google_drive_not_connected":
      return refused("google_drive_not_connected");
    case "google_sheets_not_linked":
      return refused("google_sheet_not_linked");
    case "google_sheets_invalid_spreadsheet":
      return refused("google_sheet_no_access");
    case "google_sheets_api_failed":
      return refused(
        error.noAccess === true
          ? "google_sheet_no_access"
          : "google_sheet_refused",
      );
    case "costs_sheet_access_ended":
      return refused("sheet_access_ended");
    case "commerce_unavailable":
    case "commerce_scope_mismatch":
    case "costs_sheet_unavailable":
      return { kind: "unavailable" };
  }
}

/** What the Sheets module needs for one step. Null: Commerce is not reachable. */
async function sheetContext(
  context: OperationCardContext<Env>,
): Promise<CostsGoogleSheetContext | null> {
  if (context.actor.kind !== "person") return null;
  const [merchant, plane] = await Promise.all([
    operationMerchant(context),
    operationEntityPlane(context),
  ]);
  if (merchant === null || plane === null) return null;
  const { role } = context.actor.member;
  return {
    env: context.env,
    scope: context.scope,
    userId: context.actor.member.userId,
    nowMs: context.now,
    fetcher: context.guard(runtimeFetch),
    overview: {
      adminClient: merchant.client,
      entityPlaneClient: plane.client,
      organisationId: String(context.scope.organisationId),
      merchantId: merchant.merchantId,
      nowMs: context.now,
      db: context.scope.database,
      marketIndicatorEnv: context.env,
      canEditPrices: role === "owner" || role === "admin",
      commerceBaseUrl: context.env.COMMERCE_BASE_URL,
    },
  };
}

/** The link of now for a card. An error: a card with no read shows nothing. */
async function linkOfNow(
  context: OperationCardContext<Env>,
): Promise<CostsGoogleSheetLink | null> {
  const link = await readCostsGoogleSheetLink({
    env: context.env,
    scope: context.scope,
    nowMs: context.now,
  });
  if (!link.ok) throw new Error("The costs sheet gave no link");
  return link.value;
}

// The title of a Sheet is text of a person: it is the value of the line.
function sheetFact(link: CostsGoogleSheetLink): OperationFact {
  return {
    label: LABELS.sheet,
    before: null,
    after: link.title,
    written: true,
  };
}

/** The card of a step that needs a linked Sheet. */
async function linkedCard(
  context: OperationCardContext<Env>,
  facts: (link: CostsGoogleSheetLink) => readonly OperationFact[],
): Promise<OperationCard<SheetRefusal>> {
  const link = await linkOfNow(context);
  return link === null
    ? refused("google_sheet_not_linked")
    : { kind: "card", facts: [sheetFact(link), ...facts(link)] };
}

/** Runs one action of the Sheets module for the person of the step. */
async function act(
  context: OperationContext<Env>,
  action: CostsGoogleSheetAction,
): Promise<
  | Readonly<{ kind: "ran"; value: CostsGoogleSheetActionResult }>
  | OperationRefused<SheetRefusal>
  | Unavailable
> {
  const sheets = await sheetContext(context);
  if (sheets === null) return { kind: "unavailable" };
  const ran = await runCostsGoogleSheetAction(sheets, action);
  return ran.ok ? { kind: "ran", value: ran.value } : notDone(ran.error);
}

const LINK_REFUSALS = {
  ...SHEET_REFUSALS,
  google_sheet_linked: {
    status: 409,
    words: {
      en: "Costs & margins has a linked Google Sheet already. Unlink it first.",
      ja: "コストと利益にはすでにGoogleスプレッドシートがリンクされています。先にリンクを解除してください。",
    },
    agent:
      "costs_read shows the linked Sheet. Tell the person. costs_google_sheet_unlink removes the link when the person asks for it.",
  },
} as const;

type LinkRefusal = keyof typeof LINK_REFUSALS;

type Linked = Readonly<{
  spreadsheetId: string;
  /** False: the Sheet was linked already. */
  changed: boolean;
  pushed: boolean;
  autoPushOnSave: boolean;
}>;

export const costsGoogleSheetLink = defineOperation({
  id: "costs_google_sheet.link",
  title: {
    en: "Link a Google Sheet to Costs & margins",
    ja: "コストと利益にGoogleスプレッドシートをリンク",
  },
  description:
    "Give Costs & margins its Google Sheet, as the Sheets button does on the Costs & margins page. Only when the person asks for it. " +
    "spreadsheet null: Pantry makes a new Sheet in the Google Drive that the shop connected, and sends the saved model to it. " +
    "spreadsheet as text: the address or the id of a Sheet that the person gave. Use only an address from the person's own message. pushNow true sends the saved model into that Sheet now and replaces what its tabs hold. " +
    "autoPushOnSave true: each later Save changes sends the saved model. The shop has one linked Sheet: unlink the old one first.",
  input: Type.Object(
    {
      spreadsheet: orNull(
        textLimit(Type.String({ minLength: 1, maxLength: 400 })),
      ),
      pushNow: Type.Boolean(),
      autoPushOnSave: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      spreadsheetId: Type.String({ pattern: SHEET_ID }),
      changed: Type.Boolean(),
      pushed: Type.Boolean(),
      autoPushOnSave: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  refusals: LINK_REFUSALS,
  subject: () => ({ type: "costs_google_sheet", id: null }),
  authority: AUTHORITY,
  // The address of a Sheet is text that the person gave.
  content: { ...CONTENT, readers: "every_member" },
  // The costs of the shop go into a document, and a push replaces its tabs.
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "costs_read",
  card: async (
    context: OperationCardContext<Env>,
    { spreadsheet, pushNow, autoPushOnSave },
  ): Promise<OperationCard<LinkRefusal>> => {
    if ((await linkOfNow(context)) !== null)
      return refused("google_sheet_linked");
    return {
      kind: "card",
      facts: [
        spreadsheet === null
          ? { label: LABELS.sheet, before: null, after: NEW_SHEET }
          : {
              label: LABELS.sheet,
              before: null,
              after: spreadsheet,
              written: true,
            },
        {
          label: LABELS.push,
          before: null,
          after: spreadsheet === null || pushNow ? YES : NO,
        },
        {
          label: LABELS.autoPush,
          before: null,
          after: spreadsheet === null || autoPushOnSave ? YES : NO,
        },
      ],
    };
  },
  say: {
    en: ({ changed, pushed }) =>
      !changed
        ? "That Google Sheet was linked already."
        : pushed
          ? "The Google Sheet is linked, and it has the saved model."
          : "The Google Sheet is linked.",
    ja: ({ changed, pushed }) =>
      !changed
        ? "そのGoogleスプレッドシートはすでにリンクされています。"
        : pushed
          ? "Googleスプレッドシートをリンクし、保存済みの内容を送信しました。"
          : "Googleスプレッドシートをリンクしました。",
  },
  run: async (
    context: OperationContext<Env>,
    { spreadsheet, pushNow, autoPushOnSave },
  ): Promise<OperationRun<Linked, LinkRefusal>> => {
    const existing = await readCostsGoogleSheetLink({
      env: context.env,
      scope: context.scope,
      nowMs: context.now,
    });
    if (!existing.ok) return { kind: "unavailable" };
    if (existing.value !== null) {
      // A second run of the call finds the link of its first run.
      const { spreadsheetId } = existing.value;
      return spreadsheet !== null && spreadsheet.includes(spreadsheetId)
        ? {
            kind: "done",
            outcome: {
              spreadsheetId,
              changed: false,
              pushed: false,
              autoPushOnSave: existing.value.autoPushOnSave,
            },
          }
        : refused("google_sheet_linked");
    }
    const ran = await act(
      context,
      spreadsheet === null
        ? { kind: "google_sheets_create", title: null }
        : {
            kind: "google_sheets_link",
            spreadsheet,
            pushNow,
            autoPushOnSave,
          },
    );
    if (ran.kind !== "ran") return ran;
    const { link } = ran.value;
    if (link === null) throw new Error("The link of the Sheet was not saved");
    return {
      kind: "done",
      outcome: {
        spreadsheetId: link.spreadsheetId,
        changed: true,
        pushed: link.lastPushedAt !== null,
        autoPushOnSave: link.autoPushOnSave,
      },
    };
  },
});

export const costsGoogleSheetUnlink = defineOperation({
  id: "costs_google_sheet.unlink",
  title: {
    en: "Unlink the Google Sheet of Costs & margins",
    ja: "コストと利益のGoogleスプレッドシートのリンクを解除",
  },
  description:
    "Remove the link between Costs & margins and its Google Sheet, as Unlink does behind the Sheets button. It takes no input. Only when the person asks for it. " +
    "The Sheet stays in Google Drive with what it holds. Pantry sends nothing more to it and pulls nothing from it.",
  input: Type.Object({}, { additionalProperties: false }),
  outcome: Type.Object(
    { changed: Type.Boolean() },
    { additionalProperties: false },
  ),
  refusals: SHEET_REFUSALS,
  subject: () => ({ type: "costs_google_sheet", id: null }),
  authority: AUTHORITY,
  content: CONTENT,
  // The link, its setting and its times are gone after it.
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "costs_read",
  card: async (
    context: OperationCardContext<Env>,
  ): Promise<OperationCard<SheetRefusal>> => {
    const link = await linkOfNow(context);
    return link === null
      ? refused("google_sheet_not_linked")
      : {
          kind: "card",
          facts: [
            {
              label: LABELS.sheet,
              before: link.title,
              after: NONE,
              written: true,
            },
          ],
        };
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The Google Sheet is no longer linked."
        : "No Google Sheet was linked.",
    ja: ({ changed }) =>
      changed
        ? "Googleスプレッドシートのリンクを解除しました。"
        : "リンクされているGoogleスプレッドシートはありません。",
  },
  run: async (
    context: OperationContext<Env>,
  ): Promise<OperationRun<Readonly<{ changed: boolean }>, SheetRefusal>> => {
    const existing = await readCostsGoogleSheetLink({
      env: context.env,
      scope: context.scope,
      nowMs: context.now,
    });
    if (!existing.ok) return { kind: "unavailable" };
    if (existing.value === null)
      return { kind: "done", outcome: { changed: false } };
    const ran = await act(context, {
      kind: "google_sheets_settings",
      autoPushOnSave: null,
      unlink: true,
    });
    return ran.kind === "ran"
      ? { kind: "done", outcome: { changed: true } }
      : ran;
  },
});

type AutoPushSet = Readonly<{
  autoPushOnSave: boolean;
  /** The setting before the call: the undo gives it back. */
  before: boolean;
}>;

export const costsGoogleSheetAutoPushSet = defineOperation({
  id: "costs_google_sheet.auto_push_set",
  title: {
    en: "Send to the Google Sheet after each save",
    ja: "保存のたびにGoogleスプレッドシートへ送信",
  },
  description:
    "Turn the automatic push of the linked Google Sheet on or off, as the switch behind the Sheets button does. " +
    "autoPushOnSave true: each Save changes of Costs & margins sends the saved model to the Sheet. false: only a push sends it. It sends nothing now.",
  input: Type.Object(
    { autoPushOnSave: Type.Boolean() },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    { autoPushOnSave: Type.Boolean(), before: Type.Boolean() },
    { additionalProperties: false },
  ),
  refusals: SHEET_REFUSALS,
  subject: () => ({ type: "costs_google_sheet", id: null }),
  authority: AUTHORITY,
  content: CONTENT,
  // A switch: the other state takes it back, and it sends nothing by itself.
  level: 1,
  repeat: "value",
  undo: {
    kind: "operation",
    id: "costs_google_sheet.auto_push_set",
    input: (_, { before }) => ({ autoPushOnSave: before }),
  },
  readBack: "costs_read",
  card: (context: OperationCardContext<Env>, { autoPushOnSave }) =>
    linkedCard(context, (link) => [
      {
        label: LABELS.autoPush,
        before: link.autoPushOnSave ? YES : NO,
        after: autoPushOnSave ? YES : NO,
      },
    ]),
  say: {
    en: ({ autoPushOnSave }) =>
      autoPushOnSave
        ? "Each save now sends the saved model to the Google Sheet."
        : "A save no longer sends to the Google Sheet.",
    ja: ({ autoPushOnSave }) =>
      autoPushOnSave
        ? "保存のたびにGoogleスプレッドシートへ送信します。"
        : "保存時にGoogleスプレッドシートへ送信しなくなりました。",
  },
  run: async (
    context: OperationContext<Env>,
    { autoPushOnSave },
  ): Promise<OperationRun<AutoPushSet, SheetRefusal>> => {
    const existing = await readCostsGoogleSheetLink({
      env: context.env,
      scope: context.scope,
      nowMs: context.now,
    });
    if (!existing.ok) return { kind: "unavailable" };
    if (existing.value === null) return refused("google_sheet_not_linked");
    const before = existing.value.autoPushOnSave;
    const ran = await act(context, {
      kind: "google_sheets_settings",
      autoPushOnSave,
      unlink: false,
    });
    return ran.kind === "ran"
      ? { kind: "done", outcome: { autoPushOnSave, before } }
      : ran;
  },
});

type Pushed = Readonly<{ pushedAt: string }>;

export const costsGoogleSheetPush = defineOperation({
  id: "costs_google_sheet.push",
  title: {
    en: "Send Costs & margins to the Google Sheet",
    ja: "コストと利益をGoogleスプレッドシートへ送信",
  },
  description:
    "Send the saved Costs & margins model (assumptions, menu, weekly units, supplies, the bill of materials and the 12-week forecast, with live formulas) to the linked Google Sheet, as Push to Sheet does. It takes no input. " +
    "It replaces what the tabs of the Sheet hold: a change that a person made in the Sheet and did not pull is gone. It sends saved values only, not the draft. The draft, stock and live menu prices do not change.",
  input: Type.Object({}, { additionalProperties: false }),
  outcome: Type.Object(
    { pushedAt: Type.String({ pattern: TIME }) },
    { additionalProperties: false },
  ),
  refusals: SHEET_REFUSALS,
  subject: () => ({ type: "costs_google_sheet", id: null }),
  authority: AUTHORITY,
  content: CONTENT,
  // What people wrote in the Sheet since the last pull is replaced.
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "costs_read",
  card: (context: OperationCardContext<Env>) =>
    linkedCard(context, (link) => [
      {
        label: LABELS.lastPushed,
        before: null,
        after: link.lastPushedAt ?? NONE,
      },
      {
        label: LABELS.lastPulled,
        before: null,
        after: link.lastPulledAt ?? NONE,
      },
    ]),
  say: {
    en: () => "The Google Sheet has the saved Costs & margins model.",
    ja: () => "保存済みのコストと利益をGoogleスプレッドシートへ送信しました。",
  },
  run: async (
    context: OperationContext<Env>,
  ): Promise<OperationRun<Pushed, SheetRefusal>> => {
    const ran = await act(context, { kind: "google_sheets_push" });
    if (ran.kind !== "ran") return ran;
    return {
      kind: "done",
      outcome: {
        pushedAt:
          ran.value.link?.lastPushedAt ?? new Date(context.now).toISOString(),
      },
    };
  },
});

const pulledSchema = Type.Object(
  {
    ...draftChangeOutcome(DRAFT_EDIT_ID_PATTERN).properties,
    /** The cells that the Sheet changed, and the values that are no draft cell. */
    changedCount: Type.Integer({ minimum: 0 }),
    skippedCount: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);

type Pulled = Readonly<{
  edit: string;
  changed: boolean;
  revision: number;
  changedCount: number;
  skippedCount: number;
}>;

/** Writes the pulled cells as one change of the draft, with a record for its undo. */
function pullWrite(context: OperationContext<Env>): CostsSheetPullWrite {
  return async (changes) => {
    const organisation =
      await requireActiveOrganisationActor<KitchenOrganisationActor>({
        env: context.env,
        organisationId: context.scope.organisationId,
        now: Date.now(),
      });
    const changed = await organisation.changeCostsSheetDraft({
      ...(await draftChangeCall(context, resolveCollaborationAgent)),
      change: { kind: "edit", changes },
    });
    if (changed.ok) return changed;
    switch (changed.error.code) {
      case "access_revoked":
        return { ok: false, error: "ended" };
      // The cells are in the draft, and the room gave no answer for them.
      case "stored_access_ended":
        throw new Error("The costs sheet did not confirm the pulled cells");
      default:
        return { ok: false, error: "unavailable" };
    }
  };
}

export const costsGoogleSheetPull = defineOperation({
  id: "costs_google_sheet.pull",
  title: {
    en: "Pull the Google Sheet into the draft",
    ja: "Googleスプレッドシートを下書きに取り込む",
  },
  description:
    "Pull the cells that people changed in the linked Google Sheet into the shared draft of Costs & margins, as Pull to draft does. It takes no input. " +
    "Only numbers, units, and curve and terms names that are valid draft cells come in; Pantry skips each other value. It changes the draft only: nothing is saved. " +
    "The result has counts and the edit, and no cell. Call costs_read to see draftCells, and tell the person to check them and press Save changes. costs_sheet_edit_undo with the edit takes the pull back.",
  input: Type.Object({}, { additionalProperties: false }),
  outcome: pulledSchema,
  refusals: SHEET_REFUSALS,
  subject: () => ({ type: "costs_google_sheet", id: null }),
  authority: AUTHORITY,
  // The cells of the Sheet go into a draft that each member reads.
  content: { ...CONTENT, scope: "costs-sheet:shop", readers: "every_member" },
  // A draft: a person saves it, and the undo gives each cell back.
  level: 1,
  repeat: "value",
  undo: {
    kind: "operation",
    id: "costs_sheet.edit_undo",
    input: (_, { edit }) => ({ edit }),
  },
  readBack: "costs_read",
  card: (context: OperationCardContext<Env>) =>
    linkedCard(context, (link) => [
      {
        label: LABELS.draft,
        before: null,
        after: {
          en: "Gets the cells that the Sheet changed",
          ja: "シートで変更されたセルを取り込む",
        },
      },
      {
        label: LABELS.lastPulled,
        before: null,
        after: link.lastPulledAt ?? NONE,
      },
    ]),
  say: {
    en: ({ changedCount }) =>
      changedCount > 0
        ? `${String(changedCount)} ${changedCount === 1 ? "cell of the Google Sheet is" : "cells of the Google Sheet are"} in the draft. Check them, then save.`
        : "The Google Sheet matches the saved model. The draft did not change.",
    ja: ({ changedCount }) =>
      changedCount > 0
        ? `Googleスプレッドシートのセル${String(changedCount)}件を下書きに取り込みました。確認してから保存してください。`
        : "Googleスプレッドシートは保存済みの内容と同じです。下書きは変わっていません。",
  },
  run: async (
    context: OperationContext<Env>,
  ): Promise<OperationRun<Pulled, SheetRefusal>> => {
    const ran = await act(context, {
      kind: "google_sheets_pull",
      write: pullWrite(context),
    });
    if (ran.kind !== "ran") return ran;
    const { draft, changedCount, skippedCount } = ran.value;
    if (draft === undefined) throw new Error("The pull gave no draft change");
    return {
      kind: "done",
      outcome: {
        edit: draft.editId,
        changed: draft.changed,
        revision: draft.revision,
        changedCount: changedCount ?? 0,
        skippedCount: skippedCount ?? 0,
      },
    };
  },
});
