import { Select } from "@kiji-kinetics/ui/select";
import { ArrowLeft } from "lucide-react";
import React from "react";

import type {
  AgentConfigurationProposal,
  AgentDefinition,
  AgentInstallation,
  AgentOperationsSnapshot,
  CueBinding,
  ScheduleBinding,
} from "@kiji-kinetics/commerce-control-api/portal/agent-operations";
import type { Skill } from "@kiji-kinetics/control-api";
import { StatusChip, TechnicalDetails } from "@kiji-kinetics/ui/page-components";
import { Button, SideDrawer } from "@kiji-kinetics/ui/index";
import {
  DiffView,
  DocumentEditor,
  type AgentRevisionLoader,
} from "./agent-documents";
import {
  activateAgentSteps,
  activeInstallationsForDefinition,
  agentCueBindings,
  agentScheduleBindings,
  areaById,
  attachedSkillRefs,
  installationsForDefinition,
  openProposalsForDefinition,
  skillById,
  readFormList,
  readFormText,
  type AgentOperationMutationState,
  type AgentOperationRunner,
  type AgentOperationStep,
  type AgentOperationSubmitter,
} from "@kiji-kinetics/area-organisation-contract/ui/pages/agent-console-shared";
import type { AgentSkillRef } from "@kiji-kinetics/control-api";
import { defineMessages } from "@kiji-kinetics/std/language";
import {
  formatLifecycle,
  humanizeIdentifier,
} from "@kiji-kinetics/ui/formatting";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage, portalLocale } from "@kiji-kinetics/ui/language-state";
import {
  ActiveAreaField,
  AGENT_MESSAGES,
  agentCapabilities,
  agentMessages,
  buildCapabilityChoice,
  capabilityLabel,
  CapabilityChoices,
  cueChoices,
  cueTriggerWithSource,
  lifecycleChip,
  MutationFeedback,
  scheduleSpecLabel,
} from "./agent-console-parts";
import "./agent-detail.css";
import "./agent-rows.css";

const MESSAGES = defineMessages({
  en: {
    allAgents: "All agents",
    suggestedChanges: "Suggested changes",
    assigned: (areas: string) => `Assigned: ${areas}`,
    noArea: "no area",
    instructionUpdate: "Instruction update",
    skillUpdate: (skill: string) => `Skill update for ${skill}`,
    aSkill: "a skill",
    suggestedComparison: "Suggested change compared with the current text",
    acceptAndPublish: "Accept and publish",
    dismiss: "Dismiss",
    waitingForDecision: "Waiting for an owner or admin to decide.",
    publishInstructions: "Publish instructions",
    versions: "Versions",
    published: "Published",
    version: (revision: number) => `Version ${revision}`,
    thisAssignment: "This assignment",
    updateAvailable: "Update available",
    ownerActivates: "An owner or admin can activate the published version.",
    activateUpdate: "Activate update",
    skills: "Skills",
    noSkillsAttached: "No skills attached yet.",
    skill: "Skill",
    attachSkill: "Attach skill",
    remove: "Remove",
    toolsAndAccess: "Tools and access",
    saveRequestedPermissions: "Save requested permissions",
    requestsNoPermissions: "This agent requests no permissions.",
    assignments: "Assignments",
    noAssignments: "No assignments yet.",
    noResponsibility: "No responsibility recorded.",
    notGranted: (capability: string) => `${capability}: not granted`,
    assignThisAgent: "Assign this agent",
    publishedScope: "Published responsibility scope",
    responsibility: "Responsibility",
    assignAgent: "Assign agent",
    agentAssigned: "Agent assigned.",
    triggers: "Triggers",
    addTrigger: "Add trigger",
    noAutomaticTriggers: "No automatic triggers.",
    assignBeforeTriggers: "Assign this agent before adding triggers.",
    whenShouldRun: "When should the agent run?",
    triggerKind: {
      signal: "When a signal arrives",
      schedule: "On a schedule",
    },
    runNow: "Run now",
    assignBeforeRun: "Assign this agent before you run it.",
    sessionBudget: (tokens: string) =>
      `The session budget of ${tokens} tokens applies.`,
    workspaceBudget: "The workspace policy budget applies.",
    whatShouldRunDo: "What should this run do?",
    off: "Off",
    turnOff: "Turn off",
    turnOn: "Turn on",
    signal: "Signal",
    whenItFires: "When it fires (optional)",
    signalPlaceholder:
      "Extra instructions for this trigger. Leave empty to use the built-in objective.",
    addSignalTrigger: "Add signal trigger",
    cadence: "Cadence",
    cadences: { hourly: "Hourly", daily: "Daily", weekly: "Weekly" },
    minuteOfHour: "Minute of each hour",
    dayOfWeek: "Day of week",
    timeOfDay: "Time of day",
    timezone: "Timezone",
    schedulePlaceholder:
      "What this agent should do on each run. Leave empty for a general review.",
    addSchedule: "Add schedule",
    assignment: "Assignment",
    limits: "Limits",
    assignToConfigureLimits: "Assign this agent to configure limits.",
    usesWorkspaceBudget: "uses the workspace policy budget.",
    tokensPerSession: (tokens: string) => `${tokens} tokens per session.`,
    maxTokensPerSession: (area: string) => `Max tokens per session: ${area}`,
    saveBudget: "Save budget",
  },
  ja: {
    allAgents: "すべてのエージェント",
    suggestedChanges: "変更の提案",
    assigned: (areas) => `割り当て先: ${areas}`,
    noArea: "エリアなし",
    instructionUpdate: "指示の更新",
    skillUpdate: (skill) => `${skill} の更新`,
    aSkill: "スキル",
    suggestedComparison: "提案された変更と現在のテキストの比較",
    acceptAndPublish: "受け入れて公開",
    dismiss: "却下",
    waitingForDecision: "オーナーまたは管理者の判断を待っています。",
    publishInstructions: "指示を公開",
    versions: "バージョン",
    published: "公開済み",
    version: (revision) => `バージョン ${revision}`,
    thisAssignment: "この割り当て",
    updateAvailable: "更新あり",
    ownerActivates:
      "公開済みのバージョンを有効にできるのは、オーナーまたは管理者です。",
    activateUpdate: "更新を有効にする",
    skills: "スキル",
    noSkillsAttached: "追加したスキルはまだありません。",
    skill: "スキル",
    attachSkill: "スキルを追加",
    remove: "削除",
    toolsAndAccess: "ツールとアクセス",
    saveRequestedPermissions: "求める権限を保存",
    requestsNoPermissions: "このエージェントが求める権限はありません。",
    assignments: "割り当て",
    noAssignments: "割り当てはまだありません。",
    noResponsibility: "担当の記録はありません。",
    notGranted: (capability) => `${capability}: 未付与`,
    assignThisAgent: "このエージェントを割り当てる",
    publishedScope: "公開済みの担当範囲",
    responsibility: "担当",
    assignAgent: "エージェントを割り当てる",
    agentAssigned: "エージェントを割り当てました。",
    triggers: "トリガー",
    addTrigger: "トリガーを追加",
    noAutomaticTriggers: "自動のトリガーはありません。",
    assignBeforeTriggers:
      "トリガーを追加する前に、このエージェントを割り当ててください。",
    whenShouldRun: "エージェントはいつ動きますか？",
    triggerKind: {
      signal: "シグナルが届いたとき",
      schedule: "スケジュールで",
    },
    runNow: "今すぐ実行",
    assignBeforeRun: "実行する前に、このエージェントを割り当ててください。",
    sessionBudget: (tokens) =>
      `セッションの予算 ${tokens} トークンが適用されます。`,
    workspaceBudget: "ワークスペースのポリシーの予算が適用されます。",
    whatShouldRunDo: "この実行で何をしますか？",
    off: "オフ",
    turnOff: "オフにする",
    turnOn: "オンにする",
    signal: "シグナル",
    whenItFires: "動いたときの指示（任意）",
    signalPlaceholder:
      "このトリガー用の追加の指示です。空のままにすると、組み込みの目的を使います。",
    addSignalTrigger: "シグナルのトリガーを追加",
    cadence: "頻度",
    cadences: { hourly: "毎時", daily: "毎日", weekly: "毎週" },
    minuteOfHour: "毎時の分",
    dayOfWeek: "曜日",
    timeOfDay: "時刻",
    timezone: "タイムゾーン",
    schedulePlaceholder:
      "各実行でこのエージェントが行うことです。空のままにすると、全体の確認をします。",
    addSchedule: "スケジュールを追加",
    assignment: "割り当て",
    limits: "上限",
    assignToConfigureLimits:
      "上限を設定するには、このエージェントを割り当ててください。",
    usesWorkspaceBudget: "ワークスペースのポリシーの予算を使います。",
    tokensPerSession: (tokens) => `1セッションあたり ${tokens} トークン。`,
    maxTokensPerSession: (area) => `1セッションの最大トークン数: ${area}`,
    saveBudget: "予算を保存",
  },
});

