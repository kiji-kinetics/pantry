import React from "react";
import type { Settings } from "@kiji-kinetics/bakery-model/bakery";
import {
  parseMeasuredShift,
  recommendMeasuredSettings,
  type MeasuredShift,
  type MeasuredValue,
} from "@kiji-kinetics/production-simulation/simulator/measured-shift";
import type { Run } from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-types";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
const MAX_MEASUREMENT_BYTES = 1024 * 1024;

const MESSAGES = defineMessages({
  en: {
    tooLarge: "Choose a measured-shift JSON file smaller than 1 MiB.",
    unreadable: "The measured-shift file could not be read.",
    title: "Real shift data",
    intro:
      "Compare the work times from a real shift with these inputs. Fill each interval in the template with the seconds from the shift start. The file stays in this browser tab.",
    template: "Download blank measurement template",
    import: "Import measured shift JSON",
    reading: "Reading measurements…",
    unchanged: "Current inputs are unchanged.",
    observed: (
      site: string,
      batches: number,
      workers: number,
      trays: number,
      pieces: number,
    ) =>
      `${site} · ${batches} observed batch${batches === 1 ? "" : "es"} · ${workers} workers, ${trays} trays per batch, ${pieces} pieces per tray. The suggested values also set these counts and the oven and rack capacities.`,
    different:
      "The current run has different staffing, tray counts or capacities. Finish errors include those configuration differences.",
    finishCaption:
      "Batch finish from shift start: observed against current simulation",
    finishColumns: {
      batch: "Batch",
      observed: "Observed",
      simulated: "Simulated",
      error: "Error",
    },
    batchMismatch: (current: number, observed: number) =>
      `Current run has ${current} batches; the observation has ${observed}. Apply matching counts before comparing finishes.`,
    operationCaption: "Active operation time, observed against current input",
    operationColumns: {
      operation: "Operation",
      observed: "Observed median (range)",
      current: "Current",
      suggested: "Suggested",
    },
    method:
      "Suggestions round observed medians to the model’s whole-minute operation fields. Each distinct oven interval counts once toward the bake median. Worker travel, waits and quality outcomes need separate review. One shift does not validate physical handling.",
    procedureOwns:
      "This shared procedure owns its step durations. Review the measurements, then edit its operations in Workflow and save a new procedure revision.",
    stage: "Put suggested values in draft",
    review:
      "Review the draft in Inputs, then select Apply changes to rerun the shift.",
    unfinished: "Unfinished",
    amount: (value: number, seconds: boolean) =>
      `${value} ${seconds ? "s" : "min"}`,
    operation: {
      stage: "Stage",
      portion: "Portion",
      loadSeconds: "Load oven",
      bake: "Bake",
      unloadSeconds: "Unload oven",
      cool: "Cool in moulds",
      demould: "Demould",
      finishCooling: "Cool before packing",
      pack: "Pack",
    } satisfies Record<MeasuredValue["field"], string>,
  },
  ja: {
    tooLarge: "1 MiB未満の実測シフトのJSONファイルを選んでください。",
    unreadable: "実測シフトのファイルを読み込めませんでした。",
    title: "実際のシフトのデータ",
    intro:
      "実際のシフトの作業時間を、この条件と比べます。テンプレートの各区間に、シフト開始からの秒数を入れてください。ファイルはこのブラウザのタブの中だけで使います。",
    template: "空の計測テンプレートをダウンロード",
    import: "実測シフトのJSONを読み込む",
    reading: "計測値を読み込み中…",
    unchanged: "現在の条件は変わっていません。",
    observed: (site, batches, workers, trays, pieces) =>
      `${site} · 観測したバッチ${batches}件 · 作業者${workers}人、1バッチの天板${trays}枚、天板1枚に${pieces}個。提案値は、これらの数とオーブンとラックの容量も設定します。`,
    different:
      "現在の実行は、人員、天板数、容量のどれかが異なります。完了時刻の誤差には、この設定の違いも含まれます。",
    finishCaption:
      "シフト開始からのバッチの完了時刻: 観測値と現在のシミュレーション",
    finishColumns: {
      batch: "バッチ",
      observed: "観測",
      simulated: "シミュレーション",
      error: "誤差",
    },
    batchMismatch: (current, observed) =>
      `現在の実行は${current}バッチ、観測は${observed}バッチです。完了時刻を比べる前に、数を合わせてください。`,
    operationCaption: "作業時間: 観測値と現在の条件",
    operationColumns: {
      operation: "作業",
      observed: "観測の中央値（範囲）",
      current: "現在",
      suggested: "提案",
    },
    method:
      "提案値は、観測した中央値をモデルの分単位の作業項目に丸めた値です。オーブンの区間は、それぞれ1回だけ焼成の中央値に数えます。作業者の移動、待ち、品質の結果は別に確認してください。1回のシフトでは、実際の作業を検証できません。",
    procedureOwns:
      "この共有の手順は、ステップの時間を自分で持っています。計測値を確認してから、ワークフローで作業を編集し、手順の新しい版を保存してください。",
    stage: "提案値を下書きに入れる",
    review:
      "条件で下書きを確認してから、「変更を適用」を選んでシフトを計算し直してください。",
    unfinished: "未完了",
    amount: (value, seconds) => `${value}${seconds ? "秒" : "分"}`,
    operation: {
      stage: "生地の準備",
      portion: "計量・分割",
      loadSeconds: "オーブンに入れる",
      bake: "焼成",
      unloadSeconds: "オーブンから出す",
      cool: "型のまま冷却",
      demould: "型から外す",
      finishCooling: "包装前の冷却",
      pack: "包装",
    },
  },
});

