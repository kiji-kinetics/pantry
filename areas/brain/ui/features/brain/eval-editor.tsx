import { Select } from "@kiji-kinetics/ui/select";
import React from "react";

import type { EvalSenderChoice } from "@kiji-kinetics/control-api";

import { Notice } from "@kiji-kinetics/ui/page-components";
import {
  canAddCriterion,
  canAddScenario,
  criterionKindLabel,
  EVAL_OUTCOMES,
  newCriterionDraft,
  newScenarioDraft,
  senderKey,
  type CriterionDraft,
  type ScenarioDraft,
} from "./eval-editor-model";
import { outcomeLabel } from "./evals-model";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { BRAIN_MESSAGES } from "./brain-messages";

const MESSAGES = defineMessages({
  en: {
    role: {
      target: "The behaviour under test",
      control: "A case that must stay the same",
    },
    scenarios: "Scenarios of this eval",
    addScenario: "Add a scenario",
    savingNote:
      "Saving makes a new version to review. Runs keep the reviewed scenarios until someone accepts it.",
    currentContact: "The contact that it names now",
    unverifiedContact: "A contact that is no longer verified",
    scenario: (number: number) => `Scenario ${number}`,
    title: "Title",
    whatItChecks: "What it checks",
    from: "The message is from",
    chooseContact: "Choose a verified contact",
    readingContacts: "Reading the verified contacts of this mailbox.",
    onlyVerified: "Only a verified contact of this mailbox can be the sender.",
    chooseToRun:
      "This scenario cannot run until you choose a verified contact.",
    subject: "Subject",
    message: "Message",
    arrives: "Arrives",
    timeZone: "Time zone",
    expectedResults: "Expected results",
    resultKind: (number: number) => `Kind of expected result ${number}`,
    result: (number: number) => `Expected result ${number}`,
    replyWords: "Words of the reply",
    removeResult: (result: number, scenario: number) =>
      `Remove expected result ${String(result)} of scenario ${String(scenario)}`,
    remove: "Remove",
    addResult: "Add an expected result",
    removeScenario: (number: number) => `Remove scenario ${number}`,
  },
  ja: {
    role: {
      target: "テストする動作",
      control: "変わってはいけないケース",
    },
    scenarios: "このテストのシナリオ",
    addScenario: "シナリオを追加",
    savingNote:
      "保存すると、確認用の新しいバージョンができます。承認されるまで、実行には確認済みのシナリオを使います。",
    currentContact: "現在指定している連絡先",
    unverifiedContact: "確認済みではなくなった連絡先",
    scenario: (number) => `シナリオ${number}`,
    title: "タイトル",
    whatItChecks: "確認する内容",
    from: "メッセージの送信者",
    chooseContact: "確認済みの連絡先を選択",
    readingContacts: "このメールボックスの確認済みの連絡先を読み込んでいます。",
    onlyVerified:
      "送信者には、このメールボックスの確認済みの連絡先だけを選べます。",
    chooseToRun: "確認済みの連絡先を選ぶまで、このシナリオは実行できません。",
    subject: "件名",
    message: "メッセージ",
    arrives: "受信日時",
    timeZone: "タイムゾーン",
    expectedResults: "期待する結果",
    resultKind: (number) => `期待する結果${number}の種類`,
    result: (number) => `期待する結果${number}`,
    replyWords: "返信の言葉",
    removeResult: (result, scenario) =>
      `シナリオ${String(scenario)}の期待する結果${String(result)}を削除`,
    remove: "削除",
    addResult: "期待する結果を追加",
    removeScenario: (number) => `シナリオ${number}を削除`,
  },
});

/** The verified contacts that a scenario can name as its sender. */
export type SenderChoices =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "failed"; message: string }>
  | Readonly<{ kind: "ready"; choices: readonly EvalSenderChoice[] }>;

const EDITOR_ID = "brain-eval-editor";

function scenarioFieldId(draft: ScenarioDraft): string {
  return `brain-scenario-${draft.scenarioId}`;
}

