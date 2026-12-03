import type React from "react";
import { assertNever } from "@kiji-kinetics/std";
import type { HostView } from "@kiji-kinetics/production-simulation/execution-entry";
import type { ApplianceTaskRisk } from "@kiji-kinetics/production-simulation/recipes/bakery/appliance-execution";
import { ProductionActivityTrace } from "./production-activity-trace";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

const MESSAGES = defineMessages({
  en: {
    title: "Production overview",
    select:
      "Select a task to see its prerequisites, resource claims and accepted timeline.",
    recovery:
      "A transfer failed. Save this run to preserve its equipment state. Physical recovery is required before the affected equipment can be reused.",
    status: {
      "awaiting-inspection":
        "Action needed: record the inspection below. Rejected product follows the disposal and cleanup steps. Later batches keep their own material and equipment records.",
      paused:
        "Production is paused. Save a shared copy to continue from another browser, or resume this run.",
      completed:
        "Production is complete. Review the output quantities and save the completed run to the workspace.",
      blocked:
        "Production cannot advance. Select a waiting task to inspect the missing material, occupied position or unavailable equipment. Save before closing.",
      "stopped-at-limit":
        "The run reached its execution limit. Save the run and review unfinished tasks before preparing another shift.",
      ready: "The bakery shift is ready.",
      "pause-requested":
        "Production is stopping at a safe simulation boundary. Wait for the pause before saving.",
      advancing:
        "Production is advancing. Shared equipment queues are expected. Pause before saving or leaving this run.",
    },
  },
  ja: {
    title: "製造の概要",
    select:
      "作業を選ぶと、その前提条件、使用する設備、確定したタイムラインを表示します。",
    recovery:
      "移送に失敗しました。設備の状態を残すために、この実行を保存してください。対象の設備を再び使う前に、現場での復旧が必要です。",
    status: {
      "awaiting-inspection":
        "対応が必要です: 下で検品の結果を記録してください。不合格の商品は廃棄と片付けの手順に進みます。後のバッチは、それぞれの材料と設備の記録を保ちます。",
      paused:
        "製造は一時停止中です。別のブラウザで続けるには共有コピーを保存してください。または、この実行を再開してください。",
      completed:
        "製造が完了しました。出来高を確認して、完了した実行をワークスペースに保存してください。",
      blocked:
        "製造を進められません。待っている作業を選んで、不足している材料、ふさがっている場所、使えない設備を確認してください。閉じる前に保存してください。",
      "stopped-at-limit":
        "実行が上限に達しました。次のシフトを準備する前に、実行を保存して未完了の作業を確認してください。",
      ready: "ベーカリーのシフトの準備ができました。",
      "pause-requested":
        "製造はシミュレーションの安全な区切りで止まるところです。保存する前に一時停止を待ってください。",
      advancing:
        "製造が進んでいます。共有の設備には待ち行列ができます。保存する前やこの実行を離れる前に、一時停止してください。",
    },
  },
});

type Props = Readonly<{
  view: HostView;
  select(task: string): void;
  reviewRecovery(): void;
  atRisk?: ReadonlyMap<string, ApplianceTaskRisk>;
}>;

/** These are projections of the accepted run. They never decide dispatch. */
export function ProductionOverview({
  view,
  select,
  reviewRecovery,
  atRisk,
}: Props): React.ReactNode {
  const messages = useMessages(MESSAGES);
  return (
    <section aria-label={messages.title}>
      <h3>{messages.title}</h3>
      <p role="status">{nextAction(view)}</p>
      <ProductionActivityTrace
        view={view}
        select={select}
        reviewRecovery={reviewRecovery}
        {...(atRisk !== undefined ? { atRisk } : {})}
      />
      <p>{messages.select}</p>
    </section>
  );
}
function nextAction(view: HostView): string {
  const messages = MESSAGES[portalLanguage()];
  if (view.recoveries.length > 0) return messages.recovery;
  const kind = view.status.kind;
  switch (kind) {
    case "awaiting-inspection":
    case "paused":
    case "completed":
    case "blocked":
    case "stopped-at-limit":
    case "ready":
    case "pause-requested":
    case "advancing":
      return messages.status[kind];
    case "awaiting-execution":
      return messages.status.advancing;
    default:
      return assertNever(kind);
  }
}
