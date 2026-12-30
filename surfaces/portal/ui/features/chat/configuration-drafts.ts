import type { ConversationId } from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";
import {
  ControlApiError,
  controlRefusal,
  controlWrite,
  readCookie,
} from "@kiji-kinetics/control/portal/control-client";
import {
  type ConfigurationDraftView,
  parseConfigurationDraft,
} from "@kiji-kinetics/control-api/portal/configuration-drafts";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { chatText } from "./chat-messages";

/** The text of a setup change card and of the answers to its actions. */
export const CONFIGURATION_MESSAGES = defineMessages({
  en: {
    changeToConfirm: "Change to confirm",
    setupChange: "Setup change",
    staffConfirm:
      "The person who asked for this must confirm it, as an operator, an admin or the owner.",
    adminConfirm:
      "The person who asked for this change must confirm it, as an owner or an admin.",
    discard: "Discard",
    waitingForYou: "Waiting for you",
    waitingForRequester: "Waiting for the person who asked",
    saving: "Saving",
    notFinished: "Not finished",
    saved: "Saved",
    notChanged: "Not changed",
    discarded: "Discarded",
    timedOut: "Timed out",
    refusal: {
      expired: "This change timed out. Ask the agent to set it up again.",
      priceMoved:
        "The price changed after this card was written. Ask the agent to set it up again.",
      stale:
        "The setup changed after this card was written. Ask the agent to set it up again.",
      stockUnknown:
        "Pantry does not know yet if the stock changed. Try again: the bake counts one time.",
      booksUnknown:
        "Pantry does not know yet if the books changed. Try again: the change counts one time.",
      shopUnknown:
        "Pantry does not know yet if the shop changed. Try again: the change counts one time.",
      stockRefused:
        "Commerce refused the stock change. Nothing changed. Look at the product on the Bakes page.",
      proposalActive:
        "This product has a bake proposal. Decide it on the Bakes page first. Nothing changed.",
      handUnsettled:
        "Pantry does not know yet if another bake of this product was saved. Finish that one on the Bakes page first.",
      handRecent:
        "A bake of this product was recorded less than a minute ago, so this one was not recorded. If it is another bake, ask the agent again.",
      levelMissing:
        "The stock level of this product changed after this card was written. Ask the agent again.",
      roleInsufficient:
        "Only an operator, an admin or the owner records a bake. Nothing changed.",
      requesterOnly: "Only the person who asked can confirm this change.",
      entryAlreadyReversed:
        "This entry was reversed after this card was written. Nothing changed. See it on the Books page.",
      shopDayChanged:
        "A sale or a refund came in after this card was written. Nothing closed. Ask the agent to read the day again, and count again.",
      shopNotConnected:
        "The shop is not connected to Kiji Checkout, so this change ended. Connect it, and ask the agent again.",
      dayAlreadyClosed: "The shop closed this day already. Nothing changed.",
      failed: "Pantry could not make this change. Nothing changed. Try again.",
    },
  },
  ja: {
    changeToConfirm: "確認が必要な変更",
    setupChange: "設定の変更",
    staffConfirm:
      "依頼した本人が、オペレーター、管理者、またはオーナーとして確認する必要があります。",
    adminConfirm:
      "この変更を依頼した本人が、オーナーまたは管理者として確認する必要があります。",
    discard: "破棄",
    waitingForYou: "あなたの対応待ち",
    waitingForRequester: "依頼した人の対応待ち",
    saving: "保存中",
    notFinished: "未完了",
    saved: "保存済み",
    notChanged: "変更なし",
    discarded: "破棄済み",
    timedOut: "期限切れ",
    refusal: {
      expired:
        "この変更は期限が切れました。エージェントにもう一度設定を頼んでください。",
      priceMoved:
        "このカードを作った後に価格が変わりました。エージェントにもう一度設定を頼んでください。",
      stale:
        "このカードを作った後に設定が変わりました。エージェントにもう一度設定を頼んでください。",
      stockUnknown:
        "在庫が変わったかどうか、Pantry ではまだ分かりません。もう一度お試しください。焼成は1回だけ数えます。",
      booksUnknown:
        "帳簿が変わったかどうか、Pantry ではまだ分かりません。もう一度お試しください。変更は1回だけ反映されます。",
      shopUnknown:
        "お店の設定が変わったかどうか、Pantry ではまだ分かりません。もう一度お試しください。変更は1回だけ反映されます。",
      stockRefused:
        "販売システムが在庫の変更を拒否しました。何も変わっていません。焼成ページで商品を確認してください。",
      proposalActive:
        "この商品には焼成の提案があります。先に焼成ページで判断してください。何も変わっていません。",
      handUnsettled:
        "この商品の別の焼成が保存されたかどうか、Pantry ではまだ分かりません。先に焼成ページでその焼成を完了してください。",
      handRecent:
        "この商品の焼成が1分以内に記録されたため、今回の焼成は記録しませんでした。別の焼成であれば、エージェントにもう一度頼んでください。",
      levelMissing:
        "このカードを作った後に、この商品の在庫数が変わりました。エージェントにもう一度頼んでください。",
      roleInsufficient:
        "焼成を記録できるのは、オペレーター、管理者、オーナーだけです。何も変わっていません。",
      requesterOnly: "この変更を確認できるのは、依頼した本人だけです。",
      entryAlreadyReversed:
        "このカードを作った後に、この仕訳は取り消されました。何も変わっていません。帳簿ページで確認してください。",
      shopDayChanged:
        "このカードを作った後に売上か返金が入りました。閉店処理はしていません。エージェントにもう一度この日を読み込むよう頼み、もう一度数えてください。",
      shopNotConnected:
        "お店が Kiji Checkout につながっていないため、この変更を終了しました。つなぎ直してから、エージェントにもう一度頼んでください。",
      dayAlreadyClosed:
        "この日はすでに閉店処理済みです。何も変わっていません。",
      failed:
        "Pantry はこの変更を行えませんでした。何も変わっていません。もう一度お試しください。",
    },
  },
});

