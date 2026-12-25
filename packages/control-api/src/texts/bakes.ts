import { defineServerTexts } from "@kiji-kinetics/std/language";

/**
 * The sentences that Kitchen words for the Bakes page and the bakes of Today:
 * the refusals of a bake command, why a bake run did not start, and the hold
 * of a run. The server sends the English sentence (`BAKE_TEXTS.text`), and the
 * page shows the sentence of its person's language (`BAKE_TEXTS.in`). A value
 * is data (a product, a device, a task key), except the state of a device
 * that is not ready, and a refusal of Commerce inside a hand bake's refusal.
 * The words follow the Japanese of the Bakes catalogues.
 */
export const BAKE_TEXTS = defineServerTexts({
  // Who may act.
  "A viewer reads the bakes and cannot record, decide or change one. Ask an operator or an admin.":
    "閲覧者は焼成を見ることができますが、記録、判断、変更はできません。オペレーターか管理者に依頼してください。",
  "Only an operator, an admin or the owner may decide a bake.":
    "焼成を判断できるのは、オペレーター、管理者、オーナーだけです。",
  "Only an operator, an admin or the owner may start a bake run.":
    "焼成の実行を開始できるのは、オペレーター、管理者、オーナーだけです。",
  "Only an operator, an admin or the owner may pause, resume, stop or settle a bake run.":
    "焼成の実行の一時停止、再開、停止、保留への対応ができるのは、オペレーター、管理者、オーナーだけです。",
  "Only an operator, an admin or the owner may record the check of a bake.":
    "焼成の確認を記録できるのは、オペレーター、管理者、オーナーだけです。",
  "Only an operator, an admin or the owner may record, correct or undo a bake.":
    "焼成の記録、修正、取り消しができるのは、オペレーター、管理者、オーナーだけです。",
  "Bakes are not available now. Try again.":
    "今は焼成の情報を利用できません。もう一度お試しください。",

  // A bake proposal.
  "This bake proposal does not exist.": "この焼成の提案は存在しません。",
  "This proposal waits for the product's active proposal to end.":
    "この提案は、商品の進行中の提案が終わるのを待っています。",
  "No active oven with the bake capability is enrolled at {location}. Enroll one on the Devices page, or reject this proposal.":
    "{location}には、焼成機能のある有効なオーブンが登録されていません。デバイスのページで登録するか、この提案を却下してください。",
  "Give a reason for the rejection, at most {limit} characters.":
    "却下の理由を{limit}文字以内で入力してください。",
  "Only an approved proposal has a bake run.":
    "焼成の実行があるのは、承認済みの提案だけです。",
  "Only an approved proposal starts a bake run.":
    "焼成の実行を開始できるのは、承認済みの提案だけです。",
  "The recipe workflow {workflowId} has no applied revision. Apply it in Kitchen first.":
    "レシピのワークフロー {workflowId} には適用済みの版がありません。先にキッチンで適用してください。",

  // Why a bake run did not start.
  "The oven holds {shelves} mould groups, and this proposal has {groups}.":
    "オーブンに入るのは{shelves}グループまでですが、この提案は{groups}グループです。",
  "The run needs two active cobots with the {capability} capability at {location}, and {count} are enrolled. Confirm them on the Devices page.":
    "実行には、{location}に {capability} 機能のある有効なコボットが2台必要ですが、登録されているのは{count}台です。デバイスのページで確定してください。",
  "No active oven with the bake capability is enrolled at {location}.":
    "{location}には、焼成機能のある有効なオーブンが登録されていません。",
  "{device} is not ready: {state}. Check it on the Devices page, then start the run.":
    "{device}は準備ができていません（{state}）。デバイスのページで確認してから、実行を開始してください。",
  "Recipe revision {revision} has no bake step with a time.":
    "レシピの第{revision}版には、時間のある焼成の工程がありません。",
  "Bake runs are not available in this deployment.":
    "この環境では焼成の実行を利用できません。",
  "The Organisation is not active.": "組織が有効ではありません。",
  "The run does not compile: {problems}.":
    "実行を組み立てられません: {problems}。",
  "The gateway gave no clock for {device}. Check that its controller is on, then start the run again.":
    "ゲートウェイから{device}の時刻が届きませんでした。コントローラーの電源が入っているか確認してから、もう一度実行を開始してください。",
  "The run does not start: {code}.": "実行を開始できません: {code}。",

  // The state of a device that is not ready, a value of the sentence above.
  "busy with another task": "別のタスクを実行中",
  "not applicable": "キッチンのタスクの対象外",
  pending: "確定待ち",
  restricted: "制限中",
  revoked: "アクセス取り消し済み",
  fault: "故障",
  paused: "一時停止中",
  "connection lost": "接続切れ",
  "result unknown": "結果不明",

  // A pause, a resume, a stop or a settle of a run.
  "This proposal's bake run has not started.":
    "この提案の焼成の実行は、まだ開始されていません。",
  "This bake run has not started.":
    "この焼成の実行は、まだ開始されていません。",
  "This run is in shadow mode: it sends nothing to the devices. Pause or stop the cobots at their teach pendant, or stop watching the run.":
    "この実行はシャドーモードのため、デバイスに何も送りません。コボットの一時停止や停止はティーチペンダントで行うか、実行の監視を停止してください。",
  "The run is completed; only a running or held run pauses.":
    "実行は完了しています。一時停止できるのは、実行中または保留中の実行だけです。",
  "The run is stopped; only a running or held run pauses.":
    "実行は停止しています。一時停止できるのは、実行中または保留中の実行だけです。",
  "The run is not paused.": "実行は一時停止していません。",
  "The run has ended.": "実行は終了しました。",
  "The run has nothing to settle.": "対応が必要な保留はありません。",
  "A task failed, and Pantry does not send a move again. Say where the mould group is, then stop the run.":
    "タスクが失敗しました。Pantry は動作をもう一度送りません。型のグループの場所を選んでから、実行を停止してください。",
  "Say where you saw the mould group: on its source shelf, on the cobot's tool, on its destination shelf, or lost.":
    "型のグループを見た場所を選んでください: 元の棚、コボットのツール上、移動先の棚、または行方不明。",
  "The controller has not reported the end of {step} yet. Wait for the gateway, or stop the run.":
    "コントローラーは、まだ {step} の終了を報告していません。ゲートウェイを待つか、実行を停止してください。",
  "The gateway did not take the task. Settle the run again when it is back.":
    "ゲートウェイがタスクを受け取りませんでした。ゲートウェイが戻ったら、もう一度保留に対応してください。",

  // The check of a run's pieces.
  "A shadow run changes no stock. Count the pieces on the Products page.":
    "シャドー実行では在庫は変わりません。商品ページで個数を数えてください。",
  "The bake run has not completed. Check the pieces after the unload.":
    "焼成の実行はまだ完了していません。取り出しの後に個数を確認してください。",
  "Give the good pieces, from 0 to {max}.":
    "良品の個数を0〜{max}で入力してください。",

  // A bake by hand.
  "Give a whole number of planned pieces from 1 to {max}, and of good pieces from 0.":
    "予定の個数は1〜{max}、良品の個数は0以上の整数で入力してください。",
  "This product has no stock level. An admin sets one on the Bakes page.":
    "この商品には目安がありません。管理者が焼成ページで設定します。",
  "{product} has no stock level. An admin sets one on the Bakes page.":
    "{product}には目安がありません。管理者が焼成ページで設定します。",
  "{product} has a bake proposal. Decide the proposal first.":
    "{product}には焼成の提案があります。先に提案を判断してください。",
  "The counter stock of {product} is not counted. Count it on the Products page first.":
    "{product}の店頭在庫はまだ数えられていません。先に商品ページで数えてください。",
  "A bake of {pieces} {product} was recorded less than a minute ago, so this one was not recorded. If this is another bake, record it in a minute.":
    "{product} {pieces}個の焼成が1分以内に記録されたため、今回の焼成は記録しませんでした。別の焼成であれば、1分後に記録してください。",
  "Pantry does not know yet if another bake of {product} was saved. Finish that one first.":
    "{product}の別の焼成が保存されたかどうか、Pantry ではまだ分かりません。先にその焼成を完了してください。",
  "Another bake has this record. Nothing changed.":
    "この記録は別の焼成のものです。何も変わっていません。",
  "Commerce refused this bake, and it counts as nothing. Record it again.":
    "販売システムがこの焼成を拒否したため、焼成は数えられません。もう一度記録してください。",
  "This bake does not exist.": "この焼成は存在しません。",
  "This bake was undone. Nothing changed.":
    "この焼成は取り消されています。何も変わっていません。",
  "This bake was not recorded. Nothing changed.":
    "この焼成は記録されていません。何も変わっていません。",
  "Someone changed this bake after you read it. It had {pieces} good pieces when Pantry looked. Nothing changed.":
    "読み込んだ後に、ほかの人がこの焼成を変更しました。Pantry が確認したときの良品は{pieces}個でした。何も変わっていません。",
  "{message} The bake was not recorded.":
    "{message}焼成は記録されませんでした。",
  "{message} The bake keeps its count of {pieces}.":
    "{message}焼成の良品の数は{pieces}個のままです。",
  // The same refusal of Commerce, written out: a screen tries the template
  // with more fixed text first, and "…stock change of {product}." would take
  // the whole text as the product.
  "Commerce refused the stock change of {product}. The bake was not recorded.":
    "販売システムが{product}の在庫の変更を拒否しました。焼成は記録されませんでした。",
  "Commerce refused the stock change of {product} ({code}). The bake was not recorded.":
    "販売システムが{product}の在庫の変更を拒否しました（{code}）。焼成は記録されませんでした。",

  // A change of the counter stock.
  "Commerce did not answer, so Pantry does not know yet if the stock changed. Try again: it counts one time.":
    "販売システムから応答がないため、在庫が変わったかどうか、Pantry ではまだ分かりません。もう一度お試しください。1回だけ数えます。",
  "The shop has no commerce connection for its stock.":
    "このお店には、在庫のための販売システムの接続がありません。",
  "Commerce is not configured.": "販売システムが設定されていません。",
  "Commerce refused the stock change: some of these {product} pieces are sold.":
    "販売システムが在庫の変更を拒否しました: この{product}の一部はすでに売れています。",
  "{product} has no counter stock position.":
    "{product}には店頭在庫の記録がありません。",
  "An earlier request already changed the counter stock of {product} by {pieces} pieces. Give that number. Nothing more changed.":
    "前のリクエストで、{product}の店頭在庫はすでに{pieces}個変わっています。その数を入力してください。それ以上は何も変わっていません。",
  "Commerce refused the stock change of {product}.":
    "販売システムが{product}の在庫の変更を拒否しました。",
  "Commerce refused the stock change of {product} ({code}).":
    "販売システムが{product}の在庫の変更を拒否しました（{code}）。",
  "The shop's stock changes too fast now. The change was not made. Try again.":
    "今はお店の在庫が頻繁に変わっています。変更は行われませんでした。もう一度お試しください。",
  "The counter stock changed since you looked. Nothing was discarded. Look again.":
    "確認した後に店頭在庫が変わりました。何も廃棄していません。もう一度確認してください。",

  // The close of the shop day and its cash count (Plan 110 phase 2).
  "The cash of the day changed since you looked. Nothing was closed. Count again.":
    "確認した後に、今日の現金が変わりました。締めていません。もう一度数えてください。",
  "The day opens with the float that the last close left. Nothing was closed.":
    "今日の釣り銭は、前回の締めで残した額から始まります。締めていません。",
  "The shop sells nothing yet, so its day has no currency.":
    "このお店はまだ何も販売していないため、1日の通貨が決まっていません。",
  "The shop has no opening hours, so its day has no time zone. Set the hours first.":
    "このお店には営業時間がないため、1日のタイムゾーンが決まっていません。先に営業時間を設定してください。",
  "The shop closed this day already.": "この日はすでに締めています。",
  "The shop has no commerce connection for its sales.":
    "このお店には、売上のための販売システムの接続がありません。",
  "Commerce did not answer, so Pantry does not know yet if the day closed. Try again: it closes one time.":
    "販売システムから応答がないため、1日を締めたかどうか、Pantry ではまだ分かりません。もう一度お試しください。締めるのは1回だけです。",

  // A stock level, the authority of a kitchen and the bake plan.
  "One tray or mould group cannot hold more pieces than the level.":
    "1トレイまたは1グループの個数を、目安より多くすることはできません。",
  "The limit is the most pieces in one day, so it cannot be below the level.":
    "上限は1日の最大個数のため、目安より少なくすることはできません。",
  "Someone changed this level after you read it. Read it again.":
    "読み込んだ後に、ほかの人がこの目安を変更しました。もう一度読み込んでください。",
  "The product has no level yet. Set its one level before the level of a weekday.":
    "この商品にはまだ目安がありません。曜日ごとの目安の前に、基本の目安を設定してください。",
  "The first date must be today or later and on that weekday, and a level holds at least one tray.":
    "開始日は今日以降のその曜日にしてください。また、目安は1トレイ以上にしてください。",
  "The level of {product} on that day is {current} now, not {from}. Read it again.":
    "その日の{product}の目安は、{from}個ではなく、今は{current}個です。もう一度読み込んでください。",
  "The level was removed.": "目安は削除されました。",
  "A new level needs the name of the product, the pieces on one tray and who bakes it.":
    "新しい目安には、商品名、1トレイの個数、焼く担当が必要です。",
  "The recipe workflow has no applied revision. Apply it in Kitchen first.":
    "レシピのワークフローには適用済みの版がありません。先にキッチンで適用してください。",
  "The level of that day changed after you read it. Read it again.":
    "読み込んだ後に、その日の目安が変更されました。もう一度読み込んでください。",
  "A kitchen location has letters, digits, spaces, _ and - only.":
    "キッチンの場所に使えるのは、文字、数字、スペース、_、- だけです。",
  "Someone changed the authority of this kitchen after you read it. Read it again.":
    "読み込んだ後に、ほかの人がこのキッチンの権限を変更しました。もう一度読み込んでください。",
  "This product has no level.": "この商品には目安がありません。",
  "The first date is not on that weekday.": "開始日がその曜日ではありません。",
  "A price step raises the price.": "価格の提案では、価格を上げてください。",

  // The hold of a run, which a person settles.
  "{source} sent {type} that the run refused ({reason}). Check the device before the run goes on.":
    "{source} から届いた {type} を、実行が拒否しました（{reason}）。実行を続ける前に、デバイスを確認してください。",
  "{step} on {source} did not finish ({reason}). The mould group is at: {place}. A person checks the machine.":
    "{source} の {step} が完了しませんでした（{reason}）。型のグループの位置: {place}。担当者が機械を確認してください。",
  "The run's engine stopped ({kind}). Stop the run and report it.":
    "実行のエンジンが停止しました（{kind}）。実行を停止して、報告してください。",
  "{device} is not ready for {step}. Check it on the Devices page, then settle the run.":
    "{device}は {step} の準備ができていません。デバイスのページで確認してから、保留に対応してください。",
  "The device fleet refused {step} for {device}: the run did not watch the device. Nothing was sent. Settle the run to send it again, or stop it.":
    "デバイスの管理システムが、{device}への {step} を拒否しました。実行がこのデバイスを監視していませんでした。何も送っていません。保留に対応してもう一度送るか、実行を停止してください。",
  "The gateway of {device} was not connected, so {step} was not sent. Settle the run to send it when the gateway is back.":
    "{device}のゲートウェイが接続されていなかったため、{step} を送りませんでした。ゲートウェイが戻ったら、保留に対応して送ってください。",
  "{device} reported the fault {code}. A person checks the machine.":
    "{device}が故障 {code} を報告しました。担当者が機械を確認してください。",
  "{device} was revoked on the Devices page. Pantry sends it no task. A person checks the machine, then continues with the other devices or stops the run.":
    "{device}のアクセスは、デバイスのページで取り消されました。Pantry はこのデバイスにタスクを送りません。担当者が機械を確認してから、ほかのデバイスで続けるか、実行を停止してください。",
  "The gateway's connection ended while a task was open. Pantry asks the gateway for the task's state when it connects again; a person checks the machine and settles the run.":
    "タスクの途中でゲートウェイの接続が切れました。再接続したときに、Pantry がゲートウェイにタスクの状態を問い合わせます。担当者が機械を確認して、保留に対応してください。",
  "{device} sent no new report or clock for {seconds} s while its task was open: its data is stale. A person checks the machine.":
    "{device}から、タスクの途中で{seconds}秒間、新しい報告も時刻も届いていません。データが古くなっています。担当者が機械を確認してください。",
});