type DetailMessages = (typeof MESSAGES)["en"];

/** The messages for code outside a component, such as a row's labels. */
function currentMessages(): DetailMessages {
  return MESSAGES[portalLanguage()];
}

function formatTokens(tokens: number): string {
  return tokens.toLocaleString(portalLocale());
}

type AgentDetailProps = {
  readonly snapshot: AgentOperationsSnapshot;
  readonly definition: AgentDefinition;
  readonly submit: AgentOperationSubmitter;
  readonly run: AgentOperationRunner;
  readonly mutation: AgentOperationMutationState;
  readonly canConfigure: boolean;
  readonly loadRevisions: AgentRevisionLoader;
  /** Back to the list of agents. */
  readonly onBack: () => void;
};

/**
 * One agent: its name, state and job at the top, then each part of its
 * setup as a section of one column.
 */
export function AgentDetail(props: AgentDetailProps): React.ReactNode {
  const busy = props.mutation.kind === "submitting";
  return (
    <>
      <AgentDetailHeading {...props} busy={busy} />
      <div className="agent-detail">
        <ProposalsSection {...props} busy={busy} />
        <InstructionsSection {...props} busy={busy} />
      <ToolsSection {...props} busy={busy} />
      <TriggersSection {...props} busy={busy} />
      <RunNowSection {...props} busy={busy} />
        <LimitsSection {...props} busy={busy} />
      </div>
    </>
  );
}

type SectionProps = AgentDetailProps & { readonly busy: boolean };

function activateDetailAgent(props: SectionProps): void {
  void props.run(
    `activate:${props.definition.agentDefinitionId}`,
    agentMessages().isActive(props.definition.displayName),
    props.snapshot,
    activateAgentSteps(() => props.definition),
    null,
  );
}

function AgentDetailHeading(props: SectionProps): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const agent = useMessages(AGENT_MESSAGES);
  const installations = installationsForDefinition(
    props.snapshot,
    props.definition.agentDefinitionId,
  );
  return (
    <div className="agent-detail-heading">
      <button
        type="button"
        className="agent-text-action"
        onClick={props.onBack}
      >
        <ArrowLeft aria-hidden="true" size={16} />
        {messages.allAgents}
      </button>
      <div className="agent-detail-title">
        <h2>{props.definition.displayName}</h2>
        <div className="chip-list">
          {/* An agent with no activation is "Not active", whatever the
              lifecycle of its definition, so the two chips never disagree. */}
          {installations.length === 0 &&
          props.definition.lifecycle === "active" ? null : (
            <StatusChip status={lifecycleChip(props.definition.lifecycle)} />
          )}
          {installations.length === 0 ? (
            <StatusChip status={{ kind: "warning", label: agent.notActive }} />
          ) : (
            installations.map(renderInstallationChip.bind(null, props.snapshot))
          )}
        </div>
      </div>
      <p>
        {roleLabel(props.definition.role)} ·{" "}
        {props.definition.purpose}
      </p>
      {installations.length === 0 && props.canConfigure ? (
        <div className="agent-detail-activate">
          <Button
            variant="primary"
            disabled={props.busy}
            onClick={activateDetailAgent.bind(null, props)}
          >
            {agent.activate(props.definition.displayName)}
          </Button>
          <MutationFeedback
            mutation={props.mutation}
            formKey={`activate:${props.definition.agentDefinitionId}`}
          />
        </div>
      ) : null}
    </div>
  );
}

