import React from "react";

import { RunComparison } from "../results";
import type { Run } from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-types";
import type { WorkflowSimulatorActions } from "../simulator-actions";
import type { ComparisonView } from "../simulator-state";
import { DockHeader, SegmentedControl } from "./shared";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";

const MESSAGES = defineMessages({
  en: {
    comparison: "Comparison",
    compareShifts: "Compare shifts",
    shiftMode: "Shift mode",
    normal: "Replay normal shift",
    outage: "Compare oven outage",
  },
  ja: {
    comparison: "比較",
    compareShifts: "シフトを比較",
    shiftMode: "シフトの種類",
    normal: "通常のシフトを再生",
    outage: "オーブン停止と比較",
  },
});

type Props = Readonly<{
  run: Run;
  open: boolean;
  state: ComparisonView;
  actions: Pick<
    WorkflowSimulatorActions,
    | "closeDock"
    | "compareOutage"
    | "chooseVariant"
    | "pinBaseline"
    | "inspectInterval"
  >;
}>;

export function ComparisonDock(props: Props): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const language = useLanguage();
  return (
    <section
      id="workflow-dock-comparison"
      className="workflow-dock workflow-dock-right workflow-comparison"
      hidden={!props.open}
      aria-label={messages.comparison}
    >
      <DockHeader
        id="workflow-heading-Compare-shifts"
        label={messages.compareShifts}
        onClose={props.actions.closeDock}
      />
      <SegmentedControl
        ariaLabel={messages.shiftMode}
        role="group"
        value={props.run.variant}
        options={[
          {
            value: "normal",
            label: messages.normal,
            onSelect: props.actions.chooseVariant.bind(null, "normal"),
          },
          {
            value: "outage",
            label: messages.outage,
            onSelect: props.actions.compareOutage,
          },
        ]}
      />
      <RunComparison
        language={language}
        run={props.run}
        baseline={props.state.baseline}
        hasDraft={props.state.assumptionDraft.size > 0}
        onPinBaseline={props.actions.pinBaseline}
        onInspect={props.actions.inspectInterval}
      />
    </section>
  );
}
