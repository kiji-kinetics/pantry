/**
 * Opens an answer that the exit check stopped (Plan 27C), from the link that a
 * Slack thread holds or from the pending list. The person reads the answer and
 * decides. Allow sends that one answer, and Deny drops it.
 */
import React from "react";
import {
  parseHeldOutputView,
  type AgentPermissionDecision,
  type HeldEffectAction,
  type HeldOutputView,
} from "@kiji-kinetics/control-api";
import { CAPABILITY_TEXTS } from "@kiji-kinetics/control-api/texts/capabilities";
import {
  ControlApiError,
  controlMutation,
  controlRead,
} from "@kiji-kinetics/control/portal/control-client";
import { heldOutputPath } from "@kiji-kinetics/control/portal/control-paths";
import { AGENT_NAME } from "@kiji-kinetics/ui/agent-name";
import { PermissionRequestDialog, PantryMark } from "@kiji-kinetics/ui/index";
import {
  PERMISSION_DECISION_MESSAGES,
  workspaceParty,
} from "@kiji-kinetics/area-organisation-contract/ui/features/access/agent-permission-request";
import { useLanguage } from "@kiji-kinetics/ui/language";
import { ACCESS_MESSAGES, type AccessMessages } from "./access-messages";

type Words = AccessMessages["held"];

type Props = Readonly<{
  organisationId: string;
  requestId: string;
  workspaceName: string;
  onClose: () => void;
  onDecided: () => unknown;
}>;

type Load =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "ready"; view: HeldOutputView }>
  | Readonly<{ kind: "failed"; message: string }>;

export function HeldOutputPrompt(props: Props): React.ReactNode {
  const { organisationId, requestId } = props;
  const language = useLanguage();
  const messages = ACCESS_MESSAGES[language];
  const words = messages.held;
  const decisions = PERMISSION_DECISION_MESSAGES[language];
  const [load, setLoad] = React.useState<Load>({ kind: "loading" });
  const [pending, setPending] = React.useState<AgentPermissionDecision | null>(
    null,
  );
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    let current = true;
    void readView(words, organisationId, requestId).then((next) => {
      if (current) setLoad(next);
    });
    return () => {
      current = false;
    };
  }, [words, organisationId, requestId]);

  const decide = async (
    decision: AgentPermissionDecision,
  ): Promise<boolean> => {
    setPending(decision);
    setError(null);
    try {
      await controlMutation(
        `${heldOutputPath(organisationId, requestId)}/decision`,
        "POST",
        { decision },
      );
      setLoad(await readView(words, organisationId, requestId));
      await props.onDecided();
      return true;
    } catch (caught) {
      setError(decisionError(words, caught));
      return false;
    } finally {
      setPending(null);
    }
  };

  if (load.kind === "loading") return null;
  const party = {
    requester: { name: AGENT_NAME, icon: <PantryMark /> },
    target: workspaceParty(props.workspaceName),
  };
  if (load.kind === "failed")
    return (
      <PermissionRequestDialog
        open
        onClose={props.onClose}
        {...party}
        title={words.unavailable}
        subtitle={load.message}
        listHeading=""
        items={[]}
        selectedIds={[]}
        onSelectionChange={ignoreSelection}
        decision={closeOnly(decisions.close, words.askReviewer, props.onClose)}
        footnote={null}
        signedInAs={null}
      />
    );
  const view = load.view;
  const destination =
    view.destination === null
      ? messages.slackThreadInSentence
      : `#${view.destination}`;
  const item =
    view.answer === null
      ? {
          id: "effect",
          // The server words the capability's name (`CAPABILITY_TEXTS`).
          label:
            view.effect === null
              ? words.oneStep
              : CAPABILITY_TEXTS.in(language, view.effect),
          description:
            view.action !== null
              ? actionText(view.action)
              : view.covers === "request"
                ? words.coversRequest
                : words.coversStep,
          required: true,
        }
      : {
          id: "answer",
          label: words.theAnswer,
          description: view.answer,
          required: true,
        };
  return (
    <PermissionRequestDialog
      open
      layout="compact"
      onClose={props.onClose}
      {...party}
      title={
        view.answer === null
          ? words.wantsStep(AGENT_NAME)
          : words.wantsPost(AGENT_NAME, destination)
      }
      subtitle={whyText(words, view)}
      listHeading={item.label}
      items={[item]}
      selectedIds={[item.id]}
      onSelectionChange={ignoreSelection}
      decision={
        view.status === "pending"
          ? {
              kind: "grant",
              allowLabel: view.answer === null ? words.allow : words.send,
              denyLabel: view.answer === null ? words.deny : words.doNotSend,
              pending,
              error,
              onAllow: () => decide("allow"),
              onDeny: () => void decide("deny"),
            }
          : view.status === "expired"
            ? closeOnly(decisions.close, statusText(words, view), props.onClose)
            : {
                kind: "result",
                tone: view.status,
                title:
                  view.status === "allowed"
                    ? decisions.requestAllowed
                    : decisions.requestDenied,
                message: statusText(words, view),
                pending: null,
                error: null,
                primary: { label: decisions.close, onSelect: props.onClose },
                secondary: null,
              }
      }
      footnote={
        view.answer !== null
          ? words.footnote.answer
          : view.reason === "outside_written"
            ? words.footnote.outsideWritten
            : view.covers === "request"
              ? words.footnote.request
              : words.footnote.step
      }
      signedInAs={null}
    />
  );
}

function closeOnly(closeLabel: string, message: string, onClose: () => void) {
  return {
    kind: "explain" as const,
    message,
    pending: null,
    error: null,
    primary: { label: closeLabel, onSelect: onClose },
    secondary: null,
  };
}

/** The exact step, as Pantry wrote it from the tool's values. */
function actionText(action: HeldEffectAction): string {
  const values = action.details
    .map((detail) => `${detail.name}: ${detail.value}`)
    .join("\n");
  return values === "" ? action.operation : `${action.operation}\n${values}`;
}

function whyText(words: Words, view: HeldOutputView): string {
  if (view.reason === "outside_written") return words.why.outside_written;
  return words.why[view.source];
}

function statusText(words: Words, view: HeldOutputView): string {
  switch (view.status) {
    case "allowed":
      // A Portal chat's turn has ended; the agent does the step when asked.
      if (view.conversationId === null) return words.status.allowedContinues;
      return view.covers === "request"
        ? words.status.allowedRequest
        : words.status.allowedStep;
    case "denied":
      return words.status.denied;
    case "expired":
      return words.status.expired;
    case "pending":
      return "";
  }
}

async function readView(
  words: Words,
  organisationId: string,
  requestId: string,
): Promise<Load> {
  try {
    const view = parseHeldOutputView(
      await controlRead(heldOutputPath(organisationId, requestId)),
    );
    return view === null
      ? { kind: "failed", message: words.unreadable }
      : { kind: "ready", view };
  } catch {
    return { kind: "failed", message: words.notFound };
  }
}

function decisionError(words: Words, caught: unknown): string {
  return caught instanceof ControlApiError && caught.message.length > 0
    ? caught.message
    : words.notRecorded;
}

function ignoreSelection(): void {}
