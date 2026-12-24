import { defineServerTexts } from "@kiji-kinetics/std/language";
import type { PORTAL_PAGE_LABELS, PortalPage } from "../portal-pages";

/**
 * The names of the Portal pages, as the agent's "Open page" step names its
 * page. The Japanese is the navigation label of `foundation/ui/page-names.ts`;
 * a new page without Japanese stops the build.
 */
const PAGE_NAMES = {
  Today: "今日",
  Chat: "チャット",
  Inbox: "受信トレイ",
  Checkout: "チェックアウト",
  Products: "商品",
  "Menu Designer": "メニューデザイナー",
  "Order queue": "注文キュー",
  Register: "レジ",
  "Hours & roster": "営業時間とシフト",
  "Counters & payments": "カウンターと決済",
  Recipes: "レシピ",
  "Costs & margins": "原価と利益率",
  "Stock levels": "在庫",
  Discounts: "割引",
  Payouts: "入金",
  Payments: "決済",
  Orders: "注文",
  Purchasing: "仕入れ",
  "Production requests": "製造依頼",
  Simulator: "シミュレーター",
  Devices: "デバイス",
  Bakes: "焼成",
  Agents: "エージェント",
  Integrations: "連携",
  Vault: "Vault",
  Jev: "Jev",
  Billing: "請求",
  Books: "帳簿",
  Brain: "Brain",
  Knowledge: "ナレッジ",
  Activity: "アクティビティ",
  Tests: "テスト",
  "Access and data flow": "アクセスとデータの流れ",
  "Workspace settings": "ワークスペース設定",
} as const satisfies Record<(typeof PORTAL_PAGE_LABELS)[PortalPage], string>;

/**
 * The words of the tool steps that a Portal chat shows in a turn's activity
 * line: the action, the object and the destination of each step, and the
 * summary of its result. The server keeps the English (`CHAT_TOOL_TEXTS.text`),
 * which the agent reads too, and each reader sees their own language
 * (`CHAT_TOOL_TEXTS.in`). Ids, names and numbers in a value stay as they are.
 */
