import { defineServerTexts } from "@kiji-kinetics/std/language";

/**
 * The sentences that a chat route answers with: the `message` of a refused
 * chat request, and why a chat cannot start. The server sends the English
 * sentence (`CHAT_REQUEST_TEXTS.text`), and the chat shows the sentence of
 * its person's language (`CHAT_REQUEST_TEXTS.in`).
 *
 * The list is apart from `CHAT_TEXTS`: a value here can be a capability
 * label such as "Read a connected mailbox", which a note template there
 * ("Read {url}") would take for a note.
 */
export const CHAT_REQUEST_TEXTS = defineServerTexts({
  // Why a chat cannot start.
  "Activate the workspace in Integrations before starting its AI.":
    "AI を始める前に、「連携」でワークスペースを有効にしてください。",
  "Connect the workspace's selected AI provider in Integrations before chatting.":
    "チャットを始める前に、「連携」でワークスペースが選んだ AI プロバイダーを接続してください。",
  "Connect your selected AI provider in Integrations before chatting.":
    "チャットを始める前に、「連携」で選んだ AI プロバイダーを接続してください。",
  "This conversation's AI connection has changed. Restore its connection or start a new chat.":
    "この会話の AI の接続が変わりました。接続を元に戻すか、新しいチャットを始めてください。",
  "Open a conversation using the current workspace model.":
    "ワークスペースの現在のモデルを使う会話を開いてください。",
  "Choose one of the models available for this workspace.":
    "このワークスペースで使えるモデルを選んでください。",
  "Choose a reasoning effort supported by the selected AI model.":
    "選んだ AI モデルが対応する推論の深さを選んでください。",

  // A message that the chat refuses.
  "Use the Connect card to enter your API key securely. Remove the key from this message.":
    "APIキーは「接続」カードで安全に入力してください。このメッセージからキーを削除してください。",
  "Attach up to {files} files, with each file up to {fileSize} MiB and the message total up to {totalSize} MiB.":
    "添付できるファイルは {files} 件までです。1 ファイルは {fileSize} MiB まで、メッセージ全体は {totalSize} MiB までです。",
  "Enter a message of up to 8,000 characters.":
    "メッセージは 8,000 文字以内で入力してください。",
  "These files could not be attached. Check the file size and format, then try again.":
    "これらのファイルを添付できませんでした。ファイルのサイズと形式を確認してから、もう一度お試しください。",
  "Voice control is off for this organisation.":
    "この組織では音声操作がオフになっています。",
  "The goal could not be set. Send the message again.":
    "目標を設定できませんでした。メッセージをもう一度送ってください。",
  "This message ID was already used for different content.":
    "このメッセージ ID は、別の内容ですでに使われています。",
  "This message ID was already used.":
    "このメッセージ ID はすでに使われています。",
  "This queued message ID was already used.":
    "この送信待ちのメッセージ ID はすでに使われています。",
  "This queued input ID was already used.":
    "この送信待ちの入力 ID はすでに使われています。",
  "The response has finished. Send this as a new message.":
    "回答は終わりました。新しいメッセージとして送ってください。",
  "The queue is full. Wait for the current response or withdraw a queued message.":
    "送信待ちがいっぱいです。現在の回答が終わるのを待つか、送信待ちのメッセージを取り下げてください。",
  "No response is running now. This message stays in the queue.":
    "現在、実行中の回答はありません。このメッセージは送信待ちに残ります。",
  "Could not create a durable chat turn.":
    "チャットのターンを作成できませんでした。",

  // The state of the chat.
  "This chat no longer exists.": "このチャットはもう存在しません。",
  "This chat has reached its storage limit. Start a new chat to continue.":
    "このチャットは保存容量の上限に達しました。続けるには新しいチャットを始めてください。",
  "This conversation has reached its limit. Start a new chat to continue.":
    "この会話は上限に達しました。続けるには新しいチャットを始めてください。",
  "Start a new chat to continue.": "続けるには新しいチャットを始めてください。",
  "The accepted result is preserved, but this conversation has reached its storage limit. Read the saved result or start a new chat; retrying will not run the model again.":
    "受け付けた結果は保持されていますが、この会話は保存容量の上限に達しました。保存された結果を読むか、新しいチャットを始めてください。再試行しても、モデルはもう一度実行されません。",
  "The AI is still working. Your conversation is saved; refresh to see progress.":
    "AI はまだ作業中です。会話は保存されています。進み具合を見るには、更新してください。",
  "There is no interrupted message to retry.":
    "再試行できる中断されたメッセージはありません。",
  "Finish or retry the interrupted response before sending another message.":
    "次のメッセージを送る前に、中断された回答を完了するか再試行してください。",
  "Open the current canvas conversation to continue.":
    "続けるには、現在のキャンバスの会話を開いてください。",
  "Your project role allows viewing this chat. Start a private chat to work with its context.":
    "あなたのプロジェクトの役割では、このチャットを閲覧することだけができます。この内容で作業するには、非公開のチャットを始めてください。",
  "A teammate is using this chat. Try again when their turn finishes.":
    "チームのメンバーがこのチャットを使っています。そのターンが終わってから、もう一度お試しください。",
  "Restore this chat before sending another message.":
    "次のメッセージを送る前に、このチャットを復元してください。",
  "This conversation changed. Refresh it and retry.":
    "この会話が変わりました。更新してから、再試行してください。",
  "The conversation read state changed. Refresh and try again.":
    "会話の既読の状態が変わりました。更新して、もう一度お試しください。",
  "Restore this chat before saving a draft.":
    "下書きを保存する前に、このチャットを復元してください。",
  "Drafts are limited to 8,000 characters.": "下書きは 8,000 文字までです。",
  "Choose a title between 1 and 120 characters.":
    "タイトルは 1〜120 文字にしてください。",
  "This chat changed. Refresh and rename it again.":
    "このチャットが変わりました。更新してから、もう一度名前を変更してください。",
  "Restore this chat before pinning it.":
    "ピン留めする前に、このチャットを復元してください。",
  "Wait for the current response to finish before archiving this chat.":
    "このチャットをアーカイブする前に、現在の回答が終わるまでお待ちください。",
  "This chat changed. Refresh the list and try again.":
    "このチャットが変わりました。一覧を更新して、もう一度お試しください。",

  // A stop or a permission.
  "This cancellation ID was already used.":
    "この停止の ID はすでに使われています。",
  "That response is no longer running.": "その回答はもう実行されていません。",
  "The response could not be stopped. Retry in a moment.":
    "回答を停止できませんでした。少し待ってから、再試行してください。",
  "The agent is waiting for a permission. Allow or deny it before you send another message.":
    "エージェントが権限を待っています。次のメッセージを送る前に、許可するか拒否してください。",
  "This permission request is no longer waiting. Refresh the chat.":
    "この権限リクエストはもう待機していません。チャットを更新してください。",
  "An owner or admin has not allowed this request yet. Send them the request link, then select Check again.":
    "オーナーか管理者がまだこのリクエストを許可していません。リクエストのリンクを送ってから、「もう一度確認」を選んでください。",
  "Allow {capabilities} in Access, then continue.":
    "「アクセス」で次の権限を許可してから、続けてください: {capabilities}",
});