const CRITERION_KINDS: readonly CriterionDraft["kind"][] = [
  "outcome",
  "reply_includes",
  "reply_excludes",
];
const SCENARIO_ROLES = ["target", "control"] as const;

/**
 * The scenarios of one Eval as a form. A person adds, changes and removes
 * scenarios. Saving makes a new version to review: runs keep the reviewed
 * scenarios until someone accepts it.
 */
export function ScenarioEditor(props: {
  readonly drafts: readonly ScenarioDraft[];
  readonly senders: SenderChoices;
  readonly busy: boolean;
  /** What a person must correct before the scenarios can be saved. */
  readonly problem: string | null;
  readonly onChange: (drafts: readonly ScenarioDraft[]) => void;
  readonly onSave: () => void;
  readonly onCancel: () => void;
}): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const shared = useMessages(BRAIN_MESSAGES);
  const { drafts } = props;
  const choices = props.senders.kind === "ready" ? props.senders.choices : [];
  const replace = (index: number, next: ScenarioDraft): void =>
    props.onChange(drafts.map((draft, at) => (at === index ? next : draft)));
  // The control that opened the form is gone, so the keyboard moves here.
  const form = React.useRef<HTMLFormElement>(null);
  React.useLayoutEffect(() => {
    form.current?.focus();
  }, []);
  // A field that was added takes the keyboard in the render that shows it.
  // A control that was removed gives it to the element named here.
  const focusNext = React.useRef<string | null>(null);
  React.useLayoutEffect(() => {
    if (focusNext.current === null) return;
    document.getElementById(focusNext.current)?.focus();
    focusNext.current = null;
  });
  const focusOn = (id: string): void => {
    focusNext.current = id;
  };
  return (
    <form
      ref={form}
      id={EDITOR_ID}
      tabIndex={-1}
      className="brain-form brain-eval-editor"
      aria-label={messages.scenarios}
      onSubmit={(event) => {
        event.preventDefault();
        props.onSave();
      }}
    >
      {props.senders.kind === "failed" ? (
        <Notice tone="warning" announcement="polite">
          {props.senders.message}
        </Notice>
      ) : null}
      {drafts.map((draft, index) => (
        <ScenarioFields
          key={draft.scenarioId}
          number={index + 1}
          draft={draft}
          choices={choices}
          loadingSenders={props.senders.kind === "loading"}
          removable={drafts.length > 1}
          disabled={props.busy}
          onChange={(next) => replace(index, next)}
          onFocus={focusOn}
          onRemove={() => {
            focusOn(EDITOR_ID);
            props.onChange(drafts.filter((_, at) => at !== index));
          }}
        />
      ))}
      <div className="proposal-decision">
        <button
          type="button"
          className="secondary"
          disabled={props.busy || !canAddScenario(drafts)}
          onClick={() => {
            const added = newScenarioDraft(drafts.at(-1), choices, Date.now());
            focusOn(`${scenarioFieldId(added)}-title`);
            props.onChange([...drafts, added]);
          }}
        >
          {messages.addScenario}
        </button>
      </div>
      {props.problem === null ? null : (
        <Notice tone="warning" announcement="polite">
          {props.problem}
        </Notice>
      )}
      <p className="brain-muted">{messages.savingNote}</p>
      <div className="proposal-decision">
        <button
          type="submit"
          className="connection-primary-action"
          disabled={props.busy}
        >
          {shared.saveForReview}
        </button>
        <button
          type="button"
          className="secondary"
          disabled={props.busy}
          onClick={props.onCancel}
        >
          {shared.cancel}
        </button>
      </div>
    </form>
  );
}

