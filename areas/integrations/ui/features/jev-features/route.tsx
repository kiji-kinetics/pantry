import React from "react";
import { useLocation } from "react-router";
import type {
  JevFeature,
  JevFeatureCommand,
  JevFeaturesView,
  JevRelatedCasesMode,
} from "@kiji-kinetics/control-api/portal/jev-features";
import type { Language } from "@kiji-kinetics/std/language";
import { Select } from "@kiji-kinetics/ui/index";
import { useLanguage } from "@kiji-kinetics/ui/language";
import { Switch } from "@kiji-kinetics/ui/toggle-switch";
import {
  changeJevFeature,
  jevFeatureErrorMessage,
  readJevFeatures,
} from "@kiji-kinetics/area-integrations-contract/ui/features/jev-features/api";
import {
  JEV_PAID_USE_ID,
  JevUsePrompt,
  PaidUseSection,
  microDollars,
  resetDate,
} from "@kiji-kinetics/area-integrations-contract/ui/features/jev-features/paid-use";
import {
  JevFacts,
  JevPageNotice,
  type JevFact,
} from "@kiji-kinetics/area-integrations-contract/ui/features/jev-features/facts";
import {
  JEV_MESSAGES,
  jevSwitchState,
  type JevMessages,
} from "@kiji-kinetics/area-integrations-contract/ui/features/jev-features/messages";
import "@kiji-kinetics/area-integrations-contract/ui/features/jev-features/styles.css";

/**
 * Settings › Jev (Plan 88 section 2): one switch for each Pantry feature that
 * sends data to TypeSafe Jev. Every member reads the switches; an admin
 * changes them.
 */
type LoadState =
  | Readonly<{ kind: "loading" }>
  // The page words the refusal when it renders, in the person's language.
  | Readonly<{ kind: "failed"; error: unknown }>
  | Readonly<{ kind: "ready"; view: JevFeaturesView }>;

type ChoosableMode = "metadata_only" | "shadow";

const CHOOSABLE_MODES: readonly ChoosableMode[] = ["metadata_only", "shadow"];

