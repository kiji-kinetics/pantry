import React from "react";

import { PROCEDURE_PICKER, ScenarioPicker } from "../scenario-picker";
import type { WorkflowSimulatorActions } from "../simulator-actions";
import type { ScenarioView, SimulatorConnection } from "../simulator-state";
import type { Run } from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-types";
import { DockHeader } from "./shared";
import { AnalyticsImportTrigger } from "./analytics-import-drawer";
import { ScenarioSweepTrigger } from "./scenario-sweep-drawer";
import { MeasuredShiftImport } from "./measured-shift-import";
import { assertNever } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

const MESSAGES = defineMessages({
  en: {
    scenarios: "Scenarios",
    procedure: "Workspace procedure",
    loadHint:
      "Load a sample to enable saving. This replaces your local settings.",
    loadSample: "Load workspace sample",
    askAdmin: "Ask an admin to create a workspace sample.",
    shared: "Shared scenarios",
    sharedHint: "Save and share shift settings with your workspace.",
    adminsOnly: "Only workspace admins can save scenarios.",
    name: "Scenario name",
    note: "Timing note",
    noteHint: "Which timings were measured or estimated?",
    save: "Save scenario",
    localSample: "Local sample · Unsaved",
    source: "Procedure source",
    loaded: "Loaded procedure",
    useSample: "Use local sample",
    preparing: "Preparing shared scenario…",
  },
  ja: {
    scenarios: "シナリオ",
    procedure: "ワークスペースの手順",
    loadHint:
      "サンプルを読み込むと保存できます。このブラウザの設定は置き換わります。",
    loadSample: "ワークスペースのサンプルを読み込む",
    askAdmin: "ワークスペースのサンプルは管理者に作成を依頼してください。",
    shared: "共有シナリオ",
    sharedHint: "シフトの設定を保存して、ワークスペースで共有します。",
    adminsOnly: "シナリオを保存できるのはワークスペースの管理者だけです。",
    name: "シナリオ名",
    note: "時間のメモ",
    noteHint: "どの時間を測定し、どの時間を見積もりましたか？",
    save: "シナリオを保存",
    localSample: "このブラウザのサンプル · 未保存",
    source: "手順の出どころ",
    loaded: "読み込んだ手順",
    useSample: "このブラウザのサンプルを使う",
    preparing: "共有シナリオを準備中…",
  },
});

type ScenarioState = Pick<
  ScenarioView,
  "shift" | "procedureLoad" | "copyName" | "copyNote"
>;

type ScenarioActions = Pick<
  WorkflowSimulatorActions,
  | "closeDock"
  | "createSample"
  | "loadProcedureId"
  | "loadScenarioId"
  | "saveScenario"
  | "changeCopyName"
  | "changeCopyNote"
  | "useSample"
>;

type Props = Readonly<{
  connection: SimulatorConnection;
  state: ScenarioState;
  actions: ScenarioActions;
  open: boolean;
  /** The run that real shift data is compared with. */
  run: Run;
  stageMeasuredSettings: WorkflowSimulatorActions["stageMeasuredSettings"];
  onVerifyInBrowser?: () => void;
}>;

export function ScenariosDock(props: Props): React.ReactNode {
  const messages = useMessages(MESSAGES);
  return (
    <section
      id="workflow-dock-scenarios"
      className="workflow-dock workflow-dock-left workflow-scenarios-dock"
      hidden={!props.open}
      aria-label={messages.scenarios}
    >
      <DockHeader
        id="workflow-heading-Scenarios"
        label={messages.scenarios}
        onClose={props.actions.closeDock}
      />
      <div className="workflow-advanced">
        <WorkspaceProcedurePanel {...props} />
        <SharedScenariosPanel {...props} />
        <p role="status" className="workflow-copy-status">
          {scenarioStatusText(props.state)}
        </p>
        <ProcedureSource {...props} />
        <AnalyticsImportTrigger
          connection={props.connection}
          onVerifyInBrowser={props.onVerifyInBrowser}
        />
        <ScenarioSweepTrigger connection={props.connection} />
        <MeasuredShiftImport
          run={props.run}
          sourceKind={props.state.shift.kind}
          stage={props.stageMeasuredSettings}
        />
      </div>
    </section>
  );
}

