import { defineServerTexts } from "@kiji-kinetics/std/language";

/**
 * The titles that the server gives a Case from its commerce proposal, for
 * the Activity timeline of the Agents page. The server sends the English
 * title, and the timeline shows the title of its person's language
 * (`BRAIN_TEXTS.in`). A proposal without a name is titled by its action
 * kind in words (`refund_order` is "Refund order"); a kind that this list
 * lacks stays English. The name of a record is data and stays as it is.
 */
export const BRAIN_TEXTS = defineServerTexts({
  // A change of one named record.
  "Change {name}": "「{name}」を変更",

  // The action kinds of a commerce proposal.
  "Refund order": "注文を返金",
  "Cancel order": "注文をキャンセル",
  "Resolve unplaced capture": "注文のない決済を解決",
  "Change checkout payment routes": "チェックアウトの決済方法を変更",
  "Change menu price": "メニューの価格を変更",
  "Publish cafe menu": "カフェメニューを公開",
  "Publish catalog listing": "カタログの商品を公開",
  "Update product description": "商品の説明を更新",
  "Adjust offer price": "販売価格を調整",
  "Attach tracking": "追跡番号を追加",
  "Stock operation": "在庫の操作",
  "Submit supplier payout": "仕入れ先への支払いを送信",
  "Resume supplier payout funding": "仕入れ先への支払いの資金準備を再開",

  // The kinds of a change of the commerce records.
  "Patch custom entity": "カスタムの記録を変更",
  "Create custom relationship": "カスタムの関連を作成",
  "Delete custom relationship": "カスタムの関連を削除",
  "Replace custom relationship": "カスタムの関連を置き換え",
  "Add commerce list entry": "一覧に項目を追加",
  "Patch commerce list entry": "一覧の項目を変更",
  "Remove commerce list entry": "一覧から項目を削除",
});