export const CHAT_TOOL_TEXTS = defineServerTexts({
  ...PAGE_NAMES,

  // Documentation that a person linked in the chat. The summary of the read
  // is a note of the chat too, so it is in `CHAT_TEXTS`.
  "Read documentation": "ドキュメントを読む",
  "API documentation": "API ドキュメント",

  // Commands on a Portal page: the destination, the action and the object.
  Kitchen: "キッチン",
  "Café Register": "カフェのレジ",
  "Open tab": "タブを開く",
  "Filter by category": "カテゴリーで絞り込む",
  "Select product": "商品を選ぶ",
  "Configure pie pastry bench": "パイ生地の作業台を設定",
  "Run pie pastry bench simulation": "パイ生地の作業台のシミュレーションを実行",
  "Stage item in Register basket": "レジのカートに商品を追加",
  "Update Register basket quantity": "レジのカートの数量を変更",
  "Remove line from Register basket": "レジのカートから明細を削除",
  "Clear Register basket": "レジのカートを空にする",
  "Open page": "ページを開く",
  "Read the screen": "画面を読む",
  "Changes that are not saved": "保存していない変更",
  "Product Margins": "商品の利益率",
  "Price Test": "価格テスト",
  "Recipe Costs": "レシピの原価",
  "Mon–Sun Plan": "月〜日の計画",
  "Plan vs Actuals": "計画と実績",
  "12-Week P&L & Cash": "12週間の損益と資金",
  "Supplier Pack Prices": "仕入れパック価格",
  "All items": "すべての商品",
  "Pie pastry bench": "パイ生地の作業台",
  "MuJoCo 4.0.0 3D dough press, deformable shortcrust, puff lid & Maruzen oven":
    "MuJoCo 4.0.0 の 3D 生地プレス、変形するショートクラスト、パイ生地のふた、Maruzen のオーブン",
  "All staged items": "カートのすべての商品",
  "{page} › {record}": "{page} › {record}",
  "{action} on {destination}: {object}. Nothing was saved.":
    "{destination}: 「{action}」を実行しました（{object}）。何も保存していません。",

  // Kitchen commands: the actions.
  "Load Kitchen": "キッチンを読み込む",
  "Prepare Kitchen rack placement": "キッチンのラックの配置を準備",
  "Prepare robot rehearsal": "ロボットのリハーサルを準備",
  "Edit Kitchen rehearsal trays": "キッチンのリハーサルのトレイを編集",
  "Edit Kitchen production draft": "キッチンの製造の下書きを編集",
  "Preview Kitchen production draft": "キッチンの製造の下書きをプレビュー",
  "Apply Kitchen production preview": "キッチンの製造のプレビューを適用",
  "Stop Kitchen browser simulation":
    "キッチンのブラウザーのシミュレーションを停止",
  "Control Kitchen workspace view": "キッチンのワークスペースの表示を操作",
  "Open Kitchen production panel": "キッチンの製造パネルを開く",
  "Change Kitchen comparison baseline": "キッチンの比較の基準を変更",
  "Control Kitchen playback": "キッチンの再生を操作",
  "Inspect Kitchen": "キッチンを確認",
  "Read Kitchen draft": "キッチンの下書きを読む",
  "Find Kitchen tasks": "キッチンの作業を探す",
  "Navigate Kitchen": "キッチンの表示を移動",
  "Prepare production control": "製造の操作を準備",
  "Prepare Kitchen edit": "キッチンの編集を準備",
  "Run Kitchen shift": "キッチンのシフトを実行",
  "Select in Kitchen": "キッチンで選択",
  "Rotate Kitchen equipment": "キッチンの設備を回転",
  "Move Kitchen equipment": "キッチンの設備を移動",
  "Open Kitchen door or window": "キッチンのドアか窓を開ける",
  "Close Kitchen door or window": "キッチンのドアか窓を閉める",
  "Switch Kitchen floor plan": "キッチンの間取り図を切り替え",
  "Angle Kitchen equipment": "キッチンの設備の角度を変更",
  "Configure Kitchen interior": "キッチンの内装を設定",
  "Reset Kitchen floor plan": "キッチンの間取り図をリセット",
  "Open Kitchen production": "キッチンの製造を開く",
  "Compare Kitchen shifts": "キッチンのシフトを比較",
  "Prepare Kitchen run save": "キッチンの実行の保存を準備",
  "Prepare Kitchen scenario save": "キッチンのシナリオの保存を準備",
  "Review attached Kitchen file": "添付したキッチンのファイルを確認",
  "Download Kitchen file": "キッチンのファイルをダウンロード",
  "Inspect Kitchen scenario save": "キッチンのシナリオの保存を確認",
  "Inspect Kitchen save outcome": "キッチンの保存の結果を確認",
  "List saved Kitchen runs": "保存したキッチンの実行の一覧",
  "Review saved Kitchen run": "保存したキッチンの実行を確認",
  "Simulate Kitchen {mode}": "キッチンの {mode} をシミュレーション",
  "Apply Kitchen edit": "キッチンの編集を適用",
  "Discard Kitchen recording candidate": "キッチンの記録の候補を破棄",
  "Accept Kitchen recording": "キッチンの記録を確定",

  // Kitchen commands: the objects.
  "Current browser workspace": "現在のブラウザーのワークスペース",
  "Current workspace": "現在のワークスペース",
  "Current draft": "現在の下書き",
  "Shift assumptions": "シフトの前提条件",
  "Applied shift inputs": "適用したシフトの条件",
  "Fresh run with new native requests":
    "新しいネイティブのリクエストによる新しい実行",
  "Financier + robot, one batch": "フィナンシェ + ロボット、1バッチ",
  "Financier, procedure inputs": "フィナンシェ、手順の条件",
  "Oven outage": "オーブンの停止",
  "Normal shift": "通常のシフト",
  "Workspace file": "ワークスペースのファイル",
  "Scenario copy": "シナリオのコピー",
  "Review human transfer of tray {batchId} from cell 1 to cell 2":
    "トレイ {batchId} を人がセル1からセル2へ運ぶ変更を確認",
  "Review tray {batchId} ingredients: {massKg} kg, forward {forwardMm} mm, lateral {lateralMm} mm":
    "トレイ {batchId} の材料を確認: {massKg} kg、前後 {forwardMm} mm、左右 {lateralMm} mm",
  "Review assigning tray {batchId} to {cellId}":
    "トレイ {batchId} を {cellId} に割り当てる変更を確認",
  "Review replacement with {preset}": "{preset} への置き換えを確認",
  "Review clearing tray {batchId} results":
    "トレイ {batchId} の結果の消去を確認",
  "Review removing tray {batchId}": "トレイ {batchId} の削除を確認",
  "Rehearsal outage, injected failure and assumed recovery":
    "リハーサルの停止、発生させた故障、想定した復旧",
  "New tray chain, {rackCase} racking":
    "新しいトレイの一連の工程、{rackCase} のラック入れ",
  "Tray {batchId}, baker {baker}": "トレイ {batchId}、ベーカー {baker}",
  "{operationId} from {seconds} s": "{operationId}、{seconds} s から",
  "Tray {batchId}, {count} prerequisites":
    "トレイ {batchId}、前提の作業 {count} 件",
  "Review production replacement: {source}": "製造の置き換えを確認: {source}",
  "Batch {batchId} tray {tray}, FR10 transfer":
    "バッチ {batchId} のトレイ {tray}、FR10 で移載",
  "Batch {batchId} tray {tray}, no FR10 transfer":
    "バッチ {batchId} のトレイ {tray}、FR10 の移載なし",
  "Batch {batchId} tray {tray}, baker {baker}":
    "バッチ {batchId} のトレイ {tray}、ベーカー {baker}",
  "Batch {batchId} tray {tray}, {count} prerequisites":
    "バッチ {batchId} のトレイ {tray}、前提の作業 {count} 件",
  "Batch {batchId} tray {tray} from {seconds} s":
    "バッチ {batchId} のトレイ {tray}、{seconds} s から",
  "Assumed oven outage": "オーブンの停止を想定",
  "Normal oven": "通常のオーブン",
  "Discard draft changes": "下書きの変更を破棄",
  "preset {preset}": "プリセット {preset}",
  "floor {floorMaterial}": "床 {floorMaterial}",
  "walls {wallMaterial}": "壁 {wallMaterial}",
  "fixtures {fixtureFinish}": "什器 {fixtureFinish}",
  "lighting {lightingStyle}": "照明 {lightingStyle}",
  "wall height {wallHeightMode}": "壁の高さ {wallHeightMode}",
  "gantry shown": "ガントリーを表示",
  "gantry hidden": "ガントリーを非表示",
  "café furnishings shown": "カフェの家具を表示",
  "café furnishings hidden": "カフェの家具を非表示",

  // Kitchen commands: the result summaries.
  "Kitchen browser readiness confirmed.":
    "キッチンのブラウザーの準備ができたことを確認しました。",
  "View ready": "表示の準備完了",
  "Kitchen delivery began, but its final browser outcome is unknown.":
    "キッチンへの送信は始まりましたが、ブラウザーでの最終的な結果は不明です。",
  "Prepared a bounded rack placement for operator review.":
    "担当者が確認するための、範囲内のラックの配置を用意しました。",
  "Prepared the robot rehearsal. Simulation and recording acceptance are separate actions.":
    "ロボットのリハーサルを準備しました。シミュレーションと記録の確定は別の操作です。",
  "Prepared a rehearsal change for operator review. The run is unchanged.":
    "担当者が確認するための、リハーサルの変更を用意しました。実行は変わっていません。",
  "Edited the rehearsal trays. Accepted results are kept.":
    "リハーサルのトレイを編集しました。確定した結果は残ります。",
  "Prepared a production replacement for operator confirmation. The run is unchanged.":
    "担当者が確定するための、製造の置き換えを用意しました。実行は変わっていません。",
  "Edited the production draft. The applied run is unchanged.":
    "製造の下書きを編集しました。適用済みの実行は変わっていません。",
  "Compiled the production draft for review.":
    "確認のために、製造の下書きをコンパイルしました。",
  "The run holds accepted results, so the replacement waits for the operator's review in Edit scenario. The run is unchanged.":
    "実行に確定した結果があるため、置き換えは「シナリオを編集」で担当者の確認を待っています。実行は変わっていません。",
  "Applied the reviewed preview as a fresh production run.":
    "確認したプレビューを、新しい製造の実行として適用しました。",
  "Opened the financier production run. Nothing was saved.":
    "フィナンシェの製造の実行を開きました。何も保存していません。",
  "Stopped the browser simulation. Completed tasks and accepted evidence are preserved.":
    "ブラウザーのシミュレーションを停止しました。完了した作業と確定した証拠は残ります。",
  "Applied workspace view action: {action}.":
    "ワークスペースの表示の操作を適用しました: {action}。",
  "Opened the production {panel} panel.": "製造の {panel} パネルを開きました。",
  "Pinned the displayed run as the comparison baseline.":
    "表示中の実行を比較の基準に固定しました。",
  "Cleared the comparison baseline.": "比較の基準を解除しました。",
  "Applied playback action: {action}.": "再生の操作を適用しました: {action}。",
  "Inspected the Kitchen workspace.":
    "キッチンのワークスペースを確認しました。",
  "Read the exact Kitchen shift draft.":
    "キッチンのシフトの下書きをそのまま読みました。",
  "Found matching Kitchen tasks.": "一致するキッチンの作業が見つかりました。",
  "Opened {kind} {id} at {seconds} seconds.":
    "{kind} {id} を {seconds} 秒の時点で開きました。",
  "Prepared a persistent production control for operator confirmation. Execution is unchanged.":
    "担当者が確定するための、継続する製造の操作を用意しました。実行は変わっていません。",
  "Prepared a Kitchen edit for operator review.":
    "担当者が確認するための、キッチンの編集を用意しました。",
  "Ran the Kitchen shift from 06:00 with playback reset. Nothing was saved.":
    "再生をリセットして、キッチンのシフトを 06:00 から実行しました。何も保存していません。",
  "Selected {kind} {id} in Details. Playback is unchanged.":
    "「詳細」で {kind} {id} を選びました。再生は変わっていません。",
  "Rotated {applianceId} 90 degrees and recalculated the shift from the new layout. Nothing was saved.":
    "{applianceId} を90°回転し、新しい配置からシフトを計算し直しました。何も保存していません。",
  "Moved {applianceId} to ({xMm}, {zMm}) mm and recalculated the shift from the new layout. Nothing was saved.":
    "{applianceId} を ({xMm}, {zMm}) mm に移動し、新しい配置からシフトを計算し直しました。何も保存していません。",
  "Opened {openingId} and recalculated the shift from the updated room state. Nothing was saved.":
    "{openingId} を開け、更新した部屋の状態からシフトを計算し直しました。何も保存していません。",
  "Closed {openingId} and recalculated the shift from the updated room state. Nothing was saved.":
    "{openingId} を閉め、更新した部屋の状態からシフトを計算し直しました。何も保存していません。",
  "Switched the Kitchen floor plan to {floorPlan} and recalculated the shift. Nothing was saved.":
    "キッチンの間取り図を {floorPlan} に切り替え、シフトを計算し直しました。何も保存していません。",
  "Rotated {applianceId} to {yawDegrees}° and recalculated the shift from the new layout. Nothing was saved.":
    "{applianceId} を {yawDegrees}° に回転し、新しい配置からシフトを計算し直しました。何も保存していません。",
  "Configured the Kitchen store interior ({interior}). Nothing was saved.":
    "キッチンの店舗の内装を設定しました（{interior}）。何も保存していません。",
  "Applied {action} on the Kitchen floor plan and recalculated the shift. Nothing was saved.":
    "キッチンの間取り図に {action} を適用し、シフトを計算し直しました。何も保存していません。",
  "Showed the oven-outage run against the normal run from 06:00.":
    "06:00 からのオーブンが停止した実行を、通常の実行と比べて表示しました。",
  "Showed the normal shift from 06:00.":
    "06:00 からの通常のシフトを表示しました。",
  "Prepared a frozen Kitchen rehearsal copy for operator review.":
    "担当者が確認するための、キッチンのリハーサルの固定したコピーを用意しました。",
  "Prepared the attached file for operator review.":
    "担当者が確認するための、添付したファイルを用意しました。",
  "Prepared the Kitchen download in this browser.":
    "このブラウザーでキッチンのダウンロードを用意しました。",
  "Inspected the Kitchen save status. No save or approval was performed.":
    "キッチンの保存の状態を確認しました。保存も承認もしていません。",
  "Read one page of saved Kitchen runs. The current run is unchanged.":
    "保存したキッチンの実行を1ページ分読みました。現在の実行は変わっていません。",
  "Read the exact saved Kitchen run and prepared replacement review. The operator must confirm before the current run changes.":
    "保存したキッチンの実行をそのまま読み、置き換えの確認を用意しました。現在の実行を変える前に、担当者の確定が必要です。",
  "Prepared a frozen Kitchen scenario copy for operator review.":
    "担当者が確認するための、キッチンのシナリオの固定したコピーを用意しました。",
  "Simulated the {mode} in the browser and opened its recording for review.":
    "ブラウザーで {mode} をシミュレーションし、確認のためにその記録を開きました。",
  "Applied the reviewed Kitchen edit to the local draft.":
    "確認したキッチンの編集を、この端末の下書きに適用しました。",
  "Discarded the unaccepted recording. Accepted results are preserved.":
    "確定していない記録を破棄しました。確定した結果は残ります。",
  "Accepted the exact Kitchen recording candidate.":
    "キッチンの記録の候補をそのまま確定しました。",
});