type Props = Readonly<{
  run: Run;
  sourceKind: "sample" | "procedure";
  stage(settings: Settings): void;
}>;

type ImportState =
  | Readonly<{ kind: "empty" }>
  | Readonly<{ kind: "reading" }>
  | Readonly<{ kind: "invalid"; message: string }>
  | Readonly<{ kind: "ready"; shift: MeasuredShift }>;

export class MeasuredShiftImport extends React.Component<
  Props,
  Readonly<{ imported: ImportState }>
> {
  state = { imported: { kind: "empty" } as ImportState };

  private async importFile(
    event: React.ChangeEvent<HTMLInputElement>,
  ): Promise<void> {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (file === undefined) return;
    if (file.size > MAX_MEASUREMENT_BYTES) {
      this.setState({
        imported: {
          kind: "invalid",
          message: MESSAGES[portalLanguage()].tooLarge,
        },
      });
      return;
    }
    this.setState({ imported: { kind: "reading" } });
    try {
      const result = parseMeasuredShift(await file.text());
      this.setState({
        imported:
          result.kind === "valid"
            ? { kind: "ready", shift: result.shift }
            : { kind: "invalid", message: result.message },
      });
    } catch {
      this.setState({
        imported: {
          kind: "invalid",
          message: MESSAGES[portalLanguage()].unreadable,
        },
      });
    }
  }

  private stage(): void {
    const imported = this.state.imported;
    if (imported.kind !== "ready" || this.props.sourceKind !== "sample") return;
    const recommendation = recommendMeasuredSettings(
      this.props.run.settings,
      imported.shift,
    );
    if (recommendation.kind === "valid")
      this.props.stage(recommendation.settings);
  }

  render(): React.ReactNode {
    const text = MESSAGES[portalLanguage()];
    const imported = this.state.imported;
    const recommendation =
      imported.kind === "ready"
        ? recommendMeasuredSettings(this.props.run.settings, imported.shift)
        : null;
    return (
      <section
        className="workflow-scenario-panel workflow-measured-shift"
        aria-labelledby="workflow-measured-title"
      >
        <h2 id="workflow-measured-title">{text.title}</h2>
        <p>{text.intro}</p>
        <button type="button" onClick={downloadTemplate}>
          {text.template}
        </button>
        <label htmlFor="workflow-measured-file">{text.import}</label>
        <input
          id="workflow-measured-file"
          type="file"
          accept=".json,application/json"
          onChange={this.importFile.bind(this)}
        />
        {imported.kind === "reading" && <p role="status">{text.reading}</p>}
        {imported.kind === "invalid" && (
          <p role="alert">
            {imported.message} {text.unchanged}
          </p>
        )}
        {imported.kind === "ready" && recommendation !== null && (
          <div aria-live="polite">
            <p>
              {text.observed(
                imported.shift.site,
                imported.shift.batches.length,
                imported.shift.workerIds.length,
                imported.shift.batches[0].trayCount,
                imported.shift.piecesPerTray,
              )}
            </p>
            {!matchesRecordedSetup(this.props.run, imported.shift) && (
              <p>{text.different}</p>
            )}
            {this.props.run.batches.length === imported.shift.batches.length ? (
              <table>
                <caption>{text.finishCaption}</caption>
                <thead>
                  <tr>
                    <th scope="col">{text.finishColumns.batch}</th>
                    <th scope="col">{text.finishColumns.observed}</th>
                    <th scope="col">{text.finishColumns.simulated}</th>
                    <th scope="col">{text.finishColumns.error}</th>
                  </tr>
                </thead>
                <tbody>
                  {imported.shift.batches.map(
                    renderFinishComparison.bind(null, this.props.run),
                  )}
                </tbody>
              </table>
            ) : (
              <p>
                {text.batchMismatch(
                  this.props.run.batches.length,
                  imported.shift.batches.length,
                )}
              </p>
            )}
            <table>
              <caption>{text.operationCaption}</caption>
              <thead>
                <tr>
                  <th scope="col">{text.operationColumns.operation}</th>
                  <th scope="col">{text.operationColumns.observed}</th>
                  <th scope="col">{text.operationColumns.current}</th>
                  <th scope="col">{text.operationColumns.suggested}</th>
                </tr>
              </thead>
              <tbody>
                {recommendation.values.map(
                  renderMeasuredValue.bind(null, this.props.run.settings),
                )}
              </tbody>
            </table>
            <p>{text.method}</p>
            {recommendation.kind === "unsupported" ? (
              <p role="alert">{recommendation.message}</p>
            ) : this.props.sourceKind === "procedure" ? (
              <p>{text.procedureOwns}</p>
            ) : (
              <button
                type="button"
                className="primary-button"
                onClick={this.stage.bind(this)}
              >
                {text.stage}
              </button>
            )}
            <p>{text.review}</p>
          </div>
        )}
      </section>
    );
  }
}

