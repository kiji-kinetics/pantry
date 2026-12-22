import React from "react";
import { useLocation } from "react-router";
import type {
  JevFeature,
  JevFeatureCommand,
  JevFeaturesView,
  JevRelatedCasesMode,
} from "@kiji-kinetics/control-api/portal/jev-features";
import type { Language } from "@kiji-kinetics/std/language";
import { Button, Select } from "@kiji-kinetics/ui/index";
import { useLanguage } from "@kiji-kinetics/ui/language";
import {
  SettingsAmount,
  SettingsCard,
  SettingsFacts,
  SettingsGroup,
  SettingsRow,
  type SettingsFact,
} from "@kiji-kinetics/ui/settings-card";
import { Switch } from "@kiji-kinetics/ui/toggle-switch";
import {
  changeJevFeature,
  jevFeatureErrorMessage,
  readJevFeatures,
} from "@kiji-kinetics/area-integrations-contract/ui/features/jev-features/api";
import {
  JEV_PAID_USE_ID,
  microDollars,
} from "@kiji-kinetics/area-integrations-contract/ui/features/jev-features/money";
import {
  JEV_MESSAGES,
  jevSwitchState,
  type JevMessages,
} from "@kiji-kinetics/area-integrations-contract/ui/features/jev-features/messages";
import { JevUsePrompt, PaidUseSection, resetDate } from "./paid-use";
import "./styles.css";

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
    return (
      <p className="pantry-settings-muted" role="status">
        {messages.loading}
      </p>
    );
  if (load.kind === "failed")
    return (
      <p role="alert">
        {jevFeatureErrorMessage(load.error, language)}{" "}
        <Button onClick={() => void reload()}>{messages.retry}</Button>
      </p>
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
    <div className="pantry-settings-page">
      <SettingsGroup title={messages.whoPays}>
        <SettingsCard>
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
        </SettingsCard>
      </SettingsGroup>
      <SettingsGroup title={messages.featuresTitle}>
        {locked ? (
          <p className="pantry-settings-muted">{messages.adminOnlySwitches}</p>
        ) : null}
        <SettingsCard>
          <FeatureRow
            id="jev-mail-classification"
            feature="mail_classification"
            messages={messages}
            checked={view.mailClassification.enabled}
            onChange={(enabled) =>
              void change({ feature: "mail_classification", enabled })
            }
            fact={{
              label: messages.mailboxes,
              value: (
                <MailboxList
                  enabled={view.mailClassification.enabled}
                  mailboxes={view.mailClassification.mailboxes}
                  messages={messages}
                />
              ),
            }}
            {...rowProps("mail_classification")}
          />
          <FeatureRow
            id="jev-related-cases"
            feature="related_cases"
            messages={messages}
            checked={view.relatedCases.enabled}
            onChange={(enabled) =>
              void change({ feature: "related_cases", enabled })
            }
            fact={
              view.relatedCases.enabled
                ? {
                    label: messages.mode,
                    value: (
                      <ModeChoice
                        mode={view.relatedCases.mode}
                        messages={messages}
                        disabled={locked || pending !== null}
                        onChange={(mode) =>
                          void change({
                            feature: "related_cases",
                            enabled: true,
                            mode,
                          })
                        }
                      />
                    ),
                  }
                : undefined
            }
            {...rowProps("related_cases")}
          />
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
        </SettingsCard>
      </SettingsGroup>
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
        <SettingsFacts
          label={messages.whoPays}
          rows={[
            { label: messages.paidBy, value: messages.kijiKey },
            ...(allowance === null ? [] : [allowanceFact(allowance, language)]),
            {
              label: messages.featureUse,
              value: messages.countsTowardAllowance,
            },
          ]}
        />
        {view.keyAvailable ? null : (
          <p className="pantry-settings-problem" role="status">
            {messages.kijiKeyNotSet}
          </p>
        )}
        {allowance?.reached !== true ? null : view.paidUse.enabled ? (
          // The Paid use section says so when the payment or the limit stops it.
          <p className="pantry-settings-muted" role="status">
            {messages.freeUsedPaidUse(resetDate(allowance, language))}
          </p>
        ) : (
          <p className="pantry-settings-problem" role="status">
            {messages.freeUsedPause(resetDate(allowance, language))}
          </p>
        )}
      </>
    );
  }
  return (
    <>
      <SettingsFacts
        label={messages.whoPays}
        rows={[
          {
            label: messages.paidBy,
            value: messages.ownKey,
            action:
              typesafeHref === null ? null : (
                <a href={typesafeHref}>{messages.integrationsTypeSafe}</a>
              ),
          },
        ]}
      />
      {view.keyAvailable ? null : (
        <p className="pantry-settings-problem" role="status">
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
): SettingsFact {
  const messages = JEV_MESSAGES[language];
  const used = microDollars(
    Math.min(allowance.usedMicrousd, allowance.limitMicrousd),
  );
  return {
    label: messages.freeUseThisMonth,
    value: (
      <SettingsAmount
        used={allowance.usedMicrousd}
        limit={allowance.limitMicrousd}
      >
        {messages.freeUse(
          used,
          microDollars(allowance.limitMicrousd),
          resetDate(allowance, language),
        )}
      </SettingsAmount>
    ),
  };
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
  /** What the feature reads or how it works, below what it sends. */
  readonly fact?: SettingsFact | undefined;
}): React.ReactNode {
  const { messages } = props;
  const text = messages.features[props.feature];
  return (
    <SettingsRow
      title={text.title}
      titleId={`${props.id}-title`}
      description={text.does}
      descriptionId={`${props.id}-description`}
      control={
        <>
          <span aria-hidden="true">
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
        </>
      }
    >
      <SettingsFacts
        inset
        label={text.title}
        rows={[
          {
            label: messages.sendsLabel,
            value: (
              <span id={`${props.id}-sends`}>
                {messages.sends[props.feature]}
              </span>
            ),
          },
          ...(props.fact === undefined ? [] : [props.fact]),
        ]}
      />
      {props.error === null ? null : (
        <p className="pantry-settings-problem" role="alert">
          {props.error}
        </p>
      )}
    </SettingsRow>
  );
}

function MailboxList(props: {
  readonly enabled: boolean;
  readonly mailboxes: JevFeaturesView["mailClassification"]["mailboxes"];
  readonly messages: JevMessages;
}): React.ReactNode {
  const { messages } = props;
  if (props.mailboxes.length === 0)
    return <span className="pantry-settings-muted">{messages.noMailbox}</span>;
  return (
    <ul className="jev-mailboxes" aria-label={messages.mailboxes}>
      {props.mailboxes.map((mailbox) => (
        <li key={mailbox.integrationAccountId} className="jev-mailbox">
          <span>{mailbox.displayName}</span>
          <span className="jev-mailbox-state">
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
  if (props.mode === "party_context") return messages.modes.party_context;
  const modes = CHOOSABLE_MODES.map((value) => ({
    value,
    label: messages.modes[value],
  }));
  return (
    <Select.Root
      items={modes}
      value={props.mode}
      disabled={props.disabled}
      onValueChange={(mode) => {
        if (mode !== null && mode !== props.mode) props.onChange(mode);
      }}
    >
      <Select.Trigger size="sm" aria-label={messages.mode}>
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
  );
}