export function JevFeaturesRoute(props: {
  readonly organisationId: string;
  readonly canManage: boolean;
  /** Only the owner turns paid use on or off (Plan 88 section 4). */
  readonly isOwner: boolean;
  /** The Integrations page, where an Organisation keeps its own TypeSafe key. */
  readonly integrationsHref: string | null;
}): React.ReactNode {
  const { organisationId, canManage, isOwner } = props;
  const language = useLanguage();
  const messages = JEV_MESSAGES[language];
  const [load, setLoad] = React.useState<LoadState>({ kind: "loading" });
  const [pending, setPending] = React.useState<JevFeature | null>(null);
  const [errors, setErrors] = React.useState<
    Partial<Record<JevFeature, unknown>>
  >({});

  const reload = React.useCallback(async () => {
    setLoad({ kind: "loading" });
    try {
      setLoad({ kind: "ready", view: await readJevFeatures(organisationId) });
    } catch (error) {
      setLoad({ kind: "failed", error });
    }
  }, [organisationId]);

  React.useEffect(() => {
    void reload();
  }, [reload]);

  const paidUseSwitch = React.useRef<HTMLDivElement>(null);
  const focusPaidUse = React.useCallback(() => {
    const section = document.getElementById(JEV_PAID_USE_ID);
    section?.scrollIntoView({ block: "start", behavior: "smooth" });
    const control =
      paidUseSwitch.current?.querySelector<HTMLElement>('[role="switch"]');
    (control ?? section)?.focus({ preventScroll: true });
  }, []);

  // Settings › Billing links to `#jev-paid-use`.
  const { hash } = useLocation();
  const ready = load.kind === "ready";
  React.useEffect(() => {
    if (ready && hash === `#${JEV_PAID_USE_ID}`) focusPaidUse();
  }, [ready, hash, focusPaidUse]);

  const change = async (command: JevFeatureCommand): Promise<void> => {
    setPending(command.feature);
    setErrors((current) => ({ ...current, [command.feature]: undefined }));
    try {
      const view = await changeJevFeature(organisationId, command);
      setLoad({ kind: "ready", view });
    } catch (error) {
      setErrors((current) => ({
        ...current,
        [command.feature]: error,
      }));
    } finally {
      setPending(null);
    }
  };

  if (load.kind === "loading")
    return <JevPageNotice kind="status">{messages.loading}</JevPageNotice>;
  if (load.kind === "failed")
    return (
      <JevPageNotice kind="alert">
        {jevFeatureErrorMessage(load.error, language)}{" "}
        <button type="button" onClick={() => void reload()}>
          {messages.retry}
        </button>
      </JevPageNotice>
    );

  const { view } = load;
  const locked = !canManage;
  const rowProps = (feature: JevFeature) => ({
    busy: pending === feature,
    disabled: locked || (pending !== null && pending !== feature),
    error:
      errors[feature] === undefined
        ? null
        : jevFeatureErrorMessage(errors[feature], language),
  });

  return (
    <div className="jev-page">
      <section className="jev-funding" aria-label={messages.whoPays}>
        <FundingLine
          view={view}
          integrationsHref={props.integrationsHref}
          language={language}
        />
        <JevUsePrompt
          view={view}
          isOwner={isOwner}
          onTurnOn={focusPaidUse}
          language={language}
        />
      </section>
      {view.funding === "pantry_platform" ? (
        <PaidUseSection
          organisationId={organisationId}
          view={view}
          isOwner={isOwner}
          onView={(next) => setLoad({ kind: "ready", view: next })}
          switchRef={paidUseSwitch}
          language={language}
        />
      ) : null}
      {locked ? (
        <p className="jev-muted">{messages.adminOnlySwitches}</p>
      ) : null}
      <ul className="jev-list">
        <FeatureRow
          id="jev-mail-classification"
          feature="mail_classification"
          messages={messages}
          checked={view.mailClassification.enabled}
          onChange={(enabled) =>
            void change({ feature: "mail_classification", enabled })
          }
          {...rowProps("mail_classification")}
        >
          <MailboxList
            enabled={view.mailClassification.enabled}
            mailboxes={view.mailClassification.mailboxes}
            messages={messages}
          />
        </FeatureRow>
        <FeatureRow
          id="jev-related-cases"
          feature="related_cases"
          messages={messages}
          checked={view.relatedCases.enabled}
          onChange={(enabled) =>
            void change({ feature: "related_cases", enabled })
          }
          {...rowProps("related_cases")}
        >
          {view.relatedCases.enabled ? (
            <ModeChoice
              mode={view.relatedCases.mode}
              messages={messages}
              disabled={locked || pending !== null}
              onChange={(mode) =>
                void change({ feature: "related_cases", enabled: true, mode })
              }
            />
          ) : null}
        </FeatureRow>
        <FeatureRow
          id="jev-screen-relevance"
          feature="screen_relevance"
          messages={messages}
          checked={view.screenRelevance.enabled}
          onChange={(enabled) =>
            void change({ feature: "screen_relevance", enabled })
          }
          {...rowProps("screen_relevance")}
        />
      </ul>
    </div>
  );
}

function FundingLine(props: {
  readonly view: JevFeaturesView;
  readonly integrationsHref: string | null;
  readonly language: Language;
}): React.ReactNode {
  const { view, language } = props;
  const messages = JEV_MESSAGES[language];
  const typesafeHref =
    props.integrationsHref === null
      ? null
      : `${props.integrationsHref}?${new URLSearchParams({ integration: "typesafe" }).toString()}`;
  if (view.funding === "pantry_platform") {
    const { allowance } = view;
    return (
      <>
        <JevFacts
          label={messages.whoPays}
          rows={[
            [messages.paidBy, messages.kijiKey],
            ...(allowance === null ? [] : [allowanceFact(allowance, language)]),
            [messages.featureUse, messages.countsTowardAllowance],
          ]}
        />
        {view.keyAvailable ? null : (
          <p className="jev-warning" role="status">
            {messages.kijiKeyNotSet}
          </p>
        )}
        {allowance?.reached !== true ? null : view.paidUse.enabled ? (
          // The Paid use section says so when the payment or the limit stops it.
          <p className="jev-muted" role="status">
            {messages.freeUsedPaidUse(resetDate(allowance, language))}
          </p>
        ) : (
          <p className="jev-warning" role="status">
            {messages.freeUsedPause(resetDate(allowance, language))}
          </p>
        )}
      </>
    );
  }
  return (
    <>
      <JevFacts
        label={messages.whoPays}
        rows={[
          [
            messages.paidBy,
            <>
              {messages.ownKey}
              {typesafeHref === null ? null : (
                <a href={typesafeHref}>{messages.integrationsTypeSafe}</a>
              )}
            </>,
          ],
        ]}
      />
      {view.keyAvailable ? null : (
        <p className="jev-warning" role="status">
          {messages.ownKeyNotSet}
        </p>
      )}
    </>
  );
}