function renderMeasuredValue(
  settings: Settings,
  value: MeasuredValue,
): React.ReactNode {
  const text = MESSAGES[portalLanguage()];
  const seconds =
    value.field === "loadSeconds" || value.field === "unloadSeconds";
  return (
    <tr key={value.field}>
      <th scope="row">{text.operation[value.field]}</th>
      <td>
        {formatObserved(value.field, value.observedSeconds)} (
        {formatObserved(value.field, value.minimumSeconds)}–
        {formatObserved(value.field, value.maximumSeconds)})
      </td>
      <td>{text.amount(settings[value.field], seconds)}</td>
      <td>{text.amount(value.recommended, seconds)}</td>
    </tr>
  );
}

function formatObserved(
  field: MeasuredValue["field"],
  seconds: number,
): string {
  const amount = MESSAGES[portalLanguage()].amount;
  if (field === "loadSeconds" || field === "unloadSeconds")
    return amount(Number(seconds.toFixed(1)), true);
  return amount(Number((seconds / 60).toFixed(1)), false);
}

function renderFinishComparison(
  run: Run,
  batch: MeasuredShift["batches"][number],
): React.ReactNode {
  const simulated = run.completions.find(matchesBatch.bind(null, batch.id));
  const observed = batch.intervals.pack.end;
  return (
    <tr key={batch.id}>
      <th scope="row">{batch.id}</th>
      <td>{elapsed(observed)}</td>
      <td>
        {simulated === undefined
          ? MESSAGES[portalLanguage()].unfinished
          : elapsed(simulated.time)}
      </td>
      <td>
        {simulated === undefined
          ? "—"
          : signedDuration(simulated.time - observed)}
      </td>
    </tr>
  );
}

function matchesBatch(
  id: string,
  completion: Run["completions"][number],
): boolean {
  return completion.batch === id;
}

function elapsed(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function signedDuration(seconds: number): string {
  return `${seconds >= 0 ? "+" : "−"}${elapsed(Math.abs(seconds))}`;
}

function matchesRecordedSetup(run: Run, shift: MeasuredShift): boolean {
  const settings = run.settings;
  return (
    settings.batchCount === shift.batches.length &&
    settings.workerCount === shift.workerIds.length &&
    settings.traysPerBatch === shift.batches[0].trayCount &&
    settings.piecesPerTray === shift.piecesPerTray &&
    settings.ovenTrays === shift.ovenTrays &&
    settings.rackTrays === shift.rackTrays
  );
}

function downloadTemplate(): void {
  const blank = { start: null, end: null };
  const template = {
    kind: "bakery-measured-shift",
    schemaVersion: 2,
    shiftId: "",
    site: "",
    startTime: "",
    measurementMethod: "",
    evidenceRef: "",
    ovenId: "",
    mouldId: "",
    recipeRevision: "",
    emptyTrayMassKg: null,
    filledTrayMassKg: null,
    portionMassGrams: null,
    workerIds: [],
    ovenTrays: null,
    rackTrays: null,
    piecesPerTray: null,
    batches: [
      {
        id: "A",
        trayCount: null,
        intervals: {
          stage: blank,
          portion: blank,
          load: blank,
          bake: blank,
          unload: blank,
          cool: blank,
          demould: blank,
          finishCooling: blank,
          pack: blank,
        },
      },
    ],
  };
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(template, null, 2)], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = "bakery-measured-shift.json";
  link.click();
  URL.revokeObjectURL(url);
}
