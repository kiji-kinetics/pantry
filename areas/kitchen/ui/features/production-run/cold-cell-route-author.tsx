import { Select } from "@kiji-kinetics/ui/select";
import React from "react";
import {
  recurringColdCellScenario,
  type ColdCellComparison,
} from "@kiji-kinetics/production-simulation/recipes/recurring-cold-cell";
import { parseNativeCell } from "@kiji-kinetics/production-simulation/native/cell-adapter";
import {
  authoredId,
  type PhysicalCellDefinition,
} from "@kiji-kinetics/production-simulation";
import { isRecord } from "@kiji-kinetics/std";
import {
  parsePersistentCell,
  type PersistentRackCell,
} from "@kiji-kinetics/bakery-model/bakery-physics";
import { openExecutionWorker, type ExecutionWorker } from "./execution-client";
import type { OvenRunSource } from "@kiji-kinetics/production-simulation/runs/oven-run-file";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

type CaseId =
  | "balanced-baseline"
  | "balanced-hold"
  | "balanced-buffer"
  | "balanced-hold-buffer"
  | "stress-one-slot"
  | "stress-two-slots";

const CASES: readonly Readonly<{
  id: CaseId;
  comparison: ColdCellComparison;
}>[] = [
  {
    id: "balanced-baseline",
    comparison: { kind: "balanced", bufferSlots: 1, receivingHold: false },
  },
  {
    id: "balanced-hold",
    comparison: { kind: "balanced", bufferSlots: 1, receivingHold: true },
  },
  {
    id: "balanced-buffer",
    comparison: { kind: "balanced", bufferSlots: 2, receivingHold: false },
  },
  {
    id: "balanced-hold-buffer",
    comparison: { kind: "balanced", bufferSlots: 2, receivingHold: true },
  },
  {
    id: "stress-one-slot",
    comparison: { kind: "stress", bufferSlots: 1 },
  },
  {
    id: "stress-two-slots",
    comparison: { kind: "stress", bufferSlots: 2 },
  },
];

const MESSAGES = defineMessages({
  en: {
    cases: {
      "balanced-baseline": "Balanced · one buffer slot",
      "balanced-hold": "Balanced · one slot · receiving hold",
      "balanced-buffer": "Balanced · two buffer slots",
      "balanced-hold-buffer": "Balanced · two slots · receiving hold",
      "stress-one-slot": "Overload · one buffer slot",
      "stress-two-slots": "Overload · two buffer slots",
    } satisfies Record<CaseId, string>,
    preparing: "Preparing both retained cells…",
    cannotPrepare: (code: string) => `Cannot prepare the route: ${code}.`,
    notPrepared: "The route could not be prepared.",
    form: "Recurring two-cell route",
    heading: "Recurring two-cell logistics",
    orders:
      "24 orders, four reusable trays, two FR10 cells, and one baker. Separate transfers fill and empty the buffer. Unloading releases each tray for return.",
    arrivals:
      "Balanced cases admit an order every 360 seconds. Overload cases use 90 seconds. Compare buffer capacity within the same arrival and receiving-hold conditions.",
    comparison: "Logistics comparison",
    prepare: "Prepare two-cell route",
  },
  ja: {
    cases: {
      "balanced-baseline": "均衡 · バッファの枠1つ",
      "balanced-hold": "均衡 · 枠1つ · 受け側で保留",
      "balanced-buffer": "均衡 · バッファの枠2つ",
      "balanced-hold-buffer": "均衡 · 枠2つ · 受け側で保留",
      "stress-one-slot": "過負荷 · バッファの枠1つ",
      "stress-two-slots": "過負荷 · バッファの枠2つ",
    },
    preparing: "保持した2つのセルを準備中…",
    cannotPrepare: (code) => `経路を準備できません: ${code}。`,
    notPrepared: "経路を準備できませんでした。",
    form: "繰り返す2セルの経路",
    heading: "繰り返す2セルの物流",
    orders:
      "注文24件、繰り返し使う天板4枚、FR10 のセル2つ、ベーカー1人。別々の移動でバッファを満たし、空にします。取り出すと、各天板が返却に回ります。",
    arrivals:
      "均衡のケースでは、360秒ごとに注文を受け付けます。過負荷のケースでは90秒です。同じ到着と受け側の保留の条件で、バッファの容量を比べてください。",
    comparison: "物流の比較",
    prepare: "2セルの経路を準備",
  },
});

