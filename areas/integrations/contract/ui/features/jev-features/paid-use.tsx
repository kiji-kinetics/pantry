import React from "react";
import type {
  JevAllowance,
  JevFeaturesView,
} from "@kiji-kinetics/control-api/portal/jev-features";
import { intlLocale, type Language } from "@kiji-kinetics/std/language";
import { Switch } from "@kiji-kinetics/ui/toggle-switch";
import { changeJevPaidUse, jevFeatureErrorMessage } from "./api";
import { JevFacts, type JevFact } from "./facts";
import { JEV_MESSAGES, jevSwitchState, type JevMessages } from "./messages";

/**
 * Paid Jev use above the free use, and the prompt at 80 % and 100 % of the
 * free use (Plan 88 section 4), for Settings › Jev. Settings › Billing shares
 * the money formats and the id of the section.
 */

/** The id of the Paid use section; `#jev-paid-use` opens it. */
export const JEV_PAID_USE_ID = "jev-paid-use";

const PROMPT_SHARE = 0.8;

export function resetDate(allowance: JevAllowance, language: Language): string {
  const deviceLocale =
    typeof navigator === "undefined" ? undefined : navigator.language;
  return new Date(allowance.resetsAt).toLocaleDateString(
    intlLocale(language, deviceLocale),
    { day: "numeric", month: "long", timeZone: "UTC" },
  );
}

export function microDollars(microusd: number): string {
  return "$" + (microusd / 1_000_000).toFixed(2);
}

export function cents(minor: number): string {
  return "$" + (minor / 100).toFixed(2);
}

/** The prompt shows at 80 % of the free use while paid use is off. */
function promptDue(view: JevFeaturesView): boolean {
  const { allowance } = view;
  if (allowance === null || view.paidUse.enabled) return false;
  if (allowance.reached) return true;
  return (
    allowance.limitMicrousd > 0 &&
    allowance.usedMicrousd / allowance.limitMicrousd >= PROMPT_SHARE
  );
}

/**
 * "$5" or "5.00" to US cents, or null when it is not a valid limit. The
 * highest limit comes from the Organisation's plan.
 */
function parseLimit(text: string, highestMinor: number): number | null {
  const match = /^\s*\$?\s*(\d{1,4})(?:\.(\d{1,2}))?\s*$/.exec(text);
  if (match === null) return null;
  const minor =
    Number(match[1]) * 100 + Number((match[2] ?? "0").padEnd(2, "0"));
  return minor >= 1 && minor <= highestMinor ? minor : null;
}

/**
 * One line at 80 % or 100 % of the free use. The owner gets "Turn on paid
 * use"; another member is told to ask the owner.
 */
export function JevUsePrompt(props: {
  readonly view: JevFeaturesView;
  readonly isOwner: boolean;
  /** Moves the owner to the Paid use switch. */
  readonly onTurnOn: () => void;
  readonly language: Language;
}): React.ReactNode {
  const { view } = props;
  if (!promptDue(view) || view.allowance === null) return null;
  const messages = JEV_MESSAGES[props.language];
  return (
    <p className="jev-prompt" role="status">
      <span>
        {messages.usePrompt(
          view.allowance.reached,
          resetDate(view.allowance, props.language),
        )}
        {props.isOwner ? null : messages.askOwner}
      </span>
      {props.isOwner ? (
        <button type="button" className="secondary" onClick={props.onTurnOn}>
          {messages.turnOnPaidUse}
        </button>
      ) : null}
    </p>
  );
}

/** The stop at the spending limit, while paid use is on. */
function SpendingLimitReached(props: {
  readonly view: JevFeaturesView;
  readonly language: Language;
}): React.ReactNode {
  const { paidUse, allowance } = props.view;
  if (!paidUse.limitReached) return null;
  return (
    <p className="jev-warning" role="status">
      {JEV_MESSAGES[props.language].limitReached(
        allowance === null ? null : resetDate(allowance, props.language),
      )}
    </p>
  );
}

/**
 * Settings › Jev › Paid use. The owner turns it on or off and sets the
 * monthly spending limit; other members see the state.
 */
