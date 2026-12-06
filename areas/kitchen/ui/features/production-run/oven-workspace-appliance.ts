import type {
  CompiledScenario,
  HostView,
  ObservationView,
} from "@kiji-kinetics/production-simulation";
import type { ApplianceTaskRisk } from "@kiji-kinetics/production-simulation/recipes/bakery/appliance-execution";
import type { OvenRunSource } from "@kiji-kinetics/production-simulation/runs/oven-run-file";
import { factoryStationsForScenario, isPieScenario } from "./factory-places";
import {
  synchronizeCobotTransfers,
  synchronizeMorningShiftAppliances,
  type ApplianceFaultRecord,
  type SynchronizedApplianceState,
  type SynchronizedCobotTransferState,
} from "./morning-shift-appliances";

export type FactoryStations = NonNullable<
  ReturnType<typeof factoryStationsForScenario>
>;
import { ovenText } from "./oven-messages";
import { sourceScenario, type LivePhysics } from "./oven-workspace-physics";
import {
  applianceBindingsFromLogistics,
  espressoVariantForScenario,
  runPortalApplianceReport,
  type ApplianceReportState,
} from "./recipe-appliance-report";

export type OvenApplianceReportHost = Readonly<{
  isMounted(): boolean;
  getSource(): OvenRunSource;
  getReport(): ApplianceReportState;
  setReport(report: ApplianceReportState): void;
}>;

/** Runs background MuJoCo appliance checks after a run completes. */
export class OvenApplianceReportController {
  private abort: { aborted: boolean } | null = null;
  private runKey: string | null = null;
  private readonly host: OvenApplianceReportHost;

  constructor(host: OvenApplianceReportHost) {
    this.host = host;
  }

  cancel(resetState = true): void {
    if (this.abort !== null) {
      this.abort.aborted = true;
      this.abort = null;
    }
    this.runKey = null;
    if (
      resetState &&
      this.host.isMounted() &&
      this.host.getReport().kind !== "idle"
    ) {
      this.host.setReport({ kind: "idle" });
    }
  }

  start(view: HostView, force = false): void {
    if (!this.host.isMounted() || view.status.kind !== "completed") return;
    if (view.logistics.kind !== "available") {
      this.host.setReport({ kind: "not-applicable" });
      return;
    }
    const key = `${view.time}/${view.controlRevision}/${view.events}`;
    if (!force && this.runKey === key) return;
    const scenario = sourceScenario(this.host.getSource());
    const { scheduledTasks, bindings } = applianceBindingsFromLogistics(
      scenario,
      view.logistics,
      espressoVariantForScenario(scenario),
    );
    if (bindings.length === 0) {
      this.runKey = key;
      this.host.setReport({ kind: "not-applicable" });
      return;
    }
    if (this.abort !== null) {
      this.abort.aborted = true;
    }
    const signal = { aborted: false };
    this.abort = signal;
    this.runKey = key;
    const partialRisks = new Map<string, ApplianceTaskRisk>();
    this.host.setReport({
      kind: "running",
      completed: 0,
      total: bindings.length,
      partialRisks: new Map(),
    });
    void runPortalApplianceReport({
      runId: scenario.id,
      bindings,
      scheduledTasks,
      signal,
      onProgress: (completed, total, _record, risk) => {
        if (!this.host.isMounted() || signal.aborted) return;
        if (risk !== null) partialRisks.set(risk.taskId, risk);
        if (completed === total || completed % 4 === 0 || risk !== null) {
          this.host.setReport({
            kind: "running",
            completed,
            total,
            partialRisks: new Map(partialRisks),
          });
        }
      },
    }).then(
      (result) => {
        if (!this.host.isMounted() || signal.aborted) return;
        this.abort = null;
        this.host.setReport({
          kind: "ready",
          report: result.report,
          atRisk: result.atRisk,
        });
      },
      (error: unknown) => {
        if (!this.host.isMounted() || signal.aborted) return;
        this.abort = null;
        this.host.setReport({
          kind: "failed",
          message:
            error instanceof Error
              ? error.message
              : ovenText().applianceCheckFailed,
        });
      },
    );
  }
}

export function activeApplianceAtRisk(
  report: ApplianceReportState,
): ReadonlyMap<string, ApplianceTaskRisk> | undefined {
  if (report.kind === "ready") return report.atRisk;
  if (report.kind === "running" && report.partialRisks.size > 0) {
    return report.partialRisks;
  }
  return undefined;
}

export function projectShiftTelemetry(
  scenario: CompiledScenario,
  display: HostView | ObservationView | undefined,
  physics: LivePhysics,
  applianceFaults: Readonly<Record<string, ApplianceFaultRecord>>,
  stations: FactoryStations | null,
): Readonly<{
  appliances: readonly SynchronizedApplianceState[] | null;
  cobotTransfers: readonly SynchronizedCobotTransferState[] | null;
}> {
  const pieRoute = scenario.id !== "bakery-shift" && isPieScenario(scenario);
  const rawAppliances =
    (scenario.id === "bakery-shift" || pieRoute) && display !== undefined
      ? synchronizeMorningShiftAppliances(
          scenario,
          display.logistics,
          display.time,
          applianceFaults,
        )
      : null;
  const appliances =
    rawAppliances !== null && pieRoute && stations !== null
      ? rawAppliances.filter((a) => stations.some((s) => s.id === a.stationId))
      : rawAppliances;
  const cobotTransfers =
    scenario.id === "bakery-shift" && display !== undefined
      ? synchronizeCobotTransfers(
          physics.kind === "observing" ? physics.cells : [],
          display.logistics,
          scenario,
          display.time,
          applianceFaults,
        )
      : null;
  return { appliances, cobotTransfers };
}
