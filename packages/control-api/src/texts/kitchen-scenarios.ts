import { defineServerTexts } from "@kiji-kinetics/std/language";

/**
 * The refusals of the Simulator that the server words and a person reads:
 * a change of a saved floor layout, and a server physics job. The server
 * sends the English sentence (`KITCHEN_SCENARIO_TEXTS.text`), and the
 * Simulator shows the sentence of its person's language
 * (`KITCHEN_SCENARIO_TEXTS.in`). A layout id, a scenario title, a cell and an
 * error kind are data and stay as they are.
 */
export const KITCHEN_SCENARIO_TEXTS = defineServerTexts({
  // A saved floor layout.
  "Floor layout {layoutId} was not found.":
    "間取り {layoutId} が見つかりません。",
  "Floor layout {layoutId} does not exist yet.":
    "間取り {layoutId} はまだありません。",
  "Floor layout {layoutId} changed (expected revision {expected}, current {current}).":
    "間取り {layoutId} は変更されています（想定の版 {expected}、現在の版 {current}）。",
  "Floor layout {layoutId} changed concurrently.":
    "間取り {layoutId} は別の操作で同時に変更されました。",
  "Floor layout {layoutId} was created concurrently.":
    "間取り {layoutId} は別の操作で同時に作成されました。",
  "Floor layout {layoutId} is used by the scenario {titles}.":
    "間取り {layoutId} はシナリオ {titles} で使われています。",
  "Floor layout {layoutId} is used by the scenarios {titles}.":
    "間取り {layoutId} はシナリオ {titles} で使われています。",
  "Floor layout {layoutId} is used by the scenarios {titles} and others.":
    "間取り {layoutId} はシナリオ {titles} などで使われています。",
  "Floor layout exceeds the 512 KiB size limit.":
    "間取りがサイズの上限 512 KiB を超えています。",

  // A saved customer scenario.
  "Scenario {scenarioId} was not found.":
    "シナリオ {scenarioId} が見つかりません。",
  "Scenario {scenarioId} revision {revision} was not found.":
    "シナリオ {scenarioId} のリビジョン {revision} が見つかりません。",
  "Scenario {scenarioId} changed (expected revision {expected}, current {current}).":
    "シナリオ {scenarioId} は変更されています（想定の版 {expected}、現在の版 {current}）。",
  "Scenario {scenarioId} changed concurrently.":
    "シナリオ {scenarioId} は別の操作で同時に変更されました。",

  // A server physics job.
  "This schedule has no robot cell, so it has no physics to verify.":
    "このスケジュールにはロボットセルがないため、検証する物理がありません。",
  "The server does not know the model of cell {cell}. Verify this schedule in the browser.":
    "サーバーにはセル {cell} のモデルがありません。このスケジュールはブラウザーで検証してください。",
  "The schedule could not run ({kind}).":
    "スケジュールを実行できませんでした（{kind}）。",
  "No saved floor layout has that id.":
    "その ID の保存済みの間取りはありません。",
  "This floor layout gives no workcell for a reach check: {reason}":
    "この間取りには、到達範囲の確認に使うワークセルがありません：{reason}",
  "That recipe has no applied workflow.":
    "そのレシピには適用済みのワークフローがありません。",
  "Server physics is not available in this environment.":
    "この環境では、サーバーの物理検証を利用できません。",
  "Another server physics job of this workspace waits or runs.":
    "このワークスペースでは、別のサーバージョブが待機中か実行中です。",
  "The server physics seconds of this month are used.":
    "今月のサーバー時間を使い切りました。",
  "The server physics job could not start.":
    "サーバージョブを開始できませんでした。",
  "No such server physics job.": "そのサーバージョブはありません。",
  "The server physics job already ended.":
    "サーバージョブはすでに終了しています。",
  "This job stored no run yet.": "このジョブはまだ実行を保存していません。",
  "The stored run of this job is not readable.":
    "このジョブの保存済みの実行を読み込めません。",
  "The stored run or its name cannot be saved.":
    "保存済みの実行またはその名前を保存できません。",
});
