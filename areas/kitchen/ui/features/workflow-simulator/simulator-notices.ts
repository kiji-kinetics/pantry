import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

/*
 * The notices of the Simulator's shift and production workspace, which the
 * state and the route set when a person acts (Plan 101). A notice is made in
 * the language of the moment and stays as it is. The answers to an agent's
 * command stay English in the route; the agent reads them.
 */
const NOTICES = defineMessages({
  en: {
    shiftReady: "Shift ready",
    savedRunChecked:
      "Saved run checked. Review its setup and recorded results before replacing the current run.",
    savedRunDiscarded: "Saved run review discarded. The current run is kept.",
    baselinePinned: "Current run pinned as the comparison baseline.",
    baselineCleared: "Baseline cleared.",
    reviewChange: "Review this change before replacing trays or results.",
    changeDiscarded: "Change discarded. The rehearsal is unchanged.",
    reviewReplacement: "Review the production replacement before applying it.",
    replacementDiscarded:
      "Replacement discarded. The production run is unchanged.",
    replacementApplied:
      "Replacement applied. New native requests are ready in Files.",
    previewApplied: "Preview applied. New native requests are ready in Files.",
    runKept: "Current production run kept. The native result was not accepted.",
    runChangedBeforeAcceptance: "The run changed before acceptance.",
    evidenceAccepted:
      "Matching native evidence accepted. Production recomputed through the same scheduler.",
    resultsCleared:
      "Previous native results cleared. Running MuJoCo in this browser.",
    savingCopy: "Saving the reviewed copy…",
    agentChangesInDraft: "Reviewed agent changes are in the assumption draft.",
    agentChangesUndone: "Reviewed agent changes were undone.",
    productionStillOpen:
      "Your production run is still open. Use Replace with preset in Edit scenario to start from this preset.",
    browserStopped:
      "Browser simulation stopped. Completed tasks are preserved; run again to continue.",
    walkTimes:
      "Walk times and shift schedule recalculated from live 3D station positions.",
    scaledShift: (
      batches: number,
      workers: number,
      trays: number,
      demand: string | null,
      orders: number,
    ) =>
      `Scaled shift to ${batches} batches, ${workers} workers, and ${trays} oven trays for ${demand ?? "customer demand"} (${orders} orders).`,
    browserResultReady:
      "Browser result ready. Review it below before accepting it; the run is unchanged.",
    stepOutsideShift:
      "This step does not start for the selected batch within this shift. Extend the horizon or inspect its waits.",
    runOrDiscardDraft:
      "Run or discard the assumption draft before saving a scenario copy. The displayed runs still use the applied inputs.",
    nameAndNote:
      "Enter a scenario name and timing note with at least one non-space character.",
    confirmScenario: "Discard unrun assumptions and load the saved scenario?",
    leaveTitle: "Leave the Simulator?",
    leaveDraft: "The assumptions that you did not run are lost.",
    leaveRun:
      "The run in this browser stops, and its steps that are not saved are lost.",
    confirmSample: "Discard unrun assumptions and load the workspace sample?",
    confirmProcedure: "Discard unrun assumptions and load the saved procedure?",
    confirmLocalSample: "Discard unrun assumptions and use the local sample?",
    confirmDemo: "Discard unrun assumptions and start this demo?",
    sampleLoaded: "Sample loaded · timings need calibration.",
    procedureLoaded:
      "Procedure loaded. Both simulations use the pinned entity snapshot.",
    demoReady:
      "Demo ready. Select Play shift or a workflow step. Workspace records are unchanged.",
    shiftRun:
      "Both scenarios recalculated from 06:00. Playback reset. These inputs are local until you save a scenario copy.",
    trayOpened:
      "Tray A opened from the recording with its result accepted. Clear its results to run it in browser MuJoCo.",
    browserStoppedChanged:
      "Browser simulation stopped because the production run changed. Run in browser executes the new requests.",
    fileDuringRun: "Stop the browser run before you open a file.",
    saveInterrupted:
      "The save response was interrupted. Resume the same exact copy to reconcile it.",
    copySaved: "The exact scenario copy was saved and verified.",
    savedAs: (name: string, id: string) =>
      `Saved and verified “${name}” as ${id}. Your current edits remain in the workspace.`,
    history: {
      compareOutage: "Compare outage shift",
      stageMeasured: "Stage measured settings",
      discardDraft: "Discard assumption draft",
      runAssumptions: "Run shift assumptions",
    },
  },
  ja: {
    shiftReady: "シフトの準備完了",
    savedRunChecked:
      "保存した実行を確認しました。今の実行と置き換える前に、設定と記録した結果を確認してください。",
    savedRunDiscarded:
      "保存した実行の確認を破棄しました。今の実行はそのままです。",
    baselinePinned: "今の実行を比較の基準にしました。",
    baselineCleared: "基準を消去しました。",
    reviewChange: "天板や結果を置き換える前に、この変更を確認してください。",
    changeDiscarded: "変更を破棄しました。リハーサルはそのままです。",
    reviewReplacement: "製造の置き換えを、適用する前に確認してください。",
    replacementDiscarded: "置き換えを破棄しました。製造の実行はそのままです。",
    replacementApplied:
      "置き換えを適用しました。新しいロボットの依頼はファイルにあります。",
    previewApplied:
      "プレビューを適用しました。新しいロボットの依頼はファイルにあります。",
    runKept:
      "今の製造の実行をそのままにしました。ロボットの結果は受け入れていません。",
    runChangedBeforeAcceptance: "受け入れる前に実行が変わりました。",
    evidenceAccepted:
      "一致するロボットの記録を受け入れました。同じスケジューラーで製造を計算し直しました。",
    resultsCleared:
      "前のロボットの結果を消去しました。このブラウザで MuJoCo を実行中です。",
    savingCopy: "確認したコピーを保存中…",
    agentChangesInDraft:
      "確認したエージェントの変更は、前提の下書きにあります。",
    agentChangesUndone: "確認したエージェントの変更を元に戻しました。",
    productionStillOpen:
      "製造の実行はまだ開いています。このプリセットから始めるには、シナリオの編集で「プリセットで置き換え」を使ってください。",
    browserStopped:
      "ブラウザのシミュレーションを止めました。完了した作業は残っています。続けるにはもう一度実行してください。",
    walkTimes:
      "3D のステーションの位置から、移動時間とシフトの予定を計算し直しました。",
    scaledShift: (batches, workers, trays, demand, orders) =>
      `${demand ?? "お客様の需要"} (注文${orders}件) に合わせて、シフトを${batches}バッチ、作業者${workers}人、オーブンの天板${trays}枚にしました。`,
    browserResultReady:
      "ブラウザの結果ができました。受け入れる前に下で確認してください。実行はそのままです。",
    stepOutsideShift:
      "このステップは、選んだバッチではこのシフトの中で始まりません。期間を延ばすか、待ちを確認してください。",
    runOrDiscardDraft:
      "シナリオのコピーを保存する前に、前提の下書きを実行するか破棄してください。表示中の実行は、適用済みの条件のままです。",
    nameAndNote:
      "シナリオ名と時間のメモに、空白以外の文字を1文字以上入力してください。",
    confirmScenario:
      "実行していない前提を破棄して、保存したシナリオを読み込みますか？",
    leaveTitle: "シミュレーターを離れますか？",
    leaveDraft: "実行していない前提は失われます。",
    leaveRun:
      "このブラウザでの実行は止まり、保存していないステップは失われます。",
    confirmSample:
      "実行していない前提を破棄して、ワークスペースのサンプルを読み込みますか？",
    confirmProcedure:
      "実行していない前提を破棄して、保存した手順を読み込みますか？",
    confirmLocalSample:
      "実行していない前提を破棄して、このブラウザのサンプルを使いますか？",
    confirmDemo: "実行していない前提を破棄して、このデモを始めますか？",
    sampleLoaded: "サンプルを読み込みました · 時間の調整が必要です。",
    procedureLoaded:
      "手順を読み込みました。どちらのシミュレーションも固定したデータを使います。",
    demoReady:
      "デモの準備ができました。「シフトを再生」かワークフローのステップを選んでください。ワークスペースの記録は変わりません。",
    shiftRun:
      "両方のシナリオを 06:00 から計算し直し、再生を最初に戻しました。シナリオのコピーを保存するまで、この条件はこのブラウザだけのものです。",
    trayOpened:
      "記録から天板Aを開き、その結果を受け入れました。ブラウザの MuJoCo で実行するには、結果を消去してください。",
    browserStoppedChanged:
      "製造の実行が変わったので、ブラウザのシミュレーションを止めました。「ブラウザで実行」で新しい依頼を実行します。",
    fileDuringRun: "ファイルを開く前に、ブラウザの実行を止めてください。",
    saveInterrupted:
      "保存の応答が途切れました。同じコピーの保存を再開して、結果をそろえてください。",
    copySaved: "シナリオのコピーを保存し、確認しました。",
    savedAs: (name, id) =>
      `「${name}」を ${id} として保存し、確認しました。今の編集はワークスペースに残っています。`,
    history: {
      compareOutage: "オーブン停止のシフトと比較",
      stageMeasured: "測定した設定を下書きに入れる",
      discardDraft: "前提の下書きを破棄",
      runAssumptions: "シフトの前提を実行",
    },
  },
});

/** The notice after a shift run, in English, for the agent's answer. */
export const SHIFT_RUN_NOTICE = NOTICES.en.shiftRun;

/** The notices in the Portal's language. */
export function simulatorNotices(): (typeof NOTICES)["en"] {
  return NOTICES[portalLanguage()];
}
