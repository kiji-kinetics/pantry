import type { PersistentCell } from "@kiji-kinetics/bakery-model/bakery-physics";
import type { BakeryProductionReview } from "@kiji-kinetics/bakery-model/bakery-surface";
import type {
  CompiledScenario,
  HostView,
  InspectionView,
  ObservationView,
  TaskView,
} from "@kiji-kinetics/production-simulation";
import type { ApplianceTaskRisk } from "@kiji-kinetics/production-simulation/recipes/bakery/appliance-execution";
import { teaStrainTiming } from "@kiji-kinetics/production-simulation/recipes/bakery/tea-process";
import type { OvenRunSource } from "@kiji-kinetics/production-simulation/runs/oven-run-file";
import { physicsEvidenceVisible } from "@kiji-kinetics/production-simulation/runs/physics-evidence";
import { assertNever } from "@kiji-kinetics/std";
import { Select } from "@kiji-kinetics/ui/select";
import React from "react";
import { financierStation } from "./factory-places";
import type {
  MorningShiftApplianceCode,
  SynchronizedApplianceState,
  SynchronizedCobotTransferState,
} from "./morning-shift-appliances";
import { SelectedOvenTask, seconds } from "./oven-logistics";
import { ovenText } from "./oven-messages";
import { OvenPhysicsView } from "./oven-physics-view";
import {
  sourceCells,
  sourceScenario,
  type Inspection,
  type Panel,
} from "./oven-workspace-physics";
import { productionControlDescription } from "./persistent-production-surface";
import type { RunSession } from "./run-session";
import { StationDetails, WaitExplanationView } from "./wait-explanation-view";

function cellChoice(
  cell: PersistentCell,
): Readonly<{ value: string; label: string }> {
  return { value: cell.cellId, label: cell.cellId };
}

function cellOption(cell: PersistentCell): React.ReactNode {
  return (
    <Select.Item key={cell.cellId} value={cell.cellId}>
      {cell.cellId}
    </Select.Item>
  );
}

function inspectionTitle(task: string): string {
  const separator = task.lastIndexOf("/");
  if (separator < 0) return task;
  const instance = task.slice(0, separator);
  const step = task.slice(separator + 1);
  if (step === "inspect-strained-tea") {
    const milk = instance.startsWith("milk-tea-batches#");
    const sequence = Number(instance.slice(instance.lastIndexOf("#") + 1));
    return ovenText().teaReview(milk, sequence + 1);
  }
  const title = instance
    .replace("#0", "")
    .replace("load-", "Load ")
    .toUpperCase();
  switch (step) {
    case "inspect-bake":
      return ovenText().bakeInspection(title);
    case "release-for-packing":
      return ovenText().packingRelease(title);
    default:
      return `${title} · ${step.replaceAll("-", " ")}`;
  }
}

export function ChatProposalSection(
  props: Readonly<{
    review: BakeryProductionReview;
    onConfirm(): void;
    onDiscard(): void;
  }>,
): React.ReactNode {
  const text = ovenText();
  const { review } = props;
  return (
    <section
      aria-label={text.chatControl}
      data-chat-proposal-kind={review.control.kind}
      data-chat-proposal-digest={review.digest}
    >
      <h3>{text.chatProposal}</h3>
      <p>{productionControlDescription(review.control)}</p>
      <p>
        {text.chatTarget(review.target.runId, review.target.controlRevision)}
      </p>
      <button data-chat-proposal-action="confirm" onClick={props.onConfirm}>
        {text.confirmChat}
      </button>
      <button data-chat-proposal-action="discard" onClick={props.onDiscard}>
        {text.discardChat}
      </button>
    </section>
  );
}

