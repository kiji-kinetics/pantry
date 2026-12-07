import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { RECIPE_MESSAGES } from "./recipe-messages";
import type { RunRefusal } from "./run-session";

/*
 * The text of the persistent production workspace (`oven-workspace.tsx`)
 * and of its oven panels (Plan 101). The run control, the Details panel and
 * the run bar take their words from `RECIPE_MESSAGES`. The physics details
 * for engineers stay in English.
 */
const OVEN_MESSAGES = defineMessages({
  en: {
    panel: {
      logistics: "Logistics",
      inspector: "Inspector",
      history: "History",
    },
    updatingRoutes: "Updating floor-plan walk routes…",
    placementUpdated: "Floor-plan station placement updated.",
    routesFailed: "Could not update floor-plan walk routes.",
    applianceCheckFailed: "Appliance physics verification failed.",
    executionFailed: "The execution failed.",
    injected: (code: string, appliance: string, checkpoint: string) =>
      `Injected mid-cycle ${code} fault on ${appliance} (checkpoint ${checkpoint}).`,
    restored: (appliance: string, checkpoint: string, seconds: number) =>
      `Restored ${appliance} from checkpoint ${checkpoint} at ${seconds} s.`,
    livePhysicsUnavailable: "Live physics is unavailable.",
    noLiveObservations:
      "This retained build does not provide live observations. Paused inspection remains available.",
    liveObservationUnavailable: "The live observation is unavailable.",
    waitingForSample: (cell: string) =>
      `Waiting for an accepted motion sample from ${cell}.`,
    stopConfirm: "Stop this run? Unsaved progress ends.",
    continueSaved: "Continue saved run",
    replaying: "Running the saved inputs again…",
    openingFactory: "Opening factory…",
    applyingChange: "Applying change…",
    preparingSave: "Preparing save…",
    openingEngine: "Opening the engine…",
    openTimedOut: "The engine did not open in time. Run it again.",
    running: "Running.",
    chatProposed: (appliance: string, review: string) =>
      `Chat proposed fault recovery for ${appliance} (review ${review}).`,
    chatProposalFailed: "Could not prepare chat recovery proposal.",
    proposalNotApplied: "The production proposal could not be applied.",
    runRefusal: {
      "not-started": "The run has not started.",
      failed: "The run failed. Start it again.",
      running: "Pause the run before this control.",
      "not-running": "The run is not running.",
      "not-paused": "The run is not paused.",
      commanding:
        "The page is applying another change. Confirm again when it ends.",
      saving: "The page is saving the run. Confirm again when the save ends.",
      history: "The page shows the run history. Return to the live run first.",
      replay:
        "The page runs the saved inputs again. Confirm again when the replay ends.",
      stale: "The run changed. Prepare a new proposal.",
    } satisfies Record<RunRefusal, string>,
    restoring: "Restoring the appliance from its checkpoint…",
    noFault: (appliance: string) => `${appliance} has no fault to restore.`,
    faultNeedsRun: "Start the run before you simulate an appliance fault.",
    runStatus: (status: string) => `Run status: ${status}.`,
    pausing: "Pausing at a committed physics boundary…",
    notAtBoundary:
      "The cells have not reached a shared save boundary. Pause again, or abort from the last complete save.",
    atBoundary:
      "The run reached a save boundary. Save before closing to retain progress.",
    resuming: "Resuming…",
    closingArrivals: "Closing future arrivals…",
    arrivalsClosed:
      "Arrival closure accepted. Resume to apply it and drain admitted work.",
    arrivalsRefused: (reason: string) => `Arrival closure refused: ${reason}.`,
    arrivalsFailed: "Arrival closure failed.",
    applyingScenario: "Applying the reviewed scenario change…",
    scenarioAccepted:
      "Scenario change accepted. Paused runs apply scheduled changes when resumed.",
    scenarioRefused: (reason: string) => `Scenario change refused: ${reason}.`,
    scenarioFailed: "Scenario change failed.",
    gridTime: "Choose a committed time on the 2 ms grid.",
    noHistory: "This retained execution cannot inspect logistics history.",
    historyOnly:
      "This view shows workflow history. Historical station poses remain in the saved recordings.",
    historyFailed: "Historical observation failed.",
    collecting: "Collecting the saved run and all referenced artifacts…",
    downloaded:
      "Saved run downloaded. Open this file to continue in a fresh worker.",
    saveRefused: (reason: string) =>
      `The run was not saved (${reason}). The run is unchanged. Try again in a moment.`,
    recordingInspection: "Recording the inspection…",
    inspectionRefused:
      "The inspection was refused. Review the current task and try again.",
    inspectionRecorded: "Inspection recorded. Continuing production.",
    held: "Material remains held until you record a decision.",
    accept: "Accept",
    reject: "Reject",
    outcome: { accept: "accept", reject: "reject" },
    milkDisposition:
      "Accept permits milk addition and finishing. Reject discards the extract and preserves milk and sugar.",
    strainUnavailable:
      "Strain timing is unavailable. Keep the batch held until you can review its extraction history.",
    strainOnTime: (disposition: string) =>
      `Straining started at the selected extraction deadline. Record the batch disposition. ${disposition}`,
    strainLate: (late: number, disposition: string) =>
      `Straining started ${late} seconds late. The batch remains subject to its recorded disposition. ${disposition}`,
    inspections: "Recipe inspections",
    inspectionNote: "Inspection observation",
    factoryReady: "Factory ready",
    factorySimulation: "Factory simulation",
    startForMotion: "Start the run to display accepted robot motion.",
    openWorkflow: "Open Workflow to follow this recipe.",
    saveHint: "Pause the run before saving. Save before leaving this page.",
    sharedRuns: "Shared production runs",
    saveToWorkspace: "Save to workspace",
    downloadSave: "Download save file",
    downloadNote:
      "A downloaded save contains the complete run for later continuation.",
    chatControl: "Reviewed chat production control",
    chatProposal: "Chat production proposal",
    chatTarget: (run: string, revision: number) =>
      `Run ${run}, control revision ${revision}.`,
    confirmChat: "Confirm chat production control",
    discardChat: "Discard chat production control",
    observationCursor: "Factory observation cursor",
    inspectHistory: "Inspect accepted history",
    observationSeconds: "Observation seconds",
    inspectFactoryHistory: "Inspect factory history",
    returnToLive: "Return to live state",
    readingHistory: "Reading the retained history and accepted cell samples…",
    historicalBefore: "Historical observation: ",
    observationTime: "Observation time",
    historicalAfter: (now: string) =>
      ` seconds. Execution remains at ${now} seconds. Return to live state to use execution controls.`,
    exactSamples:
      "History playback uses exact recorded samples. Missing intervals hold the last accepted sample.",
    playHistory: (rate: number) => `Play history at ${rate}×`,
    pauseHistory: "Pause history",
    selectWork: "Select a cell or workflow task to inspect its work.",
    startForWorkflow: "Start the run to display its workflow.",
    review: (notice: string) => `${notice} · Review`,
    timeline: "Factory timeline",
    ordersCompleted: (admitted: number) =>
      ` orders completed · ${admitted} admitted`,
    atRisk: (count: number) => `${count} at risk`,
    viewingHistory: "Viewing history · Return to live state",
    source: {
      cells:
        "Two independent cells share one baker and four returning trays. Each buffer transfer, unloading step, and tray return uses the same scheduler.",
      none: "Assumed process timings and masses. Record simulated inspection decisions when requested. These decisions do not certify food quality.",
      espresso:
        "Preheated espresso station. Orders reserve one machine, one cup and one dedicated barista. Bakery tasks use their declared process assumptions and quality checks. Yield and guided handling remain uncalibrated.",
      gantry: (optionA1: boolean, trayCount: number) =>
        `Ceiling gantry workcell (${optionA1 ? "Option A1 direct ceiling rail" : "Option A2 rear-wall C-frame"}, ${trayCount === 1 ? "1 tray · Rail #2" : `${trayCount} trays · Rails #1–#${trayCount}`}) with inverted FAIRINO FR10, Maruzen MBCO-4ME oven, and Cooling Speed Rack. Runs live 500 Hz MuJoCo 4.0.0 physics with settled receipts.`,
      twoArm: (mode: string) =>
        `Coupled two-arm FAIRINO FR10 + Maruzen MBCO-4ME bake cell (${mode}) sharing one 500 Hz MuJoCo 4.0.0 collision space with real inter-arm, tray-to-tray, and door clearance auditing.`,
      looseTin: (robot: string, regime: string, mu: number, speed: number) =>
        `Multi-body loose-tin payload study (${robot}, ${regime}, μ=${mu.toFixed(2)}, ${speed.toFixed(1)}×) carrying 8 independent 125 g free-joint tins on the 400 × 300 mm MBCO-4ME tray in 500 Hz MuJoCo 4.0.0.`,
      pourOver: (water: number) =>
        `Prepared pour-over station with ${water} g of 93 °C kettle water and a 27 g bed. The brew reserves the FR10, the station and the kettle. The controller measures the beverage, the spent bed, the kettle water and any losses.`,
      panStaging:
        "The FR10 stages an empty pan in a fixed carrier insert. A worker removes it before extraction. Heating, straining, and cleanup use assumed timings.",
      ovenRack:
        "One shared oven cell performs loading, retrieval, and racking. Workers stage trays and clear the rack for cooling.",
      spannerRack:
        "One shared MBCO-4ME spanner oven cell performs loading, retrieval, and racking. Workers stage 400 × 300 mm trays and clear the cooling rack.",
      rack: "The cell transfers trays from its table to its rack.",
      composed:
        "A workcell composed from its layout. The arm moves trays between the table, the rack and the oven, and plans a path around each obstacle.",
    },
    teaReview: (batch: number) => `Milk tea batch ${batch} · Extraction review`,
    bakeInspection: (title: string) => `${title} · Bake inspection`,
    packingRelease: (title: string) => `${title} · Packing release`,
  },
  ja: {
    panel: {
      logistics: "物流",
      inspector: "インスペクター",
      history: "履歴",
    },
    updatingRoutes: "間取り図の歩行経路を更新中…",
    placementUpdated: "間取り図のステーション配置を更新しました。",
    routesFailed: "間取り図の歩行経路を更新できませんでした。",
    applianceCheckFailed: "機器の物理検証に失敗しました。",
    executionFailed: "実行に失敗しました。",
    injected: (code, appliance, checkpoint) =>
      `${appliance} にサイクル途中の ${code} 故障を発生させました (チェックポイント ${checkpoint})。`,
    restored: (appliance, checkpoint, seconds) =>
      `${appliance} をチェックポイント ${checkpoint} から ${seconds} s の時点に復元しました。`,
    livePhysicsUnavailable: "ライブの物理演算は利用できません。",
    noLiveObservations:
      "この保持されたビルドは、ライブの観測を出しません。一時停止中の確認は使えます。",
    liveObservationUnavailable: "ライブの観測は利用できません。",
    waitingForSample: (cell) =>
      `${cell} の確定した動作サンプルを待っています。`,
    stopConfirm: "この実行を止めますか? 保存していない進み具合は失われます。",
    continueSaved: "保存した実行を続ける",
    replaying: "保存した入力をもう一度実行中…",
    openingFactory: "厨房を開いています…",
    applyingChange: "変更を適用中…",
    preparingSave: "保存を準備中…",
    openingEngine: "エンジンを開いています…",
    openTimedOut:
      "エンジンが時間内に開きませんでした。もう一度実行してください。",
    running: "実行中。",
    chatProposed: (appliance, review) =>
      `チャットが ${appliance} の故障からの復旧を提案しました (確認 ${review})。`,
    chatProposalFailed: "チャットの復旧提案を準備できませんでした。",
    proposalNotApplied: "製造の提案を適用できませんでした。",
    runRefusal: {
      "not-started": "実行はまだ始まっていません。",
      failed: "実行は失敗しました。もう一度開始してください。",
      running: "この操作の前に実行を一時停止してください。",
      "not-running": "実行中ではありません。",
      "not-paused": "実行は一時停止していません。",
      commanding:
        "別の変更を適用しています。終わってから、もう一度確定してください。",
      saving:
        "実行を保存しています。保存が終わってから、もう一度確定してください。",
      history: "実行の履歴を表示しています。先にライブの実行に戻ってください。",
      replay:
        "保存した入力をもう一度実行しています。終わってから、もう一度確定してください。",
      stale: "実行が変わりました。新しい提案を準備してください。",
    },
    restoring: "チェックポイントから機器を復元しています…",
    noFault: (appliance) => `${appliance} に復元する故障はありません。`,
    faultNeedsRun: "機器の故障を試す前に、実行を開始してください。",
    runStatus: (status) => `実行の状態: ${RECIPE_MESSAGES.ja.status(status)}。`,
    pausing: "確定した物理演算の区切りで一時停止中…",
    notAtBoundary:
      "セルが共通の保存の区切りに達していません。もう一度一時停止するか、最後に完了した保存から中止してください。",
    atBoundary:
      "実行が保存の区切りに達しました。進み具合を残すには、閉じる前に保存してください。",
    resuming: "再開中…",
    closingArrivals: "今後の受け付けを締め切り中…",
    arrivalsClosed:
      "受け付けの締め切りを受け付けました。再開すると適用され、受け付け済みの作業を最後まで処理します。",
    arrivalsRefused: (reason) =>
      `受け付けの締め切りは拒否されました: ${reason}。`,
    arrivalsFailed: "受け付けの締め切りに失敗しました。",
    applyingScenario: "確認したシナリオの変更を適用中…",
    scenarioAccepted:
      "シナリオの変更を受け付けました。一時停止中の実行は、再開すると予定した変更を適用します。",
    scenarioRefused: (reason) => `シナリオの変更は拒否されました: ${reason}。`,
    scenarioFailed: "シナリオの変更に失敗しました。",
    gridTime: "2 ms 刻みの確定した時刻を選んでください。",
    noHistory: "この保持された実行では、物流の履歴を確認できません。",
    historyOnly:
      "この表示はワークフローの履歴です。過去のステーションの姿勢は、保存した記録に残っています。",
    historyFailed: "履歴の観測に失敗しました。",
    collecting: "保存した実行と、参照するすべてのファイルを集めています…",
    downloaded:
      "保存した実行をダウンロードしました。新しいワーカーで続けるには、このファイルを開いてください。",
    saveRefused: (reason: string) =>
      `実行を保存できませんでした (${reason})。実行は変わっていません。少し待って、もう一度お試しください。`,
    recordingInspection: "検査を記録中…",
    inspectionRefused:
      "検査は拒否されました。現在の作業を確認して、もう一度記録してください。",
    inspectionRecorded: "検査を記録しました。製造を続けます。",
    held: "判断を記録するまで、材料は保留のままです。",
    accept: "合格",
    reject: "不合格",
    outcome: { accept: "合格", reject: "不合格" },
    milkDisposition:
      "合格にすると、ミルクを加えて仕上げられます。不合格にすると、抽出液を廃棄し、ミルクと砂糖は残します。",
    strainUnavailable:
      "こすタイミングが分かりません。抽出の履歴を確認できるまで、バッチを保留してください。",
    strainOnTime: (disposition) =>
      `選んだ抽出の期限にこし始めました。バッチの処置を記録してください。${disposition}`,
    strainLate: (late, disposition) =>
      `こし始めが${late}秒遅れました。バッチは記録した処置に従います。${disposition}`,
    inspections: "レシピの検査",
    inspectionNote: "検査の所見",
    factoryReady: "厨房の準備完了",
    factorySimulation: "厨房のシミュレーション",
    startForMotion: "実行を開始すると、確定したロボットの動きを表示します。",
    openWorkflow: "このレシピを追うには、ワークフローを開いてください。",
    saveHint:
      "保存する前に実行を一時停止してください。このページを離れる前に保存してください。",
    sharedRuns: "共有した製造の実行",
    saveToWorkspace: "ワークスペースに保存",
    downloadSave: "保存ファイルをダウンロード",
    downloadNote:
      "ダウンロードした保存ファイルには、後で続けるための実行全体が入っています。",
    chatControl: "確認するチャットの製造操作",
    chatProposal: "チャットの製造の提案",
    chatTarget: (run, revision) => `実行 ${run}、操作の版 ${revision}。`,
    confirmChat: "チャットの製造操作を確定",
    discardChat: "チャットの製造操作を破棄",
    observationCursor: "厨房の観測カーソル",
    inspectHistory: "確定した履歴を確認",
    observationSeconds: "観測する秒数",
    inspectFactoryHistory: "厨房の履歴を確認",
    returnToLive: "ライブの状態に戻る",
    readingHistory: "保持した履歴と確定したセルのサンプルを読み込み中…",
    historicalBefore: "履歴の観測: ",
    observationTime: "観測の時刻",
    historicalAfter: (now) =>
      ` 秒。実行は ${now} 秒のままです。実行の操作を使うには、ライブの状態に戻ってください。`,
    exactSamples:
      "履歴の再生は、記録した正確なサンプルを使います。抜けた区間は、最後に確定したサンプルのままです。",
    playHistory: (rate) => `履歴を ${rate}× で再生`,
    pauseHistory: "履歴を一時停止",
    selectWork:
      "作業を確認するには、セルかワークフローの作業を選んでください。",
    startForWorkflow: "実行を開始すると、ワークフローを表示します。",
    review: (notice) => `${notice} · 確認`,
    timeline: "厨房のタイムライン",
    ordersCompleted: (admitted) => `件の注文が完了 · 受け付け ${admitted}件`,
    atRisk: (count) => `リスクあり ${count}件`,
    viewingHistory: "履歴を表示中 · ライブの状態に戻る",
    source: {
      cells:
        "独立した2つのセルが、ベーカー1人と戻ってくる天板4枚を共有します。バッファへの移動、取り出し、天板の返却は、すべて同じスケジューラーを使います。",
      none: "工程の時間と質量は想定値です。求められたら、シミュレーションの検査の判断を記録してください。この判断は食品の品質を保証しません。",
      espresso:
        "予熱したエスプレッソのステーションです。注文ごとに、マシン1台、カップ1個、専任のバリスタ1人を確保します。ベーカリーの作業は、宣言した工程の前提と品質確認を使います。出来高と誘導の操作は、まだ校正していません。",
      gantry: (optionA1: boolean, trayCount: number) =>
        `天井ガントリーワークセル（${optionA1 ? "案 A1 天井直付けレール" : "案 A2 背面壁 C フレーム"}、${trayCount === 1 ? "天板1枚・段2" : `天板${trayCount}枚・段1〜${trayCount}`}）です。倒立型 FAIRINO FR10、マルゼン MBCO-4ME オーブン、冷却ラックを 500 Hz の MuJoCo 4.0.0 物理と静定レシートで実行します。`,
      twoArm: (mode: string) =>
        `2台の FAIRINO FR10 とマルゼン MBCO-4ME オーブンを共有する連動セル（${mode}）です。500 Hz の MuJoCo 4.0.0 衝突空間でアーム間・天板間・扉のクリアランスを計測します。`,
      looseTin: (robot: string, regime: string, mu: number, speed: number) =>
        `自由関節の焼き型8個（各 125 g）を載せた 400 × 300 mm 天板の多体搬送検証（${robot}、${regime}、μ=${mu.toFixed(2)}、${speed.toFixed(1)}倍速）です。500 Hz の MuJoCo 4.0.0 で滑りと転倒を計測します。`,
      pourOver: (water) =>
        `93 °C のケトルの湯 ${water} g と 27 g の粉を用意したハンドドリップのステーションです。抽出の間、FR10、ステーション、ケトルを確保します。コントローラーが、ドリンク、使った粉、ケトルの湯、ロスを測ります。`,
      panStaging:
        "FR10 が空の鍋を固定のキャリアに置きます。抽出の前に作業者が取り出します。加熱、こし、片付けは想定の時間を使います。",
      ovenRack:
        "共有のオーブンのセル1つが、投入、取り出し、ラックへの格納をします。作業者が天板を用意し、冷却のためにラックを空けます。",
      spannerRack:
        "共有の MBCO-4ME スパナーオーブンのセル1つが、投入、取り出し、ラックへの格納をします。作業者が 400 × 300 mm の天板を用意し、冷却ラックを空けます。",
      rack: "セルが台からラックへ天板を移します。",
      composed:
        "レイアウトから組み立てたワークセルです。アームが台、ラック、オーブンの間で天板を移し、障害物をよける経路を計画します。",
    },
    teaReview: (batch) => `ミルクティー バッチ${batch} · 抽出の確認`,
    bakeInspection: (title) => `${title} · 焼成の検査`,
    packingRelease: (title) => `${title} · 包装への引き渡し`,
  },
});

/** The oven workspace's text in the Portal's language, for its class code. */
export function ovenText(): (typeof OVEN_MESSAGES)["en"] {
  return OVEN_MESSAGES[portalLanguage()];
}