export type ConfigurationDraftActions = Readonly<{
  confirm: (draft: ConfigurationDraftView) => Promise<ConfigurationDraftView>;
  cancel: (draft: ConfigurationDraftView) => Promise<ConfigurationDraftView>;
}>;

export function createConfigurationDraftActions(
  organisationId: string,
  conversationId: ConversationId,
): ConfigurationDraftActions {
  const base = `/v1/control/organisations/${encodeURIComponent(organisationId)}/chat/conversations/${encodeURIComponent(conversationId)}/configuration-drafts`;
  return {
    confirm: (draft) =>
      configurationDraftMutation(
        `${base}/${encodeURIComponent(draft.draftId)}/confirm`,
      ),
    cancel: (draft) =>
      configurationDraftMutation(
        `${base}/${encodeURIComponent(draft.draftId)}/cancel`,
      ),
  };
}

async function configurationDraftMutation(
  path: string,
): Promise<ConfigurationDraftView> {
  const csrf = readCookie("pantry_csrf");
  if (csrf === null) throw new Error(chatText().signInAgain.actOnChange);
  let raw: unknown;
  try {
    raw = await controlWrite(path, "POST", {});
  } catch (error) {
    if (!(error instanceof ControlApiError)) throw error;
    const refused = controlRefusal(error);
    throw new Error(
      configurationRefusalText(
        isRecord(refused?.body) ? refused.body.error : undefined,
      ),
    );
  }
  if (!isRecord(raw)) throw new Error(configurationRefusalText(undefined));
  return parseConfigurationDraft(raw.draft);
}

function configurationRefusalText(code: unknown): string {
  return (
    knownRefusalText(code) ??
    CONFIGURATION_MESSAGES[portalLanguage()].refusal.failed
  );
}

/**
 * The reason of a card that settled with a refusal, or null for a code with
 * no sentence of its own: the card then shows only "Not changed".
 */
export function settledRefusalText(code: string | null): string | null {
  return knownRefusalText(code);
}

function knownRefusalText(code: unknown): string | null {
  const text = CONFIGURATION_MESSAGES[portalLanguage()].refusal;
  switch (code) {
    case "operator_draft_expired":
      return text.expired;
    case "offer_price_allowance_price_moved":
      return text.priceMoved;
    case "offer_price_allowance_stale":
    case "agent_operation_conflict":
      return text.stale;
    case "bake_stock_unavailable":
      return text.stockUnknown;
    case "books_unavailable":
      return text.booksUnknown;
    case "commerce_unavailable":
      return text.shopUnknown;
    case "bake_stock_refused":
      return text.stockRefused;
    case "bake_proposal_active":
      return text.proposalActive;
    case "bake_hand_record_unsettled":
      return text.handUnsettled;
    case "bake_hand_record_recent":
      return text.handRecent;
    case "bake_level_missing":
      return text.levelMissing;
    case "bake_role_insufficient":
      return text.roleInsufficient;
    case "configuration_draft_waits_on_requester":
      return text.requesterOnly;
    case "ledger_entry_already_reversed":
      return text.entryAlreadyReversed;
    case "shop_day_changed":
      return text.shopDayChanged;
    case "commerce_not_connected":
      return text.shopNotConnected;
    case "day_already_closed":
      return text.dayAlreadyClosed;
    default:
      return null;
  }
}