function WorkspaceProcedurePanel(props: Props): React.ReactNode {
  const messages = useMessages(MESSAGES);
  if (props.connection.kind !== "workspace") {
    return null;
  }

  const busy = props.state.procedureLoad.kind === "loading";
  return (
    <section className="workflow-scenario-panel">
      <h2>{messages.procedure}</h2>
      {props.connection.canManage ? (
        <>
          <p>{messages.loadHint}</p>
          <button
            type="button"
            onClick={props.actions.createSample}
            disabled={busy}
          >
            {messages.loadSample}
          </button>
        </>
      ) : (
        <p>{messages.askAdmin}</p>
      )}
      <ScenarioPicker
        key={props.connection.organisationId}
        kind={PROCEDURE_PICKER}
        organisationId={props.connection.organisationId}
        busy={busy}
        onLoad={props.actions.loadProcedureId}
      />
    </section>
  );
}

function SharedScenariosPanel(props: Props): React.ReactNode {
  const messages = useMessages(MESSAGES);
  if (props.connection.kind !== "workspace") {
    return null;
  }

  const busy = props.state.procedureLoad.kind === "loading";
  return (
    <section className="workflow-scenario-panel">
      <h2>{messages.shared}</h2>
      <p>{messages.sharedHint}</p>
      <ScenarioPicker
        key={props.connection.organisationId}
        organisationId={props.connection.organisationId}
        busy={busy}
        onLoad={props.actions.loadScenarioId}
      />
      <SaveScenarioForm {...props} />
    </section>
  );
}

function SaveScenarioForm(props: Props): React.ReactNode {
  const messages = useMessages(MESSAGES);
  if (props.connection.kind === "workspace" && !props.connection.canManage) {
    return <p>{messages.adminsOnly}</p>;
  }
  if (
    props.connection.kind !== "workspace" ||
    props.state.shift.kind !== "procedure" ||
    !props.connection.canManage
  ) {
    return null;
  }

  const busy = props.state.procedureLoad.kind === "loading";
  return (
    <form
      className="workflow-operation-editor"
      onSubmit={props.actions.saveScenario}
    >
      <label htmlFor="workflow-copy-name">{messages.name}</label>
      <input
        id="workflow-copy-name"
        name="copyName"
        required
        maxLength={80}
        value={props.state.copyName}
        onChange={props.actions.changeCopyName}
        disabled={busy}
      />
      <label htmlFor="workflow-copy-note">{messages.note}</label>
      <textarea
        id="workflow-copy-note"
        name="copyNote"
        required
        maxLength={2000}
        rows={3}
        value={props.state.copyNote}
        onChange={props.actions.changeCopyNote}
        disabled={busy}
        aria-describedby="workflow-copy-help"
      />
      <p id="workflow-copy-help">{messages.noteHint}</p>
      <button type="submit" disabled={busy}>
        {messages.save}
      </button>
    </form>
  );
}

function ProcedureSource(props: Props): React.ReactNode {
  const messages = useMessages(MESSAGES);
  if (props.state.shift.kind !== "procedure") {
    return <p className="workflow-scenario-source">{messages.localSample}</p>;
  }

  return (
    <section className="workflow-scenario-panel" aria-label={messages.source}>
      <h2>{messages.loaded}</h2>
      <button
        onClick={props.actions.useSample}
        disabled={props.state.procedureLoad.kind === "loading"}
      >
        {messages.useSample}
      </button>
    </section>
  );
}

function scenarioStatusText(state: ScenarioState): string {
  switch (state.procedureLoad.kind) {
    case "loading":
      return MESSAGES[portalLanguage()].preparing;
    case "failed":
      return state.procedureLoad.message;
    case "idle":
      return "";
    default:
      return assertNever(
        state.procedureLoad,
        "Unexpected workflow scenario state",
      );
  }
}
