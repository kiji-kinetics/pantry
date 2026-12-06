import type {
  CollaborationAgentAction,
  CollaborationAgentActivity,
  CollaborationAgentColorKey,
} from "@kiji-kinetics/collaboration";

import { MENU_AGENT, PURCHASING, SOUS_CHEF } from "./agents";

/*
 * The agents at work in the shared documents of the demo: the Costs sheet and
 * the menu boards. Each agent shows at a real cell or element and goes to its
 * next one every few seconds, as an agent that works through a list. No cursor
 * travels between targets (Plan 40C), and no edit lands: the demo shows the
 * work, and the shop stays as it is.
 */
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

/**
 * Each agent at its target of this step. `targets[n]` lists the targets of
 * agent n, in the order of its work; an agent with none does not show.
 */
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