/** The free use of the month (Plan 88 section 3). */
function allowanceFact(
  allowance: NonNullable<JevFeaturesView["allowance"]>,
  language: Language,
): JevFact {
  const messages = JEV_MESSAGES[language];
  const used = microDollars(
    Math.min(allowance.usedMicrousd, allowance.limitMicrousd),
  );
  return [
    messages.freeUseThisMonth,
    messages.freeUse(
      used,
      microDollars(allowance.limitMicrousd),
      resetDate(allowance, language),
    ),
  ];
}

function FeatureRow(props: {
  readonly id: string;
  readonly feature: JevFeature;
  readonly messages: JevMessages;
  readonly checked: boolean;
  readonly onChange: (enabled: boolean) => void;
  readonly busy: boolean;
  readonly disabled: boolean;
  readonly error: string | null;
  readonly children?: React.ReactNode;
}): React.ReactNode {
  const { messages } = props;
  const text = messages.features[props.feature];
  return (
    <li className="jev-row">
      <div className="jev-row-head">
        <h3 id={`${props.id}-title`} className="jev-row-title">
          {text.title}
        </h3>
        <span className="jev-row-state" aria-hidden="true">
          {jevSwitchState(messages, props.busy, props.checked)}
        </span>
        <Switch
          checked={props.checked}
          onCheckedChange={props.onChange}
          busy={props.busy}
          disabled={props.disabled}
          aria-labelledby={`${props.id}-title`}
          aria-describedby={`${props.id}-description ${props.id}-sends`}
        />
      </div>
      {/* What the feature does, in one line, and what it sends to TypeSafe. */}
      <p id={`${props.id}-description`} className="jev-row-description">
        {text.does}
      </p>
      <p id={`${props.id}-sends`} className="jev-row-sends">
        <span>{messages.sendsLabel}</span> {messages.sends[props.feature]}
      </p>
      {props.error === null ? null : (
        <p className="jev-error" role="alert">
          {props.error}
        </p>
      )}
      {props.children}
    </li>
  );
}

function MailboxList(props: {
  readonly enabled: boolean;
  readonly mailboxes: JevFeaturesView["mailClassification"]["mailboxes"];
  readonly messages: JevMessages;
}): React.ReactNode {
  const { messages } = props;
  if (props.mailboxes.length === 0)
    return <p className="jev-muted">{messages.noMailbox}</p>;
  return (
    <ul className="jev-mailboxes" aria-label={messages.mailboxes}>
      {props.mailboxes.map((mailbox) => (
        <li key={mailbox.integrationAccountId} className="jev-mailbox">
          <span className="jev-mailbox-name">{mailbox.displayName}</span>
          <span
            className="jev-mailbox-state"
            data-covered={mailbox.covered ? "" : undefined}
          >
            {mailbox.covered ? messages.on : messages.mailboxNotOn}
          </span>
          {props.enabled && !mailbox.covered ? (
            <span className="jev-mailbox-hint">{messages.includeMailbox}</span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function ModeChoice(props: {
  readonly mode: JevRelatedCasesMode | null;
  readonly messages: JevMessages;
  readonly disabled: boolean;
  readonly onChange: (mode: ChoosableMode) => void;
}): React.ReactNode {
  const { messages } = props;
  if (props.mode === "party_context")
    return (
      <p className="jev-mode">
        {messages.mode}: <strong>{messages.modes.party_context}</strong>
      </p>
    );
  const modes = CHOOSABLE_MODES.map((value) => ({
    value,
    label: messages.modes[value],
  }));
  return (
    <div className="jev-mode">
      <span id="jev-related-cases-mode">{messages.mode}</span>
      <Select.Root
        items={modes}
        value={props.mode}
        disabled={props.disabled}
        onValueChange={(mode) => {
          if (mode !== null && mode !== props.mode) props.onChange(mode);
        }}
      >
        <Select.Trigger size="sm" aria-labelledby="jev-related-cases-mode">
          <Select.Value placeholder={messages.chooseMode} />
        </Select.Trigger>
        <Select.Popup>
          {modes.map((item) => (
            <Select.Item key={item.value} value={item.value}>
              {item.label}
            </Select.Item>
          ))}
        </Select.Popup>
      </Select.Root>
    </div>
  );
}