/** A role reads as a phrase: "merchant_operator" is "Merchant operator". */
function roleLabel(role: string): string {
  const words = role.replace(/[._-]+/gu, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The changes that the agent suggested. Nothing changes until one is accepted. */
function ProposalsSection(props: SectionProps): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const proposals = openProposalsForDefinition(
    props.snapshot,
    props.definition,
  );
  if (proposals.length === 0) return null;
  return (
    <section className="agent-section" aria-labelledby="agent-proposals-title">
      <h3 id="agent-proposals-title">{messages.suggestedChanges}</h3>
      <div className="commerce-list">
        {proposals.map((proposal) => renderProposal(proposal, props, messages))}
      </div>
    </section>
  );
}

function renderInstallationChip(
  snapshot: AgentOperationsSnapshot,
  installation: AgentInstallation,
): React.ReactNode {
  const areaNames = installationAreaNames(snapshot, installation);
  return (
    <StatusChip
      key={installation.installationId}
      status={
        installation.lifecycle === "active"
          ? { kind: "success", label: currentMessages().assigned(areaNames) }
          : {
              kind: "neutral",
              label: `${lifecycleName(installation.lifecycle)}: ${areaNames}`,
            }
      }
    />
  );
}

function installationAreaNames(
  snapshot: AgentOperationsSnapshot,
  installation: AgentInstallation,
): string {
  const names = installation.areaAssignments.map(
    (assignment) =>
      areaById(snapshot, assignment.areaId)?.name ??
      humanizeIdentifier(assignment.areaId),
  );
  return names.length === 0 ? currentMessages().noArea : names.join(", ");
}

/** A lifecycle as a word: the Portal's label, else the value as words. */
function lifecycleName(lifecycle: string): string {
  return portalLanguage() === "en"
    ? humanizeIdentifier(lifecycle)
    : formatLifecycle(lifecycle);
}

function renderProposal(
  proposal: AgentConfigurationProposal,
  props: SectionProps,
  messages: DetailMessages,
): React.ReactNode {
  const formKey = `proposal:${proposal.proposalId}`;
  const targetLabel =
    proposal.targetKind === "agent_instructions"
      ? messages.instructionUpdate
      : messages.skillUpdate(
          skillById(props.snapshot, proposal.targetId)?.title ??
            messages.aSkill,
        );
  const currentBody =
    proposal.targetKind === "agent_instructions"
      ? props.definition.currentRevision.instructions
      : (skillById(props.snapshot, proposal.targetId)?.currentRevision
          .markdownBody ?? "");
  return (
    <article className="commerce-card" key={proposal.proposalId}>
      <h4>{targetLabel}</h4>
      <p>{proposal.rationale}</p>
      <DiffView
        before={currentBody}
        after={proposal.proposedBody}
        label={messages.suggestedComparison}
      />
      {props.canConfigure ? (
        <div className="proposal-decision">
          <form
            className="inline-form"
            onSubmit={props.submit.bind(
              null,
              formKey,
              "accept_configuration_proposal",
            )}
          >
            <input
              type="hidden"
              name="proposalId"
              value={proposal.proposalId}
            />
            <Button type="submit" variant="primary" disabled={props.busy}>
              {messages.acceptAndPublish}
            </Button>
          </form>
          <form
            className="inline-form"
            onSubmit={props.submit.bind(
              null,
              formKey,
              "dismiss_configuration_proposal",
            )}
          >
            <input
              type="hidden"
              name="proposalId"
              value={proposal.proposalId}
            />
            <Button type="submit" disabled={props.busy}>
              {messages.dismiss}
            </Button>
          </form>
        </div>
      ) : (
        <p role="status">{messages.waitingForDecision}</p>
      )}
      <MutationFeedback mutation={props.mutation} formKey={formKey} />
    </article>
  );
}

function InstructionsSection(props: SectionProps): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const agent = useMessages(AGENT_MESSAGES);
  const revision = props.definition.currentRevision;
  const formKey = `instructions:${props.definition.agentDefinitionId}`;
  return (
    <section
      className="agent-section"
      aria-labelledby="agent-instructions-title"
    >
      <h3 id="agent-instructions-title">{agent.instructions}</h3>
      {props.canConfigure ? (
        <DocumentEditor
          formKey={formKey}
          operation="publish_agent_definition_revision"
          hidden={[
            {
              name: "agentDefinitionId",
              value: props.definition.agentDefinitionId,
            },
            { name: "expectedRevision", value: String(revision.revision) },
            ...revision.requestedCapabilities.map(hiddenCapabilityField),
            ...revision.skillRefs.map(hiddenSkillRefField),
          ]}
          fieldName="instructions"
          label={agent.instructions}
          labelHidden
          submitLabel={messages.publishInstructions}
          currentBody={revision.instructions}
          currentRevision={revision.revision}
          rows={10}
          submit={props.submit}
          mutation={props.mutation}
          busy={props.busy}
          history={{
            target: {
              kind: "agent_definition",
              id: props.definition.agentDefinitionId,
            },
            load: props.loadRevisions,
          }}
        />
      ) : (
        <pre className="agent-document-preview">{revision.instructions}</pre>
      )}
      <PendingActivations {...props} />
      <AttachedSkills {...props} />
    </section>
  );
}

/**
 * Publishing records a version; it does not change what a running agent uses.
 * Each assignment shows its own Active version against the Published one, so
 * an update that has not been adopted is visible rather than silent.
 */
function PendingActivations(props: SectionProps): React.ReactNode {
  const installations = activeInstallationsForDefinition(
    props.snapshot,
    props.definition.agentDefinitionId,
  );
  const messages = useMessages(MESSAGES);
  if (installations.length === 0) return null;
  const published = props.definition.currentRevision.revision;
  return (
    <div className="agent-activation">
      <h4>{messages.versions}</h4>
      <dl className="agent-facts">
        <dt>{messages.published}</dt>
        <dd>{messages.version(published)}</dd>
        {installations.map((installation) => (
          <ActivationRow
            key={installation.installationId}
            {...props}
            installation={installation}
          />
        ))}
      </dl>
    </div>
  );
}