type CaseItem = Readonly<{ value: string; label: string }>;

function caseItems(): readonly CaseItem[] {
  const names = MESSAGES[portalLanguage()].cases;
  return CASES.map((entry) => ({ value: entry.id, label: names[entry.id] }));
}

async function prepareCell(
  worker: ExecutionWorker,
  id: string,
): Promise<PersistentRackCell> {
  const reply = await worker.request({
    kind: "define",
    cell: id,
    fixture: "rack",
    robot: "fairino-fr10",
  });
  const cell =
    isRecord(reply) && reply.kind === "defined"
      ? parsePersistentCell(reply.definition)
      : null;
  if (
    cell === null ||
    cell.fixture !== "persistent-rack/1" ||
    cell.cellId !== id
  )
    throw new Error("The retained build returned an invalid rack cell.");
  return cell;
}

function physicalCell(cell: PersistentRackCell): PhysicalCellDefinition {
  const parsed = parseNativeCell(cell);
  if (!parsed.ok) throw new Error(parsed.error);
  return {
    id: parsed.value.cellId,
    modelHash: parsed.value.modelHash,
    controllerSourceHash: parsed.value.controllerSourceHash,
    timestepMicroseconds: 2000,
    carrierSlots: 1,
    holdModel: authoredId("hold-model", "cold-cell-rest.1"),
  };
}

type Props = Readonly<{ prepared(source: OvenRunSource): void }>;
type State = Readonly<{ selected: string; preparing: boolean; notice: string }>;

/** Six existing engine inputs. The form adds no scheduling decisions. */
export class ColdCellRouteAuthor extends React.Component<Props, State> {
  state: State = {
    selected: "balanced-baseline",
    preparing: false,
    notice: "",
  };
  private mounted = false;
  componentDidMount(): void {
    this.mounted = true;
  }
  componentWillUnmount(): void {
    this.mounted = false;
  }
  private change(value: string | null): void {
    if (value === null) return;
    this.setState({ selected: value });
  }
  private async prepare(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (this.state.preparing) return;
    let selected = null;
    for (const entry of CASES)
      if (entry.id === this.state.selected) selected = entry;
    if (selected === null) return;
    const text = MESSAGES[portalLanguage()];
    this.setState({ preparing: true, notice: text.preparing });
    let worker: ExecutionWorker | null = null;
    try {
      const opened = await openExecutionWorker();
      if (!opened.ok) throw new Error(text.cannotPrepare(opened.error.code));
      worker = opened.value;
      const source = await prepareCell(worker, "source-cell");
      const receiving = await prepareCell(worker, "receiving-cell");
      const scenario = await recurringColdCellScenario(
        [physicalCell(source), physicalCell(receiving)],
        selected.comparison,
      );
      if (this.mounted) {
        // The form can stay open behind the recipe view: it is ready again.
        this.setState({ notice: "" });
        this.props.prepared({
          kind: "logistics",
          name: text.cases[selected.id],
          scenario,
          cells: [source, receiving],
        });
      }
    } catch (error) {
      if (this.mounted)
        this.setState({
          notice: error instanceof Error ? error.message : text.notPrepared,
        });
    } finally {
      worker?.terminate();
      if (this.mounted) this.setState({ preparing: false });
    }
  }
  render(): React.ReactNode {
    const text = MESSAGES[portalLanguage()];
    const items = caseItems();
    return (
      <form aria-label={text.form} onSubmit={this.prepare.bind(this)}>
        <h3>{text.heading}</h3>
        <p>{text.orders}</p>
        <p>{text.arrivals}</p>
        <label>
          {text.comparison}
          <Select.Root
            items={items}
            value={this.state.selected}
            onValueChange={this.change.bind(this)}
            disabled={this.state.preparing}
          >
            <Select.Trigger>
              <Select.Value />
            </Select.Trigger>
            <Select.Popup>{items.map(caseOption)}</Select.Popup>
          </Select.Root>
        </label>
        <button disabled={this.state.preparing}>{text.prepare}</button>
        <p role="status">{this.state.notice}</p>
      </form>
    );
  }
}

function caseOption(entry: CaseItem): React.ReactNode {
  return (
    <Select.Item key={entry.value} value={entry.value}>
      {entry.label}
    </Select.Item>
  );
}
