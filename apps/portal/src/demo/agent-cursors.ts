import type {
  CollaborationAgentAction,
  CollaborationAgentActivity,
  CollaborationAgentColorKey,
} from "@kiji-kinetics/collaboration";

import { MENU_AGENT, PURCHASING, SOUS_CHEF } from "./agents";

export const AGENT_STEP_MS = 3_200;

const AGENTS: readonly Readonly<{
  sessionId: string;
  displayName: string;
  colorKey: CollaborationAgentColorKey;
}>[] = [
  {
    sessionId: "session_demo_sous_chef",
    displayName: SOUS_CHEF.displayName,
    colorKey: "violet",
  },
  {
    sessionId: "session_demo_menu_agent",
    displayName: MENU_AGENT.displayName,
    colorKey: "gold",
  },
  {
    sessionId: "session_demo_purchasing",
    displayName: PURCHASING.displayName,
    colorKey: "teal",
  },
];

export function agentsAt(
  targets: readonly (readonly string[])[],
  action?: (target: string, agent: number) => CollaborationAgentAction,
  now = Date.now(),
): CollaborationAgentActivity[] {
  const step = Math.floor(now / AGENT_STEP_MS);
  return AGENTS.flatMap((agent, n) => {
    const list = targets[n] ?? [];
    const target = list[(step + n) % Math.max(list.length, 1)];
    if (target === undefined) return [];
    const activity = {
      agent,
      operationId: `operation_demo_${n}_${step}`,
      target,
    };
    return [
      action === undefined
        ? activity
        : { ...activity, action: action(target, n) },
    ];
  });
}
