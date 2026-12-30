import { defineServerTexts } from "@kiji-kinetics/std/language";

export const DEVICE_TEXTS = defineServerTexts({
  "a person": "担当者",
  "an agent": "エージェント",
  "the gateway": "ゲートウェイ",
  "Kiji Pantry": "Kiji Pantry ",

  "Enrollment started by {who}.": "{who}が登録を開始しました。",
  "The gateway enrolled with its one-time code.":
    "ゲートウェイが1回限りのコードで登録しました。",
  "The gateway found this device.":
    "ゲートウェイがこのデバイスを見つけました。",
  "The gateway reported new capabilities. A new revision started.":
    "ゲートウェイが新しい機能を報告しました。新しい版が始まりました。",
  "Confirmed by {who}.": "{who}が確定しました。",
  "Renamed to {name} by {who}.": "{who}が名前を「{name}」に変えました。",
  "Moved by {who}.": "{who}が持ち場を変えました。",
  "Restricted by {who}. Reason: {reason}.":
    "{who}が制限しました。理由：{reason}。",
  "Restriction lifted by {who}.": "{who}が制限を解除しました。",
  "Access revoked by {who}.": "{who}がアクセスを取り消しました。",
  "Limits changed by {who}.": "{who}がしきい値を変えました。",
  "The gateway reported the limits of its own file.":
    "ゲートウェイが自身のファイルのしきい値を報告しました。",

  "Pause requested by {who}. New work stopped.":
    "{who}が一時停止を依頼しました。新しい作業は停止しています。",
  "Resumed by {who}.": "{who}が再開しました。",
  "Task result checked by {who}.": "{who}がタスクの結果を確認済みにしました。",
  "The gateway confirmed the request.": "ゲートウェイが依頼を確認しました。",
  "The gateway refused the request.": "ゲートウェイが依頼を拒否しました。",
  "Task reserved: {label}.": "タスクを予約しました：{label}。",

  "A fault at this station asked for a snapshot.":
    "この持ち場の故障により、スナップショットを依頼しました。",
  "Snapshot requested by {who}.": "{who}がスナップショットを依頼しました。",
  "The camera sent a snapshot. It is deleted after seven days.":
    "カメラがスナップショットを送りました。7日後に削除されます。",

  "The gateway connected.": "ゲートウェイが接続しました。",
  "The gateway went quiet.": "ゲートウェイの応答がなくなりました。",
  "The gateway went offline.": "ゲートウェイがオフラインになりました。",
  "The device reports no fault.": "デバイスは故障を報告していません。",
  'The device reports a warning. It said: "{faultText}"':
    "デバイスが警告を報告しています。デバイスのメッセージ：「{faultText}」",
  'The device reports fault {faultCode}. It said: "{faultText}"':
    "デバイスが故障 {faultCode} を報告しています。デバイスのメッセージ：「{faultText}」",
  "The device stopped reporting its health.":
    "デバイスが状態の報告を停止しました。",
  "A change was recorded.": "変更を記録しました。",
});