function TeaTimingNotice(
  props: Readonly<{
    task: string;
    session: RunSession;
    source: OvenRunSource;
  }>,
): React.ReactNode {
  const { task, session, source } = props;
  if (!task.endsWith("/inspect-strained-tea")) return null;
  if (
    session.kind !== "settled" &&
    session.kind !== "commanding" &&
    session.kind !== "running" &&
    session.kind !== "saving"
  ) {
    return null;
  }
  const scenario = sourceScenario(source);
  if (
    scenario.id !== "ginger-black-tea" &&
    scenario.id !== "ginger-milk-tea" &&
    scenario.id !== "mixed-tea" &&
    scenario.id !== "bakery-shift"
  ) {
    return null;
  }
  const timing = teaStrainTiming(scenario, session.view.resourceHistory, task);
  const text = ovenText();
  const disposition = task.startsWith("milk-tea-batches#")
    ? text.milkDisposition
    : text.teaDisposition;
  switch (timing.kind) {
    case "unavailable":
      return <p>{text.strainUnavailable}</p>;
    case "on-time":
      return <p>{text.strainOnTime(disposition)}</p>;
    case "late":
      return (
        <p role="status">{text.strainLate(timing.lateSeconds, disposition)}</p>
      );
    default:
      return assertNever(timing);
  }
}

