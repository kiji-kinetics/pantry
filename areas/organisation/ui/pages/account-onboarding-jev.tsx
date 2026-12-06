import React from "react";
import { Link } from "react-router";
import {
  jevFeatureSendsSentence,
  type JevFeature,
} from "@kiji-kinetics/control-api/portal/jev-features";
import {
  changeJevFeature,
  jevFeatureErrorMessage,
} from "@kiji-kinetics/area-integrations-contract/ui/features/jev-features/api";
import { JEV_MESSAGES } from "@kiji-kinetics/area-integrations-contract/ui/features/jev-features/messages";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";
import { useLanguage } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { organisationPath, workspacePagePath } from "@kiji-kinetics/ui/route";

const MESSAGES = defineMessages({
  en: {
    features: {
      mail_classification: "Mail sorting",
      related_cases: "Related Cases",
      screen_relevance: "Screen suggestions",
    } satisfies Readonly<Record<JevFeature, string>>,
    sent: (feature: JevFeature) => jevFeatureSendsSentence(feature),
    turnOnJev: "Turn on Jev?",
    lead: "Jev is a small AI model. TypeSafe runs it and processes this data for Kiji.",
    turningOn: "Pantry turns on the Jev switches.",
    changeLater: "Change them later in ",
    skipLeavesOff: "Skip leaves every switch off. Change them later in ",
    settingsJev: "Settings › Jev",
    afterLink: ".",
    on: "On",
    notOn: (problem: string) => `Not on. ${problem}`,
  },
  ja: {
    features: {
      mail_classification: "メールの分類",
      related_cases: "関連するケース",
      screen_relevance: "画面の提案",
    },
    sent: (feature) =>
      `${JEV_MESSAGES.ja.sends[feature]}を TypeSafe に送ります。`,
    turnOnJev: "Jev をオンにしますか？",
    lead: "Jev は小さな AI モデルです。TypeSafe が Jev を動かし、Kiji のためにこのデータを処理します。",
    turningOn: "Pantry が Jev のスイッチをオンにしています。",
    changeLater: "あとで変更するには ",
    skipLeavesOff:
      "スキップすると、すべてのスイッチはオフのままです。あとで変更するには ",
    settingsJev: "設定 › Jev",
    afterLink: " を開いてください。",
    on: "オン",
    notOn: (problem) => `オンになっていません。${problem}`,
  },
});

/**
 * The optional Jev step of the setup (Plan 88 section 5). One choice turns on
 * the three Jev switches through Settings › Jev's own route. A switch that
 * cannot turn on says why, and the setup continues.
 */
export type JevSetupResult = readonly Readonly<{
  feature: JevFeature;
  label: string;
  /** Null when the switch is on; else the reason in one short sentence. */
  problem: string | null;
}>[];

export type JevSetupState =
  | Readonly<{ kind: "choose" }>
  | Readonly<{ kind: "busy" }>
  | Readonly<{ kind: "result"; result: JevSetupResult }>;

const FEATURES: readonly JevFeature[] = [
  "mail_classification",
  "related_cases",
  "screen_relevance",
];

/** Turns on each switch in turn. A refusal of one does not stop the others. */
export async function turnOnJevFeatures(
  organisationId: string,
): Promise<JevSetupResult> {
  const language = portalLanguage();
  const labels = MESSAGES[language].features;
  const result: JevSetupResult[number][] = [];
  for (const feature of FEATURES) {
    try {
      await changeJevFeature(organisationId, { feature, enabled: true });
      result.push({ feature, label: labels[feature], problem: null });
    } catch (error) {
      result.push({
        feature,
        label: labels[feature],
        problem: jevFeatureErrorMessage(error, language),
      });
    }
  }
  return result;
}

/** Settings › Jev of the new organisation, or the organisation's start page. */
export function jevSettingsPath(
  organisationHandle: string,
  workspaceHandle: string | null,
): string {
  return workspaceHandle === null
    ? organisationPath(organisationHandle)
    : workspacePagePath(organisationHandle, workspaceHandle, "jev");
}

export function JevSetupBody(props: {
  readonly heading: React.RefObject<HTMLHeadingElement | null>;
  readonly state: JevSetupState;
  readonly settingsPath: string;
}): React.ReactNode {
  const { state } = props;
  const language = useLanguage();
  const messages = MESSAGES[language];
  return (
    <>
      <div className="account-setup-intro">
        <h4 ref={props.heading} tabIndex={-1} className="account-setup-heading">
          {messages.turnOnJev}
        </h4>
        <p className="account-setup-lead">{messages.lead}</p>
      </div>
      {state.kind === "result" ? (
        <dl className="account-setup-summary">
          {state.result.map(renderJevOutcome.bind(null, language))}
        </dl>
      ) : (
        <dl className="account-setup-summary">
          {FEATURES.map(renderJevFeature.bind(null, language))}
        </dl>
      )}
      <p
        className="account-setup-note"
        role={state.kind === "choose" ? undefined : "status"}
      >
        {state.kind === "busy"
          ? messages.turningOn
          : state.kind === "result"
            ? messages.changeLater
            : messages.skipLeavesOff}
        {state.kind === "busy" ? null : (
          <>
            <Link to={props.settingsPath}>{messages.settingsJev}</Link>
            {messages.afterLink}
          </>
        )}
      </p>
    </>
  );
}

function renderJevFeature(
  language: Language,
  feature: JevFeature,
): React.ReactNode {
  const messages = MESSAGES[language];
  return (
    <div key={feature}>
      <dt>{messages.features[feature]}</dt>
      <dd>{messages.sent(feature)}</dd>
    </div>
  );
}

function renderJevOutcome(
  language: Language,
  item: JevSetupResult[number],
): React.ReactNode {
  const messages = MESSAGES[language];
  return (
    <div key={item.feature}>
      <dt>{item.label}</dt>
      <dd>
        {item.problem === null ? messages.on : messages.notOn(item.problem)}
      </dd>
    </div>
  );
}