function ScenarioFields(props: {
  readonly number: number;
  readonly draft: ScenarioDraft;
  readonly choices: readonly EvalSenderChoice[];
  readonly loadingSenders: boolean;
  readonly removable: boolean;
  readonly disabled: boolean;
  readonly onChange: (draft: ScenarioDraft) => void;
  /** Names the element that takes the keyboard after the next change. */
  readonly onFocus: (id: string) => void;
  readonly onRemove: () => void;
}): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const shared = useMessages(BRAIN_MESSAGES);
  const { draft } = props;
  const id = scenarioFieldId(draft);
  const roleItems = SCENARIO_ROLES.map((role) => ({
    value: role,
    label: messages.role[role],
  }));
  const kindItems = CRITERION_KINDS.map((kind) => ({
    value: kind,
    label: criterionKindLabel(kind),
  }));
  const outcomeItems = EVAL_OUTCOMES.map((outcome) => ({
    value: outcome,
    label: outcomeLabel(outcome),
  }));
  const set = (change: Partial<ScenarioDraft>): void =>
    props.onChange({ ...draft, ...change });
  const known = props.choices.some(
    (choice) => senderKey(choice) === draft.sender,
  );
  const senderItems = [
    ...(known || draft.sender === ""
      ? []
      : [
          {
            value: draft.sender,
            label: props.loadingSenders
              ? messages.currentContact
              : messages.unverifiedContact,
          },
        ]),
    ...props.choices.map((choice) => ({
      value: senderKey(choice),
      label: choice.address,
    })),
  ];
  const setCriterion = (index: number, next: CriterionDraft): void =>
    set({
      criteria: draft.criteria.map((criterion, at) =>
        at === index ? next : criterion,
      ),
    });
  return (
    <fieldset className="brain-scenario brain-scenario-fields">
      <legend>{messages.scenario(props.number)}</legend>
      <div className="brain-form-row">
        <div>
          <label htmlFor={`${id}-title`}>{messages.title}</label>
          <input
            id={`${id}-title`}
            required
            maxLength={160}
            value={draft.title}
            onChange={(event) => set({ title: event.target.value })}
          />
        </div>
        <div>
          <label htmlFor={`${id}-role`}>{messages.whatItChecks}</label>
          <Select.Root
            items={roleItems}
            value={draft.role}
            onValueChange={(value) => {
              if (value !== null)
                set({ role: value === "target" ? "target" : "control" });
            }}
          >
            <Select.Trigger id={`${id}-role`}>
              <Select.Value />
            </Select.Trigger>
            <Select.Popup>
              {roleItems.map((item) => (
                <Select.Item key={item.value} value={item.value}>
                  {item.label}
                </Select.Item>
              ))}
            </Select.Popup>
          </Select.Root>
        </div>
      </div>
      <div>
        <label htmlFor={`${id}-sender`}>{messages.from}</label>
        <Select.Root
          required
          items={senderItems}
          value={draft.sender === "" ? null : draft.sender}
          onValueChange={(value) => set({ sender: value ?? "" })}
        >
          <Select.Trigger
            id={`${id}-sender`}
            aria-describedby={`${id}-sender-hint`}
          >
            <Select.Value placeholder={messages.chooseContact} />
          </Select.Trigger>
          <Select.Popup>
            {senderItems.map((item) => (
              <Select.Item key={item.value} value={item.value}>
                {item.label}
              </Select.Item>
            ))}
          </Select.Popup>
        </Select.Root>
        <span className="brain-muted" id={`${id}-sender-hint`}>
          {props.loadingSenders
            ? messages.readingContacts
            : known || draft.sender === ""
              ? messages.onlyVerified
              : messages.chooseToRun}
        </span>
      </div>
      <div>
        <label htmlFor={`${id}-subject`}>{messages.subject}</label>
        <input
          id={`${id}-subject`}
          required
          maxLength={200}
          value={draft.subject}
          onChange={(event) => set({ subject: event.target.value })}
        />
      </div>
      <div>
        <label htmlFor={`${id}-body`}>{messages.message}</label>
        <textarea
          id={`${id}-body`}
          required
          rows={4}
          maxLength={4000}
          value={draft.body}
          onChange={(event) => set({ body: event.target.value })}
        />
      </div>
      <div className="brain-form-row">
        <div>
          <label htmlFor={`${id}-arrives`}>{messages.arrives}</label>
          <input
            id={`${id}-arrives`}
            type="datetime-local"
            required
            value={draft.arrives}
            onChange={(event) => set({ arrives: event.target.value })}
          />
        </div>
        <div>
          <label htmlFor={`${id}-timezone`}>{messages.timeZone}</label>
          <input
            id={`${id}-timezone`}
            required
            maxLength={64}
            aria-describedby={`${id}-timezone-hint`}
            value={draft.timezone}
            onChange={(event) => set({ timezone: event.target.value })}
          />
          <span className="brain-muted" id={`${id}-timezone-hint`}>
            {shared.timezoneExample}
          </span>
        </div>
      </div>
      <fieldset className="brain-criteria-fields">
        <legend>{messages.expectedResults}</legend>
        {draft.criteria.map((criterion, index) => (
          <div key={criterion.criterionId} className="brain-criterion-row">
            <label
              className="visually-hidden"
              htmlFor={`${id}-kind-${criterion.criterionId}`}
            >
              {messages.resultKind(index + 1)}
            </label>
            <Select.Root
              items={kindItems}
              value={criterion.kind}
              onValueChange={(value) => {
                const kind = CRITERION_KINDS.find((entry) => entry === value);
                if (kind !== undefined)
                  setCriterion(index, { ...criterion, kind });
              }}
            >
              <Select.Trigger id={`${id}-kind-${criterion.criterionId}`}>
                <Select.Value />
              </Select.Trigger>
              <Select.Popup>
                {kindItems.map((item) => (
                  <Select.Item key={item.value} value={item.value}>
                    {item.label}
                  </Select.Item>
                ))}
              </Select.Popup>
            </Select.Root>
            <label
              className="visually-hidden"
              htmlFor={`${id}-value-${criterion.criterionId}`}
            >
              {messages.result(index + 1)}
            </label>
            {criterion.kind === "outcome" ? (
              <Select.Root
                items={outcomeItems}
                value={criterion.expected}
                onValueChange={(value) => {
                  const expected = EVAL_OUTCOMES.find(
                    (entry) => entry === value,
                  );
                  if (expected !== undefined)
                    setCriterion(index, { ...criterion, expected });
                }}
              >
                <Select.Trigger id={`${id}-value-${criterion.criterionId}`}>
                  <Select.Value />
                </Select.Trigger>
                <Select.Popup>
                  {outcomeItems.map((item) => (
                    <Select.Item key={item.value} value={item.value}>
                      {item.label}
                    </Select.Item>
                  ))}
                </Select.Popup>
              </Select.Root>
            ) : (
              <input
                id={`${id}-value-${criterion.criterionId}`}
                required
                maxLength={200}
                placeholder={messages.replyWords}
                value={criterion.text}
                onChange={(event) =>
                  setCriterion(index, {
                    ...criterion,
                    text: event.target.value,
                  })
                }
              />
            )}
            <button
              type="button"
              className="secondary"
              disabled={props.disabled || draft.criteria.length === 1}
              aria-label={messages.removeResult(index + 1, props.number)}
              onClick={() => {
                props.onFocus(`${id}-add-result`);
                set({
                  criteria: draft.criteria.filter((_, at) => at !== index),
                });
              }}
            >
              {messages.remove}
            </button>
          </div>
        ))}
        <div className="proposal-decision">
          <button
            type="button"
            className="secondary"
            id={`${id}-add-result`}
            disabled={props.disabled || !canAddCriterion(draft)}
            onClick={() => {
              const added = newCriterionDraft();
              props.onFocus(`${id}-kind-${added.criterionId}`);
              set({ criteria: [...draft.criteria, added] });
            }}
          >
            {messages.addResult}
          </button>
        </div>
      </fieldset>
      {props.removable ? (
        <div className="proposal-decision">
          <button
            type="button"
            className="secondary"
            disabled={props.disabled}
            onClick={props.onRemove}
          >
            {messages.removeScenario(props.number)}
          </button>
        </div>
      ) : null}
    </fieldset>
  );
}
