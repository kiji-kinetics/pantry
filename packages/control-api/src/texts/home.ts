import { defineServerTexts } from "@kiji-kinetics/std/language";

/**
 * The sentences of the Today read that the server words: the rows that need
 * a person, the blockers of a workspace and the names of their actions. The
 * server sends the English sentence (`HOME_TEXTS.text`), and Today shows the
 * sentence of its person's language (`HOME_TEXTS.in`).
 */
export const HOME_TEXTS = defineServerTexts({
  // A change that waits for a person.
  "Cancel customer order": "お客様の注文をキャンセル",
  "Publish catalog listing": "カタログの商品を公開",
  "Publish café menu": "カフェメニューを公開",
  "Change a menu price": "メニューの価格を変更",
  "Refund customer order": "お客様の注文を返金",
  "Resolve a payment with no order": "注文のない決済を解決",
  "Change the checkout's payment methods": "チェックアウトの決済方法を変更",
  "Change the checkout's design": "チェックアウトのデザインを変更",
  "Review stock change": "在庫の変更を確認",
  "Review governed change": "承認が必要な変更を確認",
  "A governed change needs recovery.": "承認が必要な変更に復旧が必要です。",
  "The provider result needs confirmation.":
    "連携先の結果を確認する必要があります。",
  "A governed change is waiting for review.":
    "承認が必要な変更が確認を待っています。",
  "Review recovery": "復旧を確認",
  "Review change": "変更を確認",
  "Customer order": "お客様の注文",
  Inventory: "在庫",
  Payment: "決済",
  Catalog: "カタログ",

  // The state of the workspace.
  "Finish setting up this workspace":
    "このワークスペースの設定を完了してください",
  "Complete setup before using daily operations.":
    "日々の業務を始める前に、設定を完了してください。",
  "Actions that require approval are unavailable.":
    "承認が必要な操作は利用できません。",
  "Workspace activation is in progress": "ワークスペースを有効化しています",
  "Kiji Pantry is still preparing this workspace.":
    "Kiji Pantry がこのワークスペースを準備しています。",
  "Daily operations will be available when activation completes.":
    "有効化が終わると、日々の業務を利用できます。",
  "Workspace is archived": "ワークスペースはアーカイブされています",
  "An owner or admin needs to review this workspace.":
    "オーナーか管理者がこのワークスペースを確認する必要があります。",
  "Daily work is unavailable until the workspace is restored.":
    "ワークスペースを復元するまで、日々の業務は利用できません。",
  "Operations are unavailable": "業務の変更を読み込めません",
  "Kiji Pantry cannot load changes that need approval right now.":
    "現在、Kiji Pantry は承認が必要な変更を読み込めません。",
  "Pending decisions may not be visible.":
    "承認待ちの項目が表示されていない場合があります。",

  // The setup check of the workspace.
  "Kiji Pantry is checking this workspace":
    "Kiji Pantry がこのワークスペースを確認しています",
  "The latest setup check has not finished.":
    "最新の設定チェックがまだ終わっていません。",
  "Workspace owner is missing": "ワークスペースのオーナーがいません",
  "Assign an owner before workspace operations can continue.":
    "ワークスペースの業務を続けるには、オーナーを指定してください。",
  "Administrative decisions cannot be completed.":
    "管理者の判断が必要な操作を完了できません。",
  "Workspace setup needs repair": "ワークスペースの設定に修復が必要です",
  "Kiji Pantry cannot start this workspace right now.":
    "現在、Kiji Pantry はこのワークスペースを開始できません。",
  "Slack is not connected": "Slack が接続されていません",
  "Connect Slack to receive requests and team updates.":
    "依頼やチームへのお知らせを受け取るには、Slack を接続してください。",
  "Kiji Pantry cannot send updates to your team.":
    "Kiji Pantry からチームにお知らせを送れません。",
  "Choose a Slack channel": "Slack チャンネルを選んでください",
  "Choose where Kiji Pantry should send team updates.":
    "Kiji Pantry がチームへのお知らせを送る場所を選んでください。",
  "Commerce system is not connected": "コマースシステムが接続されていません",
  "Choose the system that owns products, inventory, and orders.":
    "商品、在庫、注文を管理するシステムを選んでください。",
  "Products, stock, orders, and actions are unavailable.":
    "商品、在庫、注文、操作は利用できません。",
  "A connected service needs attention": "接続中のサービスに確認が必要です",
  "Reconnect the affected service.": "該当するサービスを接続し直してください。",
  "Connected data and actions may be unavailable.":
    "接続したデータと操作を利用できない場合があります。",
  "Connected service updates are delayed":
    "接続中のサービスからの更新が遅れています",
  "Reconnect the affected service so updates can resume.":
    "更新を再開するには、該当するサービスを接続し直してください。",
  "New commerce changes may take longer to appear.":
    "コマースの新しい変更の表示に時間がかかる場合があります。",
  "Approval settings are not ready": "承認の設定がまだ整っていません",
  "Finish workspace setup before approving actions.":
    "操作を承認する前に、ワークスペースの設定を完了してください。",
  "Commerce actions cannot be approved yet.":
    "コマースの操作はまだ承認できません。",
  "Alert settings are not ready": "通知の設定がまだ整っていません",
  "Finish Slack update setup.": "Slack のお知らせの設定を完了してください。",
  "Time-sensitive updates may not reach your team.":
    "急ぎのお知らせがチームに届かない場合があります。",
  "Workspace environment needs repair": "ワークスペースの環境に修復が必要です",
  "The workspace and provider environment do not match.":
    "ワークスペースと連携先の環境が一致していません。",
  "Provider data cannot be trusted in this workspace.":
    "このワークスペースでは、連携先のデータを信頼できません。",
  "Kiji Pantry is temporarily unavailable":
    "Kiji Pantry は一時的に利用できません",
  "Pantry cannot accept new work right now.":
    "現在、Pantry は新しい作業を受け付けられません。",
  "Pending work will wait until service resumes.":
    "保留中の作業は、サービスが再開するまで待機します。",

  // The actions of a row.
  "Open integrations": "連携を開く",
  "Open workspace settings": "ワークスペース設定を開く",
  "Open operations": "業務の変更を開く",
  "Open commerce": "コマースを開く",
  "Connect Slack": "Slack を接続",
  "Choose a channel": "チャンネルを選ぶ",
  "Choose a commerce system": "コマースシステムを選ぶ",
  "Resolve blocker": "問題を解決",
});
