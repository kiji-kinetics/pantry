import React from "react";
import { toast } from "sonner";
import {
  parseCommerceActionExecutionResponse,
  parseCommerceActionRecordResponse,
  type CommerceActionRecord,
} from "@kiji-kinetics/commerce-control-api/portal/commerce-actions";
import { ControlApiError, controlMutation, controlRead } from "@kiji-kinetics/control/portal/control-client";
import { signCommerceAction } from "../../portal-commerce-approval";
import { commerceActionStateLabel, commerceActionTitle } from "@kiji-kinetics/area-commerce-contract/ui/features/governed-actions/commerce";
import { commerceActionDetailSummary, renderCommerceActionChange } from "./commerce-action-status";
import { DecisionButtons } from "@kiji-kinetics/ui/index";
import { governedActionAllow, governedActionRefusal } from "@kiji-kinetics/area-commerce-contract/ui/features/governed-actions/decision-labels";
import { useLanguage } from "@kiji-kinetics/ui/language";
import { GOVERNED_ACTION_MESSAGES } from "./governed-action-messages";
import "./chat-commerce-action-card.css";

const ACTION_LINK = /[?&]commerceAction=([A-Za-z0-9_-]{1,128})/gu;

function linkedCommerceActions(text: string): readonly string[] {
  return [...new Set([...text.matchAll(ACTION_LINK)].map((match) => match[1] ?? ""))].filter(
    (nonce) => nonce.length > 0,
  );
}

export function withoutCommerceActionLinks(text: string): string {
  return text
    .replace(/\s*\[[^\]\n]*\]\([^)\s]*[?&]commerceAction=[A-Za-z0-9_-]{1,128}[^)\s]*\)\.?/gu, "")
    .replace(/\s*\(?<?https?:\/\/\S*[?&]commerceAction=[A-Za-z0-9_-]{1,128}\S*?>?\)?(?=\s|$)/gu, "")
    .replace(/\s*\(?\/portal\/\S*[?&]commerceAction=[A-Za-z0-9_-]{1,128}\S*?\)?(?=\s|$)/gu, "");
}

export function chatCommerceActionCards(
  text: string,
  organisationId: string,
  canManage: boolean,
): React.ReactNode {
  const nonces = linkedCommerceActions(text);
  if (nonces.length === 0) return null;
  return nonces.map((nonce) => <ChatCommerceActionCard
    key={nonce}
    organisationId={organisationId}
    nonce={nonce}
    canManage={canManage}
  />);
}

type CardState =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "missing" }>
  | Readonly<{ kind: "unavailable" }>
  | Readonly<{ kind: "ready"; action: CommerceActionRecord }>;

function actionPath(organisationId: string, nonce: string, step = ""): string {
  return `/v1/control/organisations/${encodeURIComponent(organisationId)}/commerce/actions/${encodeURIComponent(nonce)}${step}`;
}

function ChatCommerceActionCard(props: Readonly<{
  organisationId: string;
  nonce: string;
  canManage: boolean;
}>): React.ReactNode {
  const language = useLanguage();
  const messages = GOVERNED_ACTION_MESSAGES[language];
  const text = messages.chat;
  const [state, setState] = React.useState<CardState>({ kind: "loading" });
  const [busy, setBusy] = React.useState<"approve" | "reject" | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const read = React.useCallback(async (): Promise<CommerceActionRecord | null> => {
    try {
      const action = parseCommerceActionRecordResponse(await controlRead(actionPath(props.organisationId, props.nonce)));
      setState({ kind: "ready", action });
      return action;
    } catch (failure) {
      setState(failure instanceof ControlApiError && (failure.status === 403 || failure.status === 404)
        ? { kind: "missing" }
        : { kind: "unavailable" });
      return null;
    }
  }, [props.organisationId, props.nonce]);

  const apply = React.useCallback(async (): Promise<void> => {
    const raw = await controlMutation(
      actionPath(props.organisationId, props.nonce, "/execute"),
      "POST",
      {},
      undefined,
      `commerce-action-execute:${props.nonce}`,
    );
    const status = parseCommerceActionExecutionResponse(raw);
    await read();
    if (status.state === "confirmed") toast.success(text.live);
    else if (status.state === "failed") toast.error(text.failed);
    else toast.info(text.notConfirmed);
  }, [props.organisationId, props.nonce, read, text]);

  React.useEffect(() => void read(), [read]);

  if (state.kind === "loading") return <section className="chat-commerce-action" aria-busy="true" aria-label={text.proposedChange}>{text.loading}</section>;
  if (state.kind === "missing") return null;
  if (state.kind === "unavailable") return <section className="chat-commerce-action" aria-label={text.proposedChange}>
    <p className="chat-commerce-action-summary">{text.cannotRead}</p>
    <div className="chat-commerce-action-buttons">
      <button type="button" className="secondary-button" onClick={() => { setState({ kind: "loading" }); void read(); }}>{messages.tryAgain}</button>
    </div>
  </section>;
  const action = state.action;
  const waiting = action.state === "proposed" || action.state === "approval_requested";
  const signed = action.state === "signed";

  const approve = async (): Promise<void> => {
    setBusy("approve");
    setError(null);
    try {
      await signCommerceAction(props.organisationId, props.nonce);
      await apply();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : text.notApproved);
      await read();
    } finally {
      setBusy(null);
    }
  };

  const reject = async (): Promise<void> => {
    setBusy("reject");
    setError(null);
    try {
      await controlMutation(
        actionPath(props.organisationId, props.nonce, "/rejection"),
        "POST",
        { reason: "merchant_declined" },
        undefined,
        `commerce-action-rejection:${props.nonce}`,
      );
      toast.info(text.rejected);
      await read();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : text.notRejected);
    } finally {
      setBusy(null);
    }
  };

  const allow = governedActionAllow(language);
  return (
    <section
      className="chat-commerce-action"
      aria-label={commerceActionTitle(action.verb, language)}
    >
      <header>
        <h3>{commerceActionTitle(action.verb, language)}</h3>
        <span className={`action-state action-state-${action.state}`}>
          {commerceActionStateLabel(action.state, language)}
        </span>
      </header>
      <p className="chat-commerce-action-summary">
        {commerceActionDetailSummary(action.details, language)}
      </p>
      <div className="chat-commerce-action-change">
        {renderCommerceActionChange(action, language)}
      </div>
      {(waiting || signed) && !props.canManage ? (
        <p className="notice-text">{messages.ownerOrAdmin}</p>
      ) : null}
      {(waiting || signed) && props.canManage ? (
        <DecisionButtons
          className="chat-commerce-action-buttons"
          groupLabel={text.decideGroup}
          disabled={busy !== null}
          allow={{
            label:
              busy === "approve"
                ? text.applying
                : signed
                  ? allow.apply
                  : allow.approve,
            className: "primary-button",
            onSelect: signed ? applyNow : approve,
          }}
          refuse={
            waiting
              ? governedActionRefusal({
                  onSelect: reject,
                  className: "secondary-button",
                  language,
                })
              : null
          }
        />
      ) : null}
      {error === null ? null : (
        <p className="description-draft-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );

  async function applyNow(): Promise<void> {
    setBusy("approve");
    setError(null);
    try {
      await apply();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : text.notApplied);
    } finally {
      setBusy(null);
    }
  }
}
