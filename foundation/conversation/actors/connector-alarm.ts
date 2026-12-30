import type { ChannelAlarmDue } from "./connector/channel-adapter";
import { nextConnectorCaseWorkAlarm } from "./connector-case-work";
import type { AlarmReconciler } from "@kiji-kinetics/actor-runtime/actors/lifecycle/actor-alarm";

export function connectorAlarmReconcilers(
  sql: SqlStorage,
  channels: readonly ChannelAlarmDue[],
  onCaseWorkRead?: (rowsRead: number) => void,
): readonly AlarmReconciler[] {
  return [
    {
      name: "case_work",
      nextDue: () => {
        const caseWork = nextConnectorCaseWorkAlarm(sql);
        onCaseWorkRead?.(caseWork.rowsRead);
        return caseWork.result;
      },
    },
    ...channels.flatMap((due) => due(sql)),
  ];
}