export function PaidUseSection(props: {
  readonly organisationId: string;
  readonly view: JevFeaturesView;
  readonly isOwner: boolean;
  readonly onView: (view: JevFeaturesView) => void;
  readonly switchRef: React.Ref<HTMLDivElement>;
  readonly language: Language;
}): React.ReactNode {
  const { view, isOwner } = props;
  const { paidUse } = view;
  const messages = JEV_MESSAGES[props.language];
  const [limit, setLimit] = React.useState(
    (paidUse.spendingLimitMinor / 100).toFixed(2),
  );
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [saved, setSaved] = React.useState(false);

  React.useEffect(() => {
    setLimit((paidUse.spendingLimitMinor / 100).toFixed(2));
  }, [paidUse.spendingLimitMinor]);

  const send = async (enabled: boolean): Promise<void> => {
    const spendingLimitMinor = parseLimit(
      limit,
      paidUse.highestSpendingLimitMinor,
    );
    setSaved(false);
    if (spendingLimitMinor === null) {
      setError(messages.limitHint(cents(paidUse.highestSpendingLimitMinor)));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      props.onView(
        await changeJevPaidUse(props.organisationId, {
          enabled,
          spendingLimitMinor,
        }),
      );
      setSaved(true);
    } catch (caught) {
      setError(jevFeatureErrorMessage(caught, props.language));
    } finally {
      setBusy(false);
    }
  };

  // A person can always turn paid use off; turning it on needs the price.
  const switchDisabled = !isOwner || (!paidUse.enabled && !paidUse.priced);
  const limitChanged =
    parseLimit(limit, paidUse.highestSpendingLimitMinor) !==
    paidUse.spendingLimitMinor;

  return (
    <section
      id={JEV_PAID_USE_ID}
      className="jev-paid-use"
      aria-labelledby="jev-paid-use-title"
      tabIndex={-1}
    >
      <div className="jev-row-head">
        <h3 id="jev-paid-use-title" className="jev-row-title">
          {messages.paidUse}
        </h3>
        <span className="jev-row-state" aria-hidden="true">
          {jevSwitchState(messages, busy, paidUse.enabled)}
        </span>
        <div ref={props.switchRef} className="jev-paid-use-switch">
          <Switch
            checked={paidUse.enabled}
            onCheckedChange={(enabled) => void send(enabled)}
            busy={busy}
            disabled={switchDisabled}
            aria-labelledby="jev-paid-use-title"
            aria-describedby="jev-paid-use-description"
          />
        </div>
      </div>
      <p id="jev-paid-use-description" className="jev-row-description">
        {messages.paidUseDescription}
      </p>
      <JevFacts
        label={messages.paidUse}
        rows={paidUseFacts(view, isOwner, messages)}
      />
      {paidUse.priced ? null : (
        // Not a fault: paid use waits for billing, as Settings › Billing says.
        <p className="jev-muted" role="status">
          {messages.notPriced}
        </p>
      )}
      <SpendingLimitReached view={view} language={props.language} />
      {isOwner ? (
        <form
          className="jev-limit"
          onSubmit={(event) => {
            event.preventDefault();
            void send(paidUse.enabled);
          }}
        >
          <label htmlFor="jev-spending-limit">{messages.monthlyLimit}</label>
          <span className="jev-limit-field">
            <span aria-hidden="true">$</span>
            <input
              id="jev-spending-limit"
              inputMode="decimal"
              autoComplete="off"
              value={limit}
              disabled={busy}
              aria-describedby="jev-spending-limit-hint"
              onChange={(event) => {
                setLimit(event.target.value);
                setSaved(false);
              }}
            />
          </span>
          <button
            type="submit"
            className="secondary"
            disabled={busy || !limitChanged}
          >
            {messages.save}
          </button>
          <span id="jev-spending-limit-hint" className="jev-muted">
            {messages.limitStop(cents(paidUse.highestSpendingLimitMinor))}
          </span>
        </form>
      ) : null}
      {isOwner ? null : (
        <p className="jev-muted">{messages.ownerOnlyPaidUse}</p>
      )}
      {error === null ? null : (
        <p className="jev-error" role="alert">
          {error}
        </p>
      )}
      {saved && error === null ? (
        <p className="jev-muted" role="status">
          {messages.saved}
        </p>
      ) : null}
    </section>
  );
}

/** The price, the way to pay, and the month's spend and limit when they apply. */
function paidUseFacts(
  view: JevFeaturesView,
  isOwner: boolean,
  messages: JevMessages,
): readonly JevFact[] {
  const { paidUse } = view;
  return [
    [messages.price, messages.priceValue],
    [
      messages.howYouPay,
      paidUse.priced ? messages.payByInvoice : messages.payNotStarted,
    ],
    ...(paidUse.enabled
      ? [
          [
            messages.spentThisMonth,
            messages.spentOf(
              cents(paidUse.spentMinor),
              cents(paidUse.spendingLimitMinor),
            ),
          ] as const,
        ]
      : []),
    ...(isOwner
      ? []
      : [[messages.monthlyLimit, cents(paidUse.spendingLimitMinor)] as const]),
  ];
}
