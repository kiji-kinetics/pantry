import React from "react";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import type { SimulatorState } from "./simulator-state";

type Proposal = SimulatorState["workspace"]["scenarioSaveProposal"];

const MESSAGES = defineMessages({
  en: {
    dialog: "Review agent scenario save",
    eyebrow: "Agent prepared copy",
    heading: "Review and save this scenario",
    shiftScenario: "Shift scenario",
    productionScenario: "Production scenario",
    copyId: "Copy ID",
    fingerprint: "Source fingerprint",
    payload: "Frozen payload",
    bytes: (bytes: number) => `${bytes} bytes`,
    adminRequired: "Workspace admin access is required to confirm this save.",
    dismiss: "Dismiss",
    button: {
      none: "Confirm save",
      prepared: "Confirm save",
      saving: "Saving…",
      "outcome-unknown": "Resume exact save",
      "saved-readback-failed": "Resume exact save",
      "failed-before-save": "Save unavailable",
      verified: "Saved and verified",
    } satisfies Record<Proposal["kind"], string>,
  },
  ja: {
    dialog: "エージェントのシナリオ保存を確認",
    eyebrow: "エージェントが用意したコピー",
    heading: "このシナリオを確認して保存",
    shiftScenario: "シフトのシナリオ",
    productionScenario: "製造のシナリオ",
    copyId: "コピーID",
    fingerprint: "元データのフィンガープリント",
    payload: "固定したデータ",
    bytes: (bytes) => `${bytes}バイト`,
    adminRequired:
      "この保存を確定するには、ワークスペースの管理者権限が必要です。",
    dismiss: "閉じる",
    button: {
      none: "保存を確定",
      prepared: "保存を確定",
      saving: "保存中…",
      "outcome-unknown": "同じ保存を再開",
      "saved-readback-failed": "同じ保存を再開",
      "failed-before-save": "保存できません",
      verified: "保存して確認済み",
    },
  },
});

/** The dialog where a person confirms a scenario copy that the agent prepared. */
export function AgentScenarioSave(
  props: Readonly<{
    proposal: Proposal;
    canConfirm: boolean;
    confirm(): void;
    dismiss(): void;
  }>,
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const { proposal } = props;
  if (proposal.kind === "none") return null;
  return (
    <section
      className="bakery-agent-scenario-save"
      role="dialog"
      aria-label={messages.dialog}
    >
      <p className="bakery-agent-scenario-save__eyebrow">{messages.eyebrow}</p>
      <h2>{messages.heading}</h2>
      <p>
        <strong>{proposal.manifest.name}</strong> ·{" "}
        {proposal.manifest.kind === "scenario"
          ? messages.shiftScenario
          : messages.productionScenario}
      </p>
      <p>{proposal.payload.copy.note}</p>
      <dl>
        <dt>{messages.copyId}</dt>
        <dd>{proposal.manifest.id}</dd>
        <dt>{messages.fingerprint}</dt>
        <dd>
          <code>{proposal.manifest.sourceFingerprint}</code>
        </dd>
        <dt>{messages.payload}</dt>
        <dd>
          {messages.bytes(proposal.manifest.bytes)} ·{" "}
          <code>{proposal.manifest.digest}</code>
        </dd>
      </dl>
      {(proposal.kind === "outcome-unknown" ||
        proposal.kind === "saving" ||
        proposal.kind === "saved-readback-failed" ||
        proposal.kind === "failed-before-save" ||
        proposal.kind === "verified") && (
        <p role="status">{proposal.message}</p>
      )}
      {!props.canConfirm && <p>{messages.adminRequired}</p>}
      <div className="bakery-agent-scenario-save__actions">
        <button
          type="button"
          className="bakery-agent-scenario-save__confirm"
          disabled={
            proposal.kind === "saving" ||
            proposal.kind === "failed-before-save" ||
            proposal.kind === "verified" ||
            !props.canConfirm
          }
          onClick={props.confirm}
        >
          {messages.button[proposal.kind]}
        </button>
        <button
          type="button"
          disabled={
            proposal.kind === "saving" ||
            proposal.kind === "outcome-unknown" ||
            proposal.kind === "saved-readback-failed"
          }
          onClick={props.dismiss}
        >
          {messages.dismiss}
        </button>
      </div>
    </section>
  );
}