function ActivationRow(
  props: SectionProps & {
    readonly installation: AgentInstallation;
  },
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const published = props.definition.currentRevision.revision;
  const active = props.installation.definitionRevision;
  const scope =
    props.installation.areaAssignments.length === 0
      ? messages.thisAssignment
      : installationAreaNames(props.snapshot, props.installation);
  const updateAvailable = active !== published;
  // Publishing does not change a running agent: an assignment keeps its
  // version until someone activates the update.
  return (
    <>
      <dt>{scope}</dt>
      <dd className="agent-activation-row">
        {messages.version(active)}
        {updateAvailable ? (
          <>
            <StatusChip
              status={{ kind: "warning", label: messages.updateAvailable }}
            />
            <ActivateUpdateForm {...props} />
          </>
        ) : null}
      </dd>
    </>
  );
}

function ActivateUpdateForm(
  props: SectionProps & {
    readonly installation: AgentInstallation;
  },
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const revision = props.definition.currentRevision;
  const formKey = `activate:${props.installation.installationId}`;
  if (!props.canConfigure) {
    return <p className="empty-state">{messages.ownerActivates}</p>;
  }
  return (
    <form
      className="inline-form"
      onSubmit={props.submit.bind(
        null,
        formKey,
        "activate_agent_definition_revision",
      )}
    >
      <input
        type="hidden"
        name="installationId"
        value={props.installation.installationId}
      />
      <input
        type="hidden"
        name="expectedDefinitionRevision"
        value={props.installation.definitionRevision}
      />
      <input
        type="hidden"
        name="definitionRevision"
        value={revision.revision}
      />
      {revision.skillRefs.map((ref) => (
        <input key={ref.skillId} type="hidden" {...hiddenSkillRefField(ref)} />
      ))}
      <Button type="submit" disabled={props.busy}>
        {messages.activateUpdate}
      </Button>
      <MutationFeedback mutation={props.mutation} formKey={formKey} />
    </form>
  );
}

/**
 * The preferences this merchant has accepted, and where each one applies.
 *
 * A revoked preference stays listed with the date it was withdrawn, because a
 * bare list of active ones would hide what an agent used to be told.
 */
function hiddenCapabilityField(capability: string): {
  readonly name: string;
  readonly value: string;
} {
  return { name: "requestedCapabilities", value: capability };
}

function hiddenSkillRefField(ref: AgentSkillRef): {
  readonly name: string;
  readonly value: string;
} {
  return { name: "skillRefs", value: `${ref.skillId}@${ref.revision}` };
}

/**
 * Renders the hidden fields that carry a definition's complete skill set into
 * a publication. Attaching or detaching a skill publishes a new revision, so
 * every submission must restate the whole set.
 */
function skillRefFields(refs: readonly AgentSkillRef[]): React.ReactNode {
  return refs.map((ref) => (
    <input
      key={ref.skillId}
      type="hidden"
      name="skillRefs"
      value={`${ref.skillId}@${ref.revision}`}
    />
  ));
}

