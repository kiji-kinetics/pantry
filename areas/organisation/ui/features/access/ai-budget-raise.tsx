import React from "react";
import {
  PermissionRequestDialog,
  PantryMark,
  type PermissionRequestDecision,
  type PermissionRequestItem,
} from "@kiji-kinetics/ui/index";
import type { AiBudgetLimits, AiBudgetView } from "@kiji-kinetics/control-api/portal/ai-budget";
import { workspaceParty } from "@kiji-kinetics/area-organisation-contract/ui/features/access/agent-permission-request";
import { AGENT_NAME } from "@kiji-kinetics/ui/agent-name";
import type { AccessRouteTransport } from "@kiji-kinetics/control-api/portal/access-models";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { useLanguage } from "@kiji-kinetics/ui/language";
import { intlLocale, type Language } from "@kiji-kinetics/std/language";
import { ACCESS_MESSAGES, type AccessMessages } from "./access-messages";

type Props = Readonly<{
  organisationId: string;
  workspaceName: string;
  access: Pick<AccessRouteTransport, "readBudget" | "saveBudget">;
  onClose: () => void;
}>;

type Load =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "ready"; view: AiBudgetView }>
  | Readonly<{ kind: "saved"; limits: AiBudgetLimits }>
  | Readonly<{ kind: "failed"; message: string }>;

type Raise = Readonly<{
  id: keyof AiBudgetLimits;
  label: string;
  description: string;
  value: number;
}>;

/**
 * Opened from a Slack notice when a request stopped at an AI budget limit.
 * The owner or admin raises the limits in place; the new limits apply to
 * Slack threads and chats that start after the change.
 */
export function AiBudgetRaisePrompt(props: Props): React.ReactNode {
  const language = useLanguage();
  const messages = ACCESS_MESSAGES[language].raise;
  const [load, setLoad] = React.useState<Load>({ kind: "loading" });
  const [selected, setSelected] = React.useState<readonly string[] | null>(
    null,
  );
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    let current = true;
    props.access.readBudget(props.organisationId).then(
      (view) => current && setLoad({ kind: "ready", view }),
      (caught: unknown) =>
        current &&
        setLoad({
          kind: "failed",
          message:
            caught instanceof Error ? caught.message : messages.unavailable,
        }),
    );
    return () => {
      current = false;
    };
  }, [messages, props.access, props.organisationId]);

  if (load.kind === "loading") return null;
  const raises =
    load.kind === "ready" ? raisesFor(messages, language, load.view) : [];
  const chosen = selected ?? raises.map((raise) => raise.id);
  const items: PermissionRequestItem[] = raises.map((raise) => ({
    id: raise.id,
    label: raise.label,
    description: raise.description,
    required: false,
  }));
  const decision = decisionFor(
    messages,
    COMMON_MESSAGES[language].close,
    load,
    raises,
    pending,
    error,
    props.onClose,
    {
      raise: async (ids) => {
        if (load.kind !== "ready") return false;
        setPending(true);
        setError(null);
        const limits = raisedLimits(load.view.limits, raises, ids);
        try {
          await props.access.saveBudget(
            props.organisationId,
            load.view.revision,
            limits,
          );
          setLoad({ kind: "saved", limits });
          return true;
        } catch (caught) {
          setError(
            caught instanceof Error ? caught.message : messages.saveFailed,
          );
          return false;
        } finally {
          setPending(false);
        }
      },
    },
  );
  return (
    <PermissionRequestDialog
      open
      onClose={props.onClose}
      requester={{ name: AGENT_NAME, icon: <PantryMark /> }}
      target={workspaceParty(props.workspaceName)}
      title={messages.title}
      subtitle={messages.subtitle}
      listHeading={messages.listHeading}
      items={items}
      selectedIds={chosen}
      onSelectionChange={setSelected}
      decision={decision}
      footnote={messages.footnote}
      signedInAs={null}
    />
  );
}

function decisionFor(
  messages: AccessMessages["raise"],
  closeLabel: string,
  load: Exclude<Load, Readonly<{ kind: "loading" }>>,
  raises: readonly Raise[],
  pending: boolean,
  error: string | null,
  close: () => void,
  actions: Readonly<{ raise: (ids: readonly string[]) => Promise<boolean> }>,
): PermissionRequestDecision {
  const closeAction = { label: closeLabel, onSelect: close };
  const explain = (message: string): PermissionRequestDecision => ({
    kind: "explain",
    message,
    pending: null,
    error: null,
    primary: closeAction,
    secondary: null,
  });
  if (load.kind === "failed") return explain(load.message);
  if (load.kind === "saved") return explain(messages.raised);
  if (!load.view.canManage) return explain(messages.onlyOwner);
  if (raises.length === 0) return explain(messages.atMaximum);
  return {
    kind: "grant",
    allowLabel: messages.raise,
    denyLabel: messages.notNow,
    pending: pending ? "allow" : null,
    error,
    onAllow: actions.raise,
    onDeny: close,
  };
}

/** Each limit below its maximum, doubled up to that maximum. */
function raisesFor(
  messages: AccessMessages["raise"],
  language: Language,
  view: AiBudgetView,
): readonly Raise[] {
  const count = (value: number): string => formatCount(language, value);
  const duration = (ms: number): string => formatDuration(messages, ms);
  const raises: Raise[] = [];
  const next = (key: keyof AiBudgetLimits) =>
    Math.min(view.maximum[key], view.limits[key] * 2);
  if (view.limits.maxTokens < view.maximum.maxTokens)
    raises.push({
      id: "maxTokens",
      label: messages.tokens(
        count(view.limits.maxTokens),
        count(next("maxTokens")),
      ),
      description: messages.tokensDetail,
      value: next("maxTokens"),
    });
  if (view.limits.maxWallMs < view.maximum.maxWallMs)
    raises.push({
      id: "maxWallMs",
      label: messages.time(
        duration(view.limits.maxWallMs),
        duration(next("maxWallMs")),
      ),
      description: messages.timeDetail,
      value: Math.floor(next("maxWallMs") / 1000) * 1000,
    });
  if (view.limits.maxToolCalls < view.maximum.maxToolCalls)
    raises.push({
      id: "maxToolCalls",
      label: messages.toolCalls(
        count(view.limits.maxToolCalls),
        count(next("maxToolCalls")),
      ),
      description: messages.toolCallsDetail,
      value: next("maxToolCalls"),
    });
  return raises;
}

function raisedLimits(
  limits: AiBudgetLimits,
  raises: readonly Raise[],
  ids: readonly string[],
): AiBudgetLimits {
  const raised = { ...limits };
  for (const raise of raises)
    if (ids.includes(raise.id)) raised[raise.id] = raise.value;
  return raised;
}

/** English keeps its British grouping; Japanese takes its own. */
function formatCount(language: Language, value: number): string {
  return value.toLocaleString(
    language === "en" ? "en-GB" : intlLocale(language),
  );
}

function formatDuration(messages: AccessMessages["raise"], ms: number): string {
  const seconds = Math.round(ms / 1000);
  return seconds % 60 === 0
    ? messages.minutes(seconds / 60)
    : messages.seconds(seconds);
}