export function OvenInspectionsSection(
  props: Readonly<{
    view: HostView;
    session: RunSession;
    source: OvenRunSource;
    inspectionNote: string;
    onChangeNote(event: React.ChangeEvent<HTMLTextAreaElement>): void;
    onRecord(item: InspectionView, outcome: "accept" | "reject"): void;
  }>,
): React.ReactNode {
  const { view, session, source, inspectionNote } = props;
  if (view.inspections.length === 0) return null;
  const text = ovenText();
  const noteEmpty = inspectionNote.trim() === "";
  return (
    <section aria-label={text.inspections}>
      <h3>{text.inspections}</h3>
      <label>
        {text.inspectionNote}
        <textarea
          aria-label={text.inspectionNote}
          value={inspectionNote}
          maxLength={1000}
          onChange={props.onChangeNote}
        />
      </label>
      <ul>
        {view.inspections.map((item) => (
          <li
            key={item.task}
            data-inspection-task={item.task}
            data-inspection-state={item.kind}
          >
            <strong>{inspectionTitle(item.task)}</strong>
            <TeaTimingNotice
              task={item.task}
              session={session}
              source={source}
            />
            {item.kind === "recorded" ? (
              <p>
                {text.outcome[item.outcome]}: {item.note}
              </p>
            ) : (
              <div>
                <p>{text.held}</p>
                <button
                  disabled={session.kind !== "settled" || noteEmpty}
                  onClick={() => props.onRecord(item, "accept")}
                >
                  {text.accept}
                </button>
                <button
                  disabled={session.kind !== "settled" || noteEmpty}
                  onClick={() => props.onRecord(item, "reject")}
                >
                  {text.reject}
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function OvenInspectorPanel(
  props: Readonly<{
    panel: Panel | null;
    live: boolean;
    hasPhysics: boolean;
    source: OvenRunSource;
    scenario: CompiledScenario;
    session: RunSession;
    view: HostView;
    display: HostView | ObservationView;
    review: BakeryProductionReview | null;
    selectedCell: string | null;
    selectedTask: string | null;
    selected: TaskView | undefined;
    activeAtRisk: ReadonlyMap<string, ApplianceTaskRisk> | undefined;
    appliances: readonly SynchronizedApplianceState[] | null;
    cobotTransfers: readonly SynchronizedCobotTransferState[] | null;
    inspection: Inspection;
    inspectionCell: string;
    inspectionSeconds: string;
    inspectionNote: string;
    onConfirmAgent(): void;
    onDiscardAgent(): void;
    onSelectTask(task: string): void;
    onInjectFault(appliance: MorningShiftApplianceCode): void;
    onRestoreCheckpoint(appliance: MorningShiftApplianceCode): void;
    onProposeChatRecovery(appliance: MorningShiftApplianceCode): void;
    onChangeInspectionNote(event: React.ChangeEvent<HTMLTextAreaElement>): void;
    onRecordInspection(
      item: InspectionView,
      outcome: "accept" | "reject",
    ): void;
    onInspectPhysics(): void;
    onChooseInspectionCell(cell: string | null): void;
    onSetInspectionSeconds(event: React.ChangeEvent<HTMLInputElement>): void;
    onInspectCellPhysics(): void;
    onClosePhysicsInspection(): void;
  }>,
): React.ReactNode {
  const {
    panel,
    live,
    hasPhysics,
    source,
    scenario,
    session,
    view,
    display,
    review,
    selectedCell,
    selectedTask,
    selected,
    activeAtRisk,
    appliances,
    cobotTransfers,
    inspection,
    inspectionCell,
    inspectionSeconds,
    inspectionNote,
  } = props;
  const text = ovenText();
  const cells = sourceCells(source);
  return (
    <div hidden={panel !== "inspector"}>
      {panel === "inspector" && review !== null && (
        <ChatProposalSection
          review={review}
          onConfirm={props.onConfirmAgent}
          onDiscard={props.onDiscardAgent}
        />
      )}
      {selectedCell !== null &&
        financierStation(selectedCell, scenario) === null && (
          <h4>{selectedCell}</h4>
        )}
      {selectedCell !== null && display.logistics.kind === "available" && (
        <StationDetails
          id={selectedCell}
          scenario={scenario}
          view={display.logistics}
          appliances={appliances}
          cobotTransfers={cobotTransfers}
          select={props.onSelectTask}
          injectFault={props.onInjectFault}
          restoreCheckpoint={props.onRestoreCheckpoint}
          proposeChatRecovery={props.onProposeChatRecovery}
        />
      )}
      {selected === undefined ? (
        <p>{text.selectWork}</p>
      ) : (
        <SelectedOvenTask
          task={selected}
          risk={activeAtRisk?.get(selected.id)}
        />
      )}
      {selected?.kind === "waiting" &&
        display.logistics.kind === "available" && (
          <WaitExplanationView
            scenario={scenario}
            view={display.logistics}
            task={selected.id}
            select={props.onSelectTask}
          />
        )}
      {live && panel === "inspector" && (
        <OvenInspectionsSection
          view={view}
          session={session}
          source={source}
          inspectionNote={inspectionNote}
          onChangeNote={props.onChangeInspectionNote}
          onRecord={props.onRecordInspection}
        />
      )}
      {hasPhysics && physicsEvidenceVisible() && (
        <details className="factory-physics-details">
          <summary>Physics details</summary>
          <button
            disabled={
              !live || session.kind !== "settled" || selectedTask === null
            }
            onClick={props.onInspectPhysics}
          >
            Inspect selected physics
          </button>
          <label>
            Cell to inspect
            <Select.Root
              items={cells.map(cellChoice)}
              value={inspectionCell}
              onValueChange={props.onChooseInspectionCell}
            >
              <Select.Trigger aria-label="Cell to inspect">
                <Select.Value />
              </Select.Trigger>
              <Select.Popup>{cells.map(cellOption)}</Select.Popup>
            </Select.Root>
          </label>
          <label>
            Cell recording at or before simulation seconds
            <input
              aria-label="Cell recording seconds"
              type="number"
              min={0}
              max={view.time / 1_000_000}
              step="0.002"
              placeholder={seconds(view.time)}
              value={inspectionSeconds}
              onChange={props.onSetInspectionSeconds}
            />
          </label>
          <button
            disabled={!live || session.kind !== "settled"}
            onClick={props.onInspectCellPhysics}
          >
            Inspect cell recording
          </button>
          {inspection.kind === "loading" && (
            <p role="status">Reading accepted samples…</p>
          )}
          {inspection.kind === "unavailable" && (
            <p role="status">{inspection.message}</p>
          )}
          {inspection.kind === "ready" && (
            <button onClick={props.onClosePhysicsInspection}>
              Close physics inspection
            </button>
          )}
          {inspection.kind === "ready" && (
            <OvenPhysicsView
              kind="inspection"
              key={`${inspection.playback.purpose}/${inspection.playback.at}`}
              playback={inspection.playback}
              select={props.onSelectTask}
            />
          )}
        </details>
      )}
    </div>
  );
}