function AttachedSkills(props: SectionProps): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const agent = useMessages(AGENT_MESSAGES);
  const refs = attachedSkillRefs(props.definition);
  const attached = refs
    .map((ref) => skillById(props.snapshot, ref.skillId))
    .filter((skill): skill is Skill => skill !== null);
  const available = props.snapshot.skills.filter(
    (skill) =>
      skill.lifecycle === "published" &&
      !refs.some((ref) => ref.skillId === skill.skillId),
  );
  return (
    <div className="agent-skills">
      <h4>{messages.skills}</h4>
      {attached.length === 0 ? (
        <p className="empty-state">{messages.noSkillsAttached}</p>
      ) : (
        <ul className="agent-rows">
          {attached.map((skill) => (
            <li className="agent-row" key={skill.skillId}>
              <div className="agent-row-main">
                <h5>{skill.title}</h5>
                <TechnicalDetails summary={agent.showContents}>
                  <pre className="agent-document-preview">
                    {skill.currentRevision.markdownBody}
                  </pre>
                </TechnicalDetails>
              </div>
              {props.canConfigure ? (
                <DetachSkillForm {...props} refs={refs} skill={skill} />
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {props.canConfigure && available.length > 0 ? (
        <AttachSkillForm {...props} refs={refs} available={available} />
      ) : null}
    </div>
  );
}

function AttachSkillForm(
  props: SectionProps & {
    readonly refs: readonly AgentSkillRef[];
    readonly available: readonly Skill[];
  },
): React.ReactNode {
  const [selectedId, setSelectedId] = React.useState(
    props.available[0]?.skillId ?? "",
  );
  const selected =
    props.available.find((skill) => skill.skillId === selectedId) ??
    props.available[0] ??
    null;
  const messages = useMessages(MESSAGES);
  const formKey = `skill-attach:${props.definition.agentDefinitionId}`;
  if (selected === null) return null;
  const revision = props.definition.currentRevision;
  return (
    <form
      className="inline-form"
      onSubmit={props.submit.bind(
        null,
        formKey,
        "publish_agent_definition_revision",
      )}
    >
      <input
        type="hidden"
        name="agentDefinitionId"
        value={props.definition.agentDefinitionId}
      />
      <input type="hidden" name="expectedRevision" value={revision.revision} />
      <input type="hidden" name="instructions" value={revision.instructions} />
      {revision.requestedCapabilities.map((capability) => (
        <input
          key={capability}
          type="hidden"
          {...hiddenCapabilityField(capability)}
        />
      ))}
      {skillRefFields(props.refs)}
      <input
        type="hidden"
        name="skillRefs"
        value={`${selected.skillId}@${selected.currentRevision.revision}`}
      />
      <label>
        <span>{messages.skill}</span>
        <Select.Root
          name="skillSelection"
          items={props.available.map((skill) => ({
            value: skill.skillId,
            label: skill.title,
          }))}
          value={selected.skillId}
          onValueChange={selectValue.bind(null, setSelectedId)}
        >
          <Select.Trigger>
            <Select.Value />
          </Select.Trigger>
          <Select.Popup>
            {props.available.map((skill) => (
              <Select.Item key={skill.skillId} value={skill.skillId}>
                {skill.title}
              </Select.Item>
            ))}
          </Select.Popup>
        </Select.Root>
      </label>
      <Button type="submit" disabled={props.busy}>
        {messages.attachSkill}
      </Button>
      <MutationFeedback mutation={props.mutation} formKey={formKey} />
    </form>
  );
}

function DetachSkillForm(
  props: SectionProps & {
    readonly refs: readonly AgentSkillRef[];
    readonly skill: Skill;
  },
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const formKey = `skill-detach:${props.definition.agentDefinitionId}:${props.skill.skillId}`;
  const revision = props.definition.currentRevision;
  const remaining = props.refs.filter(
    (ref) => ref.skillId !== props.skill.skillId,
  );
  return (
    <form
      className="inline-form"
      onSubmit={props.submit.bind(
        null,
        formKey,
        "publish_agent_definition_revision",
      )}
    >
      <input
        type="hidden"
        name="agentDefinitionId"
        value={props.definition.agentDefinitionId}
      />
      <input type="hidden" name="expectedRevision" value={revision.revision} />
      <input type="hidden" name="instructions" value={revision.instructions} />
      {revision.requestedCapabilities.map((capability) => (
        <input
          key={capability}
          type="hidden"
          {...hiddenCapabilityField(capability)}
        />
      ))}
      {skillRefFields(remaining)}
      <Button type="submit" disabled={props.busy}>
        {messages.remove}
        <span className="visually-hidden"> {props.skill.title}</span>
      </Button>
      <MutationFeedback mutation={props.mutation} formKey={formKey} />
    </form>
  );
}

function selectValue(
  setValue: React.Dispatch<React.SetStateAction<string>>,
  value: string | null,
): void {
  if (value !== null) setValue(value);
}

function ToolsSection(props: SectionProps): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const revision = props.definition.currentRevision;
  const installations = installationsForDefinition(
    props.snapshot,
    props.definition.agentDefinitionId,
  );
  const formKey = `capabilities:${props.definition.agentDefinitionId}`;
  return (
    <section className="agent-section" aria-labelledby="agent-tools-title">
      <h3 id="agent-tools-title">{messages.toolsAndAccess}</h3>
      {props.canConfigure ? (
        <form
          className="stacked-form"
          key={`capabilities-${revision.revision}`}
          onSubmit={props.submit.bind(
            null,
            formKey,
            "publish_agent_definition_revision",
          )}
        >
          <input
            type="hidden"
            name="agentDefinitionId"
            value={props.definition.agentDefinitionId}
          />
          <input
            type="hidden"
            name="expectedRevision"
            value={revision.revision}
          />
          <input
            type="hidden"
            name="instructions"
            value={revision.instructions}
          />
          {skillRefFields(revision.skillRefs)}
          <CapabilityChoices
            name="requestedCapabilities"
            capabilities={agentCapabilities()}
            selected={revision.requestedCapabilities}
            disabled={props.busy}
          />
          <Button type="submit" disabled={props.busy}>
            {messages.saveRequestedPermissions}
          </Button>
        </form>
      ) : (
        <div className="chip-list">
          {revision.requestedCapabilities.length === 0 ? (
            <p className="empty-state">{messages.requestsNoPermissions}</p>
          ) : (
            revision.requestedCapabilities.map((capability) => (
              <StatusChip
                key={capability}
                status={{ kind: "neutral", label: capabilityLabel(capability) }}
              />
            ))
          )}
        </div>
      )}
      <MutationFeedback mutation={props.mutation} formKey={formKey} />
      <div className="agent-access">
        <h4>{messages.assignments}</h4>
        {installations.length === 0 ? (
          <p className="empty-state">{messages.noAssignments}</p>
        ) : (
          <ul className="agent-rows">
            {installations.map(
              renderInstallationAccess.bind(
                null,
                props.snapshot,
                messages,
                revision.requestedCapabilities,
              ),
            )}
          </ul>
        )}
        {props.canConfigure ? <AssignAgentForm {...props} /> : null}
      </div>
    </section>
  );
}

function renderInstallationAccess(
  snapshot: AgentOperationsSnapshot,
  messages: DetailMessages,
  requested: readonly string[],
  installation: AgentInstallation,
): React.ReactNode {
  const missing = requested.filter(
    (capability) => !installation.grantedCapabilities.includes(capability),
  );
  return (
    <li className="agent-row" key={installation.installationId}>
      <div className="agent-row-main">
        <h5>{installationAreaNames(snapshot, installation)}</h5>
        <p>
          {installation.areaAssignments
            .map((assignment) => assignment.responsibility)
            .join("; ") || messages.noResponsibility}
        </p>
        <div className="chip-list">
          {installation.grantedCapabilities.map((capability) => (
            <StatusChip
              key={capability}
              status={{ kind: "success", label: capabilityLabel(capability) }}
            />
          ))}
          {missing.map((capability) => (
            <StatusChip
              key={capability}
              status={{
                kind: "warning",
                label: messages.notGranted(capabilityLabel(capability)),
              }}
            />
          ))}
        </div>
      </div>
    </li>
  );
}

function AssignAgentForm(props: SectionProps): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const formKey = `assign:${props.definition.agentDefinitionId}`;
  const requested = props.definition.currentRevision.requestedCapabilities.map(
    buildCapabilityChoice,
  );
  const scopes = props.snapshot.responsibilityScopes
    .filter((scope) => scope.lifecycle === "published")
    .map((scope) => ({ value: scope.scopeId, label: scope.scopeId }));
  return (
    <form
      className="stacked-form"
      onSubmit={submitAssignment.bind(null, props, formKey)}
    >
      <h5>{messages.assignThisAgent}</h5>
      <ActiveAreaField areas={props.snapshot.areas} />
      <label>
        <span>{messages.publishedScope}</span>
        <Select.Root name="scopeIds" multiple items={scopes} defaultValue={[]}>
          <Select.Trigger>
            <Select.Value />
          </Select.Trigger>
          <Select.Popup>
            {scopes.map((scope) => (
              <Select.Item key={scope.value} value={scope.value}>
                {scope.label}
              </Select.Item>
            ))}
          </Select.Popup>
        </Select.Root>
      </label>
      <label>
        <span>{messages.responsibility}</span>
        <input
          name="responsibility"
          required
          minLength={2}
          defaultValue={props.definition.purpose}
        />
      </label>
      <CapabilityChoices
        name="grantedCapabilities"
        capabilities={requested}
        selected="all"
        disabled={props.busy}
      />
      <Button type="submit" disabled={props.busy}>
        {messages.assignAgent}
      </Button>
      <MutationFeedback mutation={props.mutation} formKey={formKey} />
    </form>
  );
}

function submitAssignment(
  props: SectionProps,
  formKey: string,
  event: React.FormEvent<HTMLFormElement>,
): void {
  event.preventDefault();
  const values = new FormData(event.currentTarget);
  const areaId = readFormText(values, "areaId");
  const responsibility = readFormText(values, "responsibility");
  const scopeIds = readFormList(values, "scopeIds");
  const granted = readFormList(values, "grantedCapabilities");
  if (areaId === null || responsibility === null) return;
  const steps: readonly AgentOperationStep[] = [
    {
      kind: "install_agent",
      build: (current) => {
        const area = current.areas.find(
          (candidate) =>
            candidate.areaId === areaId && candidate.lifecycle === "active",
        );
        if (area === undefined) return null;
        return {
          kind: "install_agent",
          agentDefinitionId: props.definition.agentDefinitionId,
          definitionRevision: props.definition.currentRevision.revision,
          areaId: area.areaId,
          responsibility,
          scopeIds,
          policyRevision: 1,
          grantedCapabilities: granted,
        };
      },
    },
  ];
  void props.run(
    formKey,
    currentMessages().agentAssigned,
    props.snapshot,
    steps,
    event.currentTarget,
  );
}

function TriggersSection(props: SectionProps): React.ReactNode {
  const installations = activeInstallationsForDefinition(
    props.snapshot,
    props.definition.agentDefinitionId,
  );
  const cues = agentCueBindings(
    props.snapshot,
    props.definition.agentDefinitionId,
  );
  const schedules = agentScheduleBindings(
    props.snapshot,
    props.definition.agentDefinitionId,
  );
  const messages = useMessages(MESSAGES);
  const canAdd = props.canConfigure && installations.length > 0;
  const [adding, setAdding] = React.useState(false);
  const [kind, setKind] = React.useState<TriggerKind | null>(null);
  const signalKey = signalFormKey(props.definition.agentDefinitionId);
  const scheduleKey = scheduleFormKey(props.definition.agentDefinitionId);
  // A trigger that was added closes the drawer; the list shows it. A drawer
  // opened later keeps the same finished mutation and stays open.
  React.useEffect(() => {
    if (
      props.mutation.kind === "succeeded" &&
      (props.mutation.formKey === signalKey ||
        props.mutation.formKey === scheduleKey)
    )
      setAdding(false);
  }, [props.mutation, signalKey, scheduleKey]);
  return (
    <section className="agent-section" aria-labelledby="agent-triggers-title">
      <div className="agent-section-heading">
        <h3 id="agent-triggers-title">{messages.triggers}</h3>
        {canAdd ? (
          <Button
            type="button"
            aria-haspopup="dialog"
            onClick={() => {
              setKind(null);
              setAdding(true);
            }}
          >
            {messages.addTrigger}
          </Button>
        ) : null}
      </div>
      {cues.length === 0 && schedules.length === 0 ? (
        <p className="empty-state">{messages.noAutomaticTriggers}</p>
      ) : (
        <ul className="agent-rows">
          {cues.map(renderCueTrigger.bind(null, props))}
          {schedules.map(renderScheduleTrigger.bind(null, props))}
        </ul>
      )}
      {!props.canConfigure ? null : installations.length === 0 ? (
        <p className="empty-state">{messages.assignBeforeTriggers}</p>
      ) : adding || props.mutation.kind !== "succeeded" ? null : (
        <>
          <MutationFeedback mutation={props.mutation} formKey={signalKey} />
          <MutationFeedback mutation={props.mutation} formKey={scheduleKey} />
        </>
      )}
      <SideDrawer
        open={canAdd && adding}
        title={messages.addTrigger}
        close={setAdding.bind(null, false)}
      >
        <div className="side-drawer-body">
          <fieldset className="agent-trigger-kind">
            <legend>{messages.whenShouldRun}</legend>
            {TRIGGER_KINDS.map((choice) => (
              <label key={choice}>
                <input
                  type="radio"
                  name="triggerKind"
                  value={choice}
                  checked={kind === choice}
                  onChange={setKind.bind(null, choice)}
                />
                <span>{messages.triggerKind[choice]}</span>
              </label>
            ))}
          </fieldset>
          {kind === "signal" ? (
            <AddSignalForm {...props} installations={installations} />
          ) : kind === "schedule" ? (
            <AddScheduleForm {...props} installations={installations} />
          ) : null}
        </div>
      </SideDrawer>
    </section>
  );
}

type TriggerKind = "signal" | "schedule";

const TRIGGER_KINDS: readonly TriggerKind[] = ["signal", "schedule"];

function signalFormKey(agentDefinitionId: string): string {
  return `trigger-signal:${agentDefinitionId}`;
}

function scheduleFormKey(agentDefinitionId: string): string {
  return `trigger-schedule:${agentDefinitionId}`;
}

function RunNowSection(props: SectionProps): React.ReactNode {
  const messages = useMessages(MESSAGES);
  if (!props.canConfigure) return null;
  const installations = activeInstallationsForDefinition(
    props.snapshot,
    props.definition.agentDefinitionId,
  );
  return (
    <section className="agent-section" aria-labelledby="agent-run-now-title">
      <h3 id="agent-run-now-title">{messages.runNow}</h3>
      {installations.length === 0 ? (
        <p className="empty-state">{messages.assignBeforeRun}</p>
      ) : (
        <RunNowForm {...props} installations={installations} />
      )}
    </section>
  );
}

function RunNowForm(
  props: SectionProps & {
    readonly installations: readonly AgentInstallation[];
  },
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const formKey = `manual-run:${props.definition.agentDefinitionId}`;
  const budgets = props.installations
    .map((installation) =>
      props.snapshot.governance.find(
        (entry) => entry.installationId === installation.installationId,
      ),
    )
    .filter((entry) => entry !== undefined);
  return (
    <form
      className="stacked-form"
      onSubmit={props.submit.bind(null, formKey, "dispatch_manual_run")}
    >
      <p>
        {budgets[0] === undefined
          ? messages.workspaceBudget
          : messages.sessionBudget(
              formatTokens(budgets[0].maxSessionBudgetTokens),
            )}
      </p>
      <AssignmentTargetFields
        snapshot={props.snapshot}
        installations={props.installations}
      />
      <label>
        <span>{messages.whatShouldRunDo}</span>
        <textarea name="instructionBody" required minLength={2} rows={4} />
      </label>
      <Button type="submit" disabled={props.busy}>
        {messages.runNow}
      </Button>
      <MutationFeedback mutation={props.mutation} formKey={formKey} />
    </form>
  );
}

function renderCueTrigger(
  props: SectionProps,
  binding: CueBinding,
): React.ReactNode {
  return renderTriggerRow(props, {
    bindingId: binding.bindingId,
    title: cueTriggerWithSource(binding),
    enabled: binding.enabled,
    revision: binding.revision,
    instructionBody: binding.instructionBody,
    updateKind: "update_cue_binding",
  });
}

function renderScheduleTrigger(
  props: SectionProps,
  binding: ScheduleBinding,
): React.ReactNode {
  return renderTriggerRow(props, {
    bindingId: binding.bindingId,
    title:
      binding.spec.cadence === "hourly"
        ? scheduleSpecLabel(binding.spec)
        : `${scheduleSpecLabel(binding.spec)} · ${binding.spec.timezone}`,
    enabled: binding.enabled,
    revision: binding.revision,
    instructionBody: binding.instructionBody,
    updateKind: "update_schedule_binding",
  });
}

const CADENCES = ["hourly", "daily", "weekly"] as const;

function renderTriggerRow(
  props: SectionProps,
  row: {
    readonly bindingId: string;
    readonly title: string;
    readonly enabled: boolean;
    readonly revision: number;
    readonly instructionBody: string | null;
    readonly updateKind: "update_cue_binding" | "update_schedule_binding";
  },
): React.ReactNode {
  const messages = currentMessages();
  const formKey = `trigger:${row.bindingId}`;
  return (
    <li className="agent-row" key={row.bindingId}>
      <div className="agent-row-main">
        <h5>{row.title}</h5>
        {row.instructionBody === null ? null : <p>{row.instructionBody}</p>}
      </div>
      {/* "Turn off" says that a trigger is on: only "Off" needs a mark. */}
      {row.enabled ? null : (
        <StatusChip status={{ kind: "neutral", label: messages.off }} />
      )}
      {props.canConfigure ? (
        <form
          className="inline-form"
          onSubmit={props.submit.bind(null, formKey, row.updateKind)}
        >
          <input type="hidden" name="bindingId" value={row.bindingId} />
          <input type="hidden" name="expectedRevision" value={row.revision} />
          <input type="hidden" name="enabled" value={String(!row.enabled)} />
          {row.instructionBody === null ? null : (
            <input
              type="hidden"
              name="instructionBody"
              value={row.instructionBody}
            />
          )}
          <Button type="submit" disabled={props.busy}>
            {row.enabled ? messages.turnOff : messages.turnOn}
          </Button>
        </form>
      ) : null}
      <MutationFeedback mutation={props.mutation} formKey={formKey} />
    </li>
  );
}

function AddSignalForm(
  props: SectionProps & {
    readonly installations: readonly AgentInstallation[];
  },
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const cues = cueChoices();
  const formKey = signalFormKey(props.definition.agentDefinitionId);
  return (
    <form
      className="stacked-form"
      onSubmit={props.submit.bind(null, formKey, "configure_cue_binding")}
    >
      <input type="hidden" name="cueSource" value="commerce" />
      <input type="hidden" name="enabled" value="true" />
      <label>
        <span>{messages.signal}</span>
        <Select.Root
          name="cueEventType"
          items={cues}
          defaultValue={cues[0]?.value}
        >
          <Select.Trigger>
            <Select.Value />
          </Select.Trigger>
          <Select.Popup>
            {cues.map((choice) => (
              <Select.Item key={choice.value} value={choice.value}>
                {choice.label}
              </Select.Item>
            ))}
          </Select.Popup>
        </Select.Root>
      </label>
      <AssignmentTargetFields
        snapshot={props.snapshot}
        installations={props.installations}
      />
      <label>
        <span>{messages.whenItFires}</span>
        <textarea
          name="instructionBody"
          rows={3}
          placeholder={messages.signalPlaceholder}
        />
      </label>
      <Button type="submit" disabled={props.busy}>
        {messages.addSignalTrigger}
      </Button>
      <MutationFeedback mutation={props.mutation} formKey={formKey} />
    </form>
  );
}

function AddScheduleForm(
  props: SectionProps & {
    readonly installations: readonly AgentInstallation[];
  },
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const agent = useMessages(AGENT_MESSAGES);
  const cadences = CADENCES.map((value) => ({
    value,
    label: messages.cadences[value],
  }));
  const weekdays = agent.weekday;
  const formKey = scheduleFormKey(props.definition.agentDefinitionId);
  const [cadence, setCadence] = React.useState<"hourly" | "daily" | "weekly">(
    "daily",
  );
  return (
    <form
      className="stacked-form"
      onSubmit={props.submit.bind(null, formKey, "configure_schedule_binding")}
    >
      <input type="hidden" name="enabled" value="true" />
      <label>
        <span>{messages.cadence}</span>
        <Select.Root
          name="cadence"
          items={cadences}
          value={cadence}
          onValueChange={selectCadence.bind(null, setCadence)}
        >
          <Select.Trigger>
            <Select.Value />
          </Select.Trigger>
          <Select.Popup>
            {cadences.map((choice) => (
              <Select.Item key={choice.value} value={choice.value}>
                {choice.label}
              </Select.Item>
            ))}
          </Select.Popup>
        </Select.Root>
      </label>
      {cadence === "hourly" ? (
        <label>
          <span>{messages.minuteOfHour}</span>
          <input
            name="minuteOfHour"
            type="number"
            min={0}
            max={59}
            defaultValue="0"
            required
          />
        </label>
      ) : (
        <>
          {cadence === "weekly" ? (
            <label>
              <span>{messages.dayOfWeek}</span>
              <Select.Root name="weekday" items={weekdays} defaultValue="mon">
                <Select.Trigger>
                  <Select.Value />
                </Select.Trigger>
                <Select.Popup>
                  {Object.entries(weekdays).map(([value, label]) => (
                    <Select.Item key={value} value={value}>
                      {label}
                    </Select.Item>
                  ))}
                </Select.Popup>
              </Select.Root>
            </label>
          ) : null}
          <label>
            <span>{messages.timeOfDay}</span>
            <input name="timeOfDay" type="time" defaultValue="07:00" required />
          </label>
          <label>
            <span>{messages.timezone}</span>
            <input name="timezone" defaultValue={defaultTimeZone()} required />
          </label>
        </>
      )}
      <AssignmentTargetFields
        snapshot={props.snapshot}
        installations={props.installations}
      />
      <label>
        <span>{messages.whenItFires}</span>
        <textarea
          name="instructionBody"
          rows={3}
          placeholder={messages.schedulePlaceholder}
        />
      </label>
      <Button type="submit" disabled={props.busy}>
        {messages.addSchedule}
      </Button>
      <MutationFeedback mutation={props.mutation} formKey={formKey} />
    </form>
  );
}

function selectCadence(
  setCadence: React.Dispatch<
    React.SetStateAction<"hourly" | "daily" | "weekly">
  >,
  value: string | null,
): void {
  if (value === "hourly" || value === "daily" || value === "weekly")
    setCadence(value);
}

function defaultTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone ?? "UTC";
  } catch {
    return "UTC";
  }
}

function AssignmentTargetFields(props: {
  readonly snapshot: AgentOperationsSnapshot;
  readonly installations: readonly AgentInstallation[];
}): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const [selectedId, setSelectedId] = React.useState(
    props.installations[0]?.installationId ?? "",
  );
  const selected =
    props.installations.find(
      (installation) => installation.installationId === selectedId,
    ) ??
    props.installations[0] ??
    null;
  if (selected === null) return null;
  const areaId = selected.areaAssignments[0]?.areaId ?? "";
  const scopeIds = selected.areaAssignments[0]?.scopeIds ?? [];
  if (props.installations.length === 1) {
    return (
      <>
        <input
          type="hidden"
          name="installationId"
          value={selected.installationId}
        />
        <input type="hidden" name="areaId" value={areaId} />
        {scopeIds.map((scopeId) => (
          <input key={scopeId} type="hidden" name="scopeIds" value={scopeId} />
        ))}
      </>
    );
  }
  return (
    <>
      <label>
        <span>{messages.assignment}</span>
        <Select.Root
          name="installationId"
          items={props.installations.map((installation) => ({
            value: installation.installationId,
            label: installationAreaNames(props.snapshot, installation),
          }))}
          value={selected.installationId}
          onValueChange={selectValue.bind(null, setSelectedId)}
        >
          <Select.Trigger>
            <Select.Value />
          </Select.Trigger>
          <Select.Popup>
            {props.installations.map((installation) => (
              <Select.Item
                key={installation.installationId}
                value={installation.installationId}
              >
                {installationAreaNames(props.snapshot, installation)}
              </Select.Item>
            ))}
          </Select.Popup>
        </Select.Root>
      </label>
      <input type="hidden" name="areaId" value={areaId} />
      {scopeIds.map((scopeId) => (
        <input key={scopeId} type="hidden" name="scopeIds" value={scopeId} />
      ))}
    </>
  );
}

function LimitsSection(props: SectionProps): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const installations = activeInstallationsForDefinition(
    props.snapshot,
    props.definition.agentDefinitionId,
  );
  return (
    <section className="agent-section" aria-labelledby="agent-limits-title">
      <h3 id="agent-limits-title">{messages.limits}</h3>
      {installations.length === 0 ? (
        <p className="empty-state">{messages.assignToConfigureLimits}</p>
      ) : (
        installations.map(renderBudgetForm.bind(null, props))
      )}
    </section>
  );
}

