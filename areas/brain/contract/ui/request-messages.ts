import { defineMessages } from "@kiji-kinetics/std/language";

/*
 * What the Brain pages tell a person when a request fails: a Memory, an Eval
 * or the execution of a Case (Plan 101). A message from the server stays as
 * the server wrote it.
 */
export const REQUEST_MESSAGES = defineMessages({
  en: {
    requestFailed: "Pantry could not complete this request. Try again.",
    memory: {
      conflict:
        "This memory changed after you opened it. The page now shows the current version.",
      unavailable: "This memory is no longer available to you.",
      invalid:
        "Pantry could not save this. Check the statement, the timezone and the dates.",
      capacity:
        "This workspace holds the maximum number of memories or versions.",
    },
    eval: {
      conflict:
        "This eval or its memory changed after you opened it. The page now shows the current version.",
      unavailable: "This eval is not available to you.",
      invalid: "Pantry could not accept this request. Check what you selected.",
      capacity:
        "Too many runs are in progress for this mailbox. Wait for one to finish.",
    },
    execution: {
      notFound: "This Case is not available to you.",
      unavailable: "Pantry could not read this Case now. Try again.",
      changing:
        "This Case is changing while it is read. Wait a moment, then try again.",
    },
  },
  ja: {
    requestFailed:
      "Pantry はこのリクエストを完了できませんでした。もう一度お試しください。",
    memory: {
      conflict:
        "開いた後に、このメモリーが変更されました。最新のバージョンを表示しています。",
      unavailable: "このメモリーは表示できなくなりました。",
      invalid:
        "Pantry はこれを保存できませんでした。内容、タイムゾーン、日付を確認してください。",
      capacity:
        "このワークスペースのメモリーまたはバージョンの数が上限に達しています。",
    },
    eval: {
      conflict:
        "開いた後に、このテストかそのメモリーが変更されました。最新のバージョンを表示しています。",
      unavailable: "このテストは表示できません。",
      invalid:
        "Pantry はこのリクエストを受け付けられませんでした。選んだ内容を確認してください。",
      capacity:
        "このメールボックスで実行中のテストが多すぎます。1件が終わるまでお待ちください。",
    },
    execution: {
      notFound: "このケースは表示できません。",
      unavailable:
        "Pantry は今このケースを読み込めませんでした。もう一度お試しください。",
      changing:
        "読み込み中にこのケースが変わっています。少し待ってから、もう一度お試しください。",
    },
  },
});
