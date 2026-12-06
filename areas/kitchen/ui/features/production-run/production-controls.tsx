import type React from "react";
import type {
  ArrivalView,
  DrainStatus,
  HostView,
} from "@kiji-kinetics/production-simulation";
import { assertNever } from "@kiji-kinetics/std";
import { seconds } from "./oven-logistics";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

const MESSAGES = defineMessages({
  en: {
    label: "Arrival and drain controls",
    title: "Arrivals and drain",
    note: "Pause to review arrival closure. Closing a source stops future arrivals at the next committed tick. Existing orders and tray returns continue when you resume.",
    source: (id: string, kind: string, next: number) =>
      `${id}: ${kind}; ${next} arrivals admitted.`,
    kind: { open: "open", closed: "closed" } as Readonly<
      Record<string, string>
    >,
    keep: "Keep all admitted orders. Stop future orders from this source, then resume to drain the factory.",
    close: (id: string) => `Confirm close ${id}`,
    drained: (at: string) =>
      `Factory drained at ${at} seconds. No open arrivals, unfinished orders, or bound trays remain.`,
    draining: (sources: number, instances: number, trays: number) =>
      `${sources} open arrival sources, ${instances} unfinished instances, and ${trays} bound or moving trays remain.`,
    blocked: (tasks: string) =>
      `Drain is blocked by ${tasks}. Inspect these tasks before continuing.`,
  },
  ja: {
    label: "到着と払い出しの操作",
    title: "到着と払い出し",
    note: "一時停止してから、到着を締め切るか確認してください。締め切ると、次の確定時刻から新しい到着が止まります。受け付けた注文と天板の返却は、再開すると続きます。",
    source: (id, kind, next) => `${id}: ${kind}。${next}件の到着を受付済み。`,
    kind: { open: "受付中", closed: "締め切り済み" },
    keep: "受け付けた注文はすべて残します。この元からの新しい注文を止めてから再開すると、厨房の作業を払い出せます。",
    close: (id) => `${id}の締め切りを確定`,
    drained: (at) =>
      `${at}秒で払い出しが終わりました。受付中の到着、未完了の注文、使用中の天板はありません。`,
    draining: (sources, instances, trays) =>
      `受付中の到着元${sources}件、未完了のインスタンス${instances}件、使用中または移動中の天板${trays}枚が残っています。`,
    blocked: (tasks) =>
      `${tasks}のため払い出しが止まっています。続ける前に、これらの作業を確認してください。`,
  },
});

type Props = Readonly<{
  view: HostView;
  enabled: boolean;
  closeArrivals(source: string): void;
}>;
export function ProductionControls(props: Props): React.ReactNode {
  if (props.view.production.kind === "unavailable") return null;
  const messages = MESSAGES[portalLanguage()];
  return (
    <section aria-label={messages.label}>
      <h3>{messages.title}</h3>
      <p>{drainDescription(props.view.production.drain)}</p>
      <p>{messages.note}</p>
      <ul>
        {props.view.production.arrivals.map(arrivalRow.bind(null, props))}
      </ul>
    </section>
  );
}
function arrivalRow(props: Props, source: ArrivalView): React.ReactNode {
  const messages = MESSAGES[portalLanguage()];
  return (
    <li key={source.id} data-arrival-source={source.id}>
      {messages.source(
        source.id,
        messages.kind[source.kind] ?? source.kind,
        source.next,
      )}
      {source.kind === "open" && (
        <>
          <p>{messages.keep}</p>
          <button
            disabled={!props.enabled}
            onClick={props.closeArrivals.bind(null, source.id)}
          >
            {messages.close(source.id)}
          </button>
        </>
      )}
    </li>
  );
}
function drainDescription(drain: DrainStatus): string {
  const messages = MESSAGES[portalLanguage()];
  switch (drain.kind) {
    case "drained":
      return messages.drained(seconds(drain.at));
    case "draining":
      return messages.draining(
        drain.openSources.length,
        drain.openInstances.length,
        drain.boundCarriers.length,
      );
    case "blocked":
      return messages.blocked(drain.tasks.join(", "));
    default:
      return assertNever(drain);
  }
}
