import { defineServerTexts } from "@kiji-kinetics/std/language";
import { AI_BALANCE_USED_UP } from "../portal/ai-balance.ts";

/**
 * The fixed sentences that the server writes into a Portal chat: the notes of
 * a turn, the progress of a response, the failures of a turn and of its
 * stream. The chat keeps the English sentence (`CHAT_TEXTS.text`), and each
 * reader sees the sentence of their own language (`CHAT_TEXTS.in`).
 *
 * The refusal of a chat request is in `CHAT_REQUEST_TEXTS`: a value of its
 * templates is a capability label, which a note template here such as
 * "Read {url}" would take for a note.
 */
export const CHAT_TEXTS = defineServerTexts({
  // Notes.
  "Response stopped.": "回答を停止しました。",
  "Permission allowed. Continuing.": "権限を許可しました。続行します。",
  "The settings of this workspace changed while the AI was working. The response started again with the current settings.":
    "AI の作業中に、ワークスペースの設定が変わりました。現在の設定で、回答を最初からやり直しました。",
  "The approval card was approved, and the change is applied.":
    "承認カードが承認され、変更を適用しました。",
  "The approval card was approved, but the change failed.":
    "承認カードは承認されましたが、変更に失敗しました。",
  "The approval card was approved, but Kiji Pantry does not know if the change happened.":
    "承認カードは承認されましたが、変更が行われたかどうかを確認できません。",
  "The approval card was rejected. Nothing changed.":
    "承認カードは却下されました。変更はありません。",
  "The approval card expired with no decision. Nothing changed.":
    "承認カードは決定のないまま期限が切れました。変更はありません。",
  "An alarm of a device opened. This chat watches for it.":
    "機器のアラームが発生しました。このチャットで知らせる設定です。",
  "An alarm of a device ended. This chat watches for it.":
    "機器のアラームが解除されました。このチャットで知らせる設定です。",
  "A payment was declined. This chat watches for it.":
    "支払いが拒否されました。このチャットで知らせる設定です。",
  "A robot check ended. This chat watches for it.":
    "ロボットの物理検証が終わりました。このチャットで知らせる設定です。",
  "A person answered a step that waited. This chat watches for it.":
    "待っていた手順に担当者が回答しました。このチャットで知らせる設定です。",
  "Permission denied. The response stopped.":
    "権限を拒否しました。回答を停止しました。",
  "Paused: the agent needs permission to {action}.":
    "一時停止しました。エージェントには次の操作の権限が必要です: {action}",
  "Kitchen browser context confirmed by command receipt.":
    "キッチンのブラウザーの状態を、コマンドの受領で確認しました。",
  "Loading Kitchen…": "キッチンを読み込んでいます…",
  "Kitchen browser readiness confirmed.":
    "キッチンのブラウザーの準備ができたことを確認しました。",
  "Browser readiness is unavailable.":
    "ブラウザーの準備の状態を確認できません。",
  "Invalid preparation result.": "準備の結果が正しくありません。",
  "Read {area} context.": "{area}の状態を読み取りました。",
  "Read {url}": "{url} を読みました",
  "Could not read {url}": "{url} を読めませんでした",
  "Could not read documentation: {code}. Try a direct reference URL.":
    "ドキュメントを読めませんでした（{code}）。リファレンスの URL を直接指定してください。",
  "Use a public HTML, Markdown, or JSON page.":
    "公開されている HTML、Markdown、JSON のページを使ってください。",
  "I’ve saved the documentation and checks so far. Send a more specific API reference or ask me to continue researching.":
    "ここまでのドキュメントと確認結果を保存しました。より具体的な API リファレンスを送るか、調査の続きを依頼してください。",

  // The areas that a context note names, as values.
  Workspace: "ワークスペース",
  Commerce: "コマース",
  Café: "カフェ",
  Kitchen: "キッチン",
  Agents: "エージェント",
  Settings: "設定",

  // What a paused response asks a person to allow. A paused note names the
  // action with a lower-case first letter.
  "Use what this request needs": "このリクエストに必要なものを使う",
  "use what this request needs": "このリクエストに必要なものを使う",
  "Read a public link": "公開リンクを読む",
  "read a public link": "公開リンクを読む",

  // The progress of a response.
  "Starting…": "開始しています…",
  "Working…": "作業しています…",
  "Waiting for input.": "入力を待っています。",
  "Waiting for approval.": "承認を待っています。",
  "Using {tool}.": "{tool} を使っています。",
  "Processing the response…": "回答を処理しています…",

  // Failures of a turn.
  "The workspace must be active before its AI can run.":
    "AI を実行するには、ワークスペースを有効にする必要があります。",
  "The selected AI could not finish this response. Check its connection and budget, then retry.":
    "選択した AI はこの回答を完了できませんでした。接続と予算を確認してから、もう一度お試しください。",
  [AI_BALANCE_USED_UP]:
    "お店の Kiji AI の残高がなくなったため、Kiji AI は回答できません。Pantry のほかの機能は使えます。新しいメールとメッセージは受信トレイに残ります。もう一度回答を受け取るには、オーナーか管理者が「連携」ページの「AIアカウント」で自社の ChatGPT、Claude、Gemini のアカウントを接続してください。",
  "The AI response is missing its data-flow receipt. Retry the response.":
    "AI の回答にデータの流れの記録がありません。回答をやり直してください。",
  "The response’s source access could not be verified. Keep this chat private.":
    "回答の情報源へのアクセスを確認できませんでした。このチャットは非公開のままにしてください。",
  "Project access changed before the response could be delivered.":
    "回答を届ける前に、プロジェクトのアクセスが変更されました。",
  "This response includes context that cannot be shared with every project member. Continue in a private chat.":
    "この回答には、プロジェクトの全メンバーとは共有できない内容が含まれています。非公開のチャットで続けてください。",
  "This response includes data that cannot be shown in this portal conversation.":
    "この回答には、この Portal の会話で表示できないデータが含まれています。",
  "The workspace's data-flow policy does not allow this response.":
    "ワークスペースのデータの流れのポリシーが、この回答を許可していません。",
  "Reading API documentation is disabled for this workspace. Enable Read message links in Access, then retry.":
    "このワークスペースでは、API ドキュメントの読み取りが無効です。「アクセス」で「メッセージ内の公開リンクを読む」を有効にしてから、再試行してください。",
  "This session reached an AI budget limit. The older result does not identify which limit. An owner or admin can review AI budgets in Access before retrying.":
    "このセッションは AI 予算の上限に達しました。以前の結果からは、どの上限かを特定できません。オーナーか管理者が「アクセス」で AI 予算を確認してから、もう一度お試しください。",
  "This session reached its token limit ({used} used; {allowed} allowed). Budget {budget}. An owner or admin can change AI budgets in Access for new sessions. Provider limits still apply.":
    "このセッションはトークンの上限に達しました（使用 {used}、上限 {allowed}）。予算 {budget}。オーナーか管理者は、新しいセッションの AI 予算を「アクセス」で変更できます。AI プロバイダーの上限は引き続き適用されます。",
  "This session reached its active runtime limit ({used} seconds used; {allowed} allowed). Budget {budget}. An owner or admin can change AI budgets in Access for new sessions. Provider limits still apply.":
    "このセッションは実行時間の上限に達しました（使用 {used} 秒、上限 {allowed} 秒）。予算 {budget}。オーナーか管理者は、新しいセッションの AI 予算を「アクセス」で変更できます。AI プロバイダーの上限は引き続き適用されます。",
  "This session reached its tool-call limit ({used} used; {allowed} allowed). Budget {budget}. An owner or admin can change AI budgets in Access for new sessions. Provider limits still apply.":
    "このセッションはツール呼び出しの上限に達しました（使用 {used} 回、上限 {allowed} 回）。予算 {budget}。オーナーか管理者は、新しいセッションの AI 予算を「アクセス」で変更できます。AI プロバイダーの上限は引き続き適用されます。",
  "This chat waits for a decision on its approval card. Approve or reject the card, then send your message again.":
    "このチャットは承認カードの判断を待っています。カードを承認または却下してから、メッセージをもう一度送ってください。",
  "This chat has reached its storage limit. Start a new chat to continue. Your queued message is preserved.":
    "このチャットは保存容量の上限に達しました。続けるには新しいチャットを始めてください。送信待ちのメッセージは保持されます。",
  "This chat has reached its storage limit. Your saved response is available to download. Start a new chat to continue.":
    "このチャットは保存容量の上限に達しました。保存した回答はダウンロードできます。続けるには新しいチャットを始めてください。",
  "The response was interrupted. Retry to continue.":
    "回答が中断されました。続けるには再試行してください。",
  "The settings of this workspace changed while the AI was working. Retry to get the response.":
    "AI の作業中に、ワークスペースの設定が変わりました。回答を得るには、再試行してください。",
  "Your access changed while the AI was working. Sign in with workspace admin access, then retry.":
    "AI の作業中に、あなたのアクセスが変わりました。ワークスペースの管理者の権限でログインしてから、再試行してください。",
  "Your ChatGPT connection needs to be reconnected. Open Integrations → AI account, reconnect ChatGPT, then retry.":
    "ChatGPT の接続をやり直す必要があります。「連携」→「AIアカウント」を開き、ChatGPT を接続し直してから、再試行してください。",
  "This conversation's AI connection is unavailable. Restore its connection, then retry.":
    "この会話の AI の接続を利用できません。接続を元に戻してから、再試行してください。",
  "The permission request expired after 24 hours. Retry to ask again.":
    "権限リクエストは 24 時間で期限切れになりました。もう一度依頼するには、再試行してください。",

  // Failures of a response stream.
  "Conversation unavailable.": "会話を利用できません。",
  "This response is unavailable or has been replaced by a newer request.":
    "この回答は利用できないか、新しいリクエストに置き換えられました。",
  "The response could not be resumed. Retry it from the saved conversation.":
    "回答を再開できませんでした。保存された会話から再試行してください。",
});