function renderBudgetForm(
  props: SectionProps,
  installation: AgentInstallation,
): React.ReactNode {
  const governance =
    props.snapshot.governance.find(
      (entry) => entry.installationId === installation.installationId,
    ) ?? null;
  const messages = currentMessages();
  const formKey = `budget:${installation.installationId}`;
  const label = installationAreaNames(props.snapshot, installation);
  if (!props.canConfigure) {
    return (
      <p key={installation.installationId}>
        {label}:{" "}
        {governance === null
          ? messages.usesWorkspaceBudget
          : messages.tokensPerSession(
              formatTokens(governance.maxSessionBudgetTokens),
            )}
      </p>
    );
  }
  return (
    <form
      className="inline-form"
      key={`${installation.installationId}-${governance?.revision ?? 0}`}
      onSubmit={props.submit.bind(
        null,
        formKey,
        "configure_installation_governance",
      )}
    >
      <input
        type="hidden"
        name="installationId"
        value={installation.installationId}
      />
      <label>
        <span>{messages.maxTokensPerSession(label)}</span>
        <input
          name="maxSessionBudgetTokens"
          type="number"
          min={1}
          required
          defaultValue={
            governance === null ? "" : String(governance.maxSessionBudgetTokens)
          }
        />
      </label>
      <Button type="submit" disabled={props.busy}>
        {messages.saveBudget}
      </Button>
      <MutationFeedback mutation={props.mutation} formKey={formKey} />
    </form>
  );
}
