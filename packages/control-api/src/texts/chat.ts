import { defineServerTexts } from "@kiji-kinetics/std/language";

/**
 * The fixed sentences that the server writes into a Portal chat: the notes of
 * a stop or a permission, and the failures of a turn. The chat keeps the
 * English sentence (`CHAT_TEXTS.text`), and each reader sees the sentence of
 * their own language (`CHAT_TEXTS.in`). A failure with numbers in it (an AI
 * budget limit) stays English.
 */
export const CHAT_TEXTS = defineServerTexts({
  // Notes.
  "Response stopped.": "応答を停止しました。",
  "Permission allowed. Continuing.": "権限を許可しました。続行します。",
  "Permission denied. The response stopped.":
    "権限を拒否しました。応答を停止しました。",
  "Kitchen browser context confirmed by command receipt.":
    "キッチンのブラウザーの状態を、コマンドの受領で確認しました。",
  "I’ve saved the documentation and checks so far. Send a more specific API reference or ask me to continue researching.":
    "ここまでのドキュメントと確認結果を保存しました。より具体的な API リファレンスを送るか、調査の続きを依頼してください。",

  // Failures of a turn.
  "The workspace must be active before its AI can run.":
    "AI を実行するには、ワークスペースを有効にする必要があります。",
  "The selected AI could not finish this response. Check its connection and budget, then retry.":
    "選択した AI はこの応答を完了できませんでした。接続と予算を確認してから、もう一度お試しください。",
  "The AI response is missing its data-flow receipt. Retry the response.":
    "AI の応答にデータの流れの記録がありません。応答をやり直してください。",
  "The response’s source access could not be verified. Keep this chat private.":
    "応答の情報源へのアクセスを確認できませんでした。このチャットは非公開のままにしてください。",
  "Project access changed before the response could be delivered.":
    "応答を届ける前に、プロジェクトのアクセスが変更されました。",
  "This response includes context that cannot be shared with every project member. Continue in a private chat.":
    "この応答には、プロジェクトの全メンバーとは共有できない内容が含まれています。非公開のチャットで続けてください。",
  "This session reached an AI budget limit. The older result does not identify which limit. An owner or admin can review AI budgets in Access before retrying.":
    "このセッションは AI 予算の上限に達しました。以前の結果からは、どの上限かを特定できません。オーナーか管理者が「アクセス」で AI 予算を確認してから、もう一度お試しください。",
  "This chat waits for a decision on its approval card. Approve or reject the card, then send your message again.":
    "このチャットは承認カードの判断を待っています。カードを承認または却下してから、メッセージをもう一度送ってください。",
  "This chat has reached its storage limit. Start a new chat to continue. Your queued message is preserved.":
    "このチャットは保存容量の上限に達しました。続けるには新しいチャットを始めてください。待機中のメッセージは保持されます。",
});
