import { Select } from "@kiji-kinetics/ui/select";
import React from "react";
import {
  parseMailRelationshipLookup,
  type MailRelationshipLookup,
  type MailRelationshipPreview,
  type MailSupplierCandidate,
} from "@kiji-kinetics/control-api";
import { isRecord, assertNever } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { controlWrite } from "@kiji-kinetics/control/portal/control-client";
import { mailAnswer } from "./api";
import {
  parseRelationshipPreview,
  parseSuppliers,
} from "@kiji-kinetics/control-api/portal/mail-relationship";
import { inboxText } from "./inbox-messages";

const RELATIONSHIP_TEXT = defineMessages({
  en: {
    cancel: "Cancel correction",
    rejectProposal: "Reject proposal",
    close: "Close correction",
    choose:
      "Choose a supplier registered to this sender, then enter its purchase request reference. This changes this reply's association.",
    noSupplier:
      "No authorized supplier matches this sender. Add the supplier on the Purchasing page, then try again.",
    supplierRecord: "Supplier record",
    reference: "Purchase request reference",
    preview: "Preview purchasing link",
    evidence: "Current purchasing evidence",
    purchaseRequest: (id: string) => `· Purchase request ${id}`,
    writeReplacement:
      "Write a replacement reply using these facts. The recipient and conversation stay fixed. Saving requires a new review before sending.",
    replacement: "Replacement reply",
    save: "Save corrected draft",
    pending: {
      loading: "Reading current purchasing records…",
      saving: "Saving the corrected reply…",
      rejecting: "Rejecting the proposal…",
    },
    sessionExpired: "Your control session expired. Sign in again.",
    unreadable: "Could not read the purchasing response.",
    problem: {
      unconfirmed:
        "Gmail did not confirm this correction. The earlier reply is blocked from sending. Check Gmail, then reject this proposal.",
      stale:
        "The draft or purchasing records changed. Preview the link again before saving.",
      replyRequired:
        "Write a replacement reply for the corrected purchasing evidence.",
      needsReview:
        "Choose a supplier registered to this sender and one of its current purchase requests.",
      other:
        "Purchasing correction is unavailable. Check mailbox access, purchasing access, and the proposal's state, then refresh work.",
    },
    failed: "Purchasing correction failed. Select Refresh, then try again.",
  },
  ja: {
    cancel: "修正をキャンセル",
    rejectProposal: "提案を却下",
    close: "修正を閉じる",
    choose:
      "この送信者に登録された仕入れ先を選び、その発注依頼の番号を入力してください。この返信の紐付けが変わります。",
    noSupplier:
      "この送信者に一致する、許可済みの仕入れ先はありません。仕入れ先の一覧を更新してから、もう一度お試しください。",
    supplierRecord: "仕入れ先の記録",
    reference: "発注依頼の番号",
    preview: "仕入れの紐付けをプレビュー",
    evidence: "現在の仕入れの根拠",
    purchaseRequest: (id) => `· 発注依頼 ${id}`,
    writeReplacement:
      "これらの事実を使って、差し替えの返信を書いてください。宛先と会話は変わりません。保存すると、送信の前にもう一度確認が必要になります。",
    replacement: "差し替えの返信",
    save: "修正した下書きを保存",
    pending: {
      loading: "現在の仕入れの記録を読み込み中…",
      saving: "修正した返信を保存中…",
      rejecting: "提案を却下中…",
    },
    sessionExpired:
      "セッションの期限が切れました。もう一度ログインしてください。",
    unreadable: "仕入れの応答を読み込めませんでした。",
    problem: {
      unconfirmed:
        "Gmail はこの修正を確認できませんでした。以前の返信は送信できないようにしています。Gmail を確認してから、この提案を却下してください。",
      stale:
        "下書きか仕入れの記録が変わりました。保存する前に、紐付けをもう一度プレビューしてください。",
      replyRequired:
        "修正した仕入れの根拠に合わせて、差し替えの返信を書いてください。",
      needsReview:
        "この送信者に登録された仕入れ先と、その現在の発注依頼の1つを選んでください。",
      other:
        "仕入れの修正を使えません。メールボックスと仕入れへのアクセス、提案の状態を確認してから、作業を更新してください。",
    },
    failed:
      "仕入れの修正に失敗しました。「更新」を選んでから、もう一度お試しください。",
  },
});

function relationshipText(): (typeof RELATIONSHIP_TEXT)["en"] {
  return RELATIONSHIP_TEXT[portalLanguage()];
}

// Purchasing facts and unsaved text live only in this mounted conversation.
type State =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "selecting"; suppliers: readonly MailSupplierCandidate[] }>
  | Readonly<{ kind: "reviewing"; preview: MailRelationshipPreview }>
  | Readonly<{ kind: "saving" }>
  | Readonly<{ kind: "rejecting" }>
  | Readonly<{ kind: "failed"; message: string }>;

type Props = Readonly<{
  organisationId: string;
  proposalId: string;
  onChanged: () => Promise<void>;
  onClose: () => void;
  supplierHref: (supplierId: string) => string;
}>;

export class MailRelationshipCorrection extends React.Component<Props, State> {
  state: State = { kind: "loading" };
  private request: AbortController | null = null;
  private root = React.createRef<HTMLDivElement>();

  componentDidMount(): void {
    void this.load({ kind: "suppliers" });
  }

  componentWillUnmount(): void {
    this.request?.abort();
  }
  componentDidUpdate(_props: Props, previous: State): void {
    if (previous.kind === this.state.kind) return;
    if (this.state.kind === "selecting")
      this.root.current
        ?.querySelector<HTMLButtonElement>('.pantry-select-trigger')
        ?.focus();
    if (this.state.kind === "reviewing")
      this.root.current?.querySelector<HTMLElement>("h5")?.focus();
  }
  private load = async (lookup: MailRelationshipLookup): Promise<void> => {
    this.request?.abort();
    const request = new AbortController();
    this.request = request;
    this.setState({ kind: "loading" });
    try {
      const raw = await relationshipRequest(
        this.props,
        "relationship",
        lookup,
        request.signal,
      );
      if (request.signal.aborted) return;
      if (raw.kind === "suppliers")
        this.setState({
          kind: "selecting",
          suppliers: parseSuppliers(raw.suppliers),
        });
      else
        this.setState({
          kind: "reviewing",
          preview: parseRelationshipPreview(raw),
        });
    } catch (error) {
      if (!request.signal.aborted)
        this.setState({ kind: "failed", message: problem(error) });
    }
  };
  private close = (): void => {
    this.request?.abort();
    this.props.onClose();
  };
  private select = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const lookup = parseMailRelationshipLookup({
      kind: "purchase_request",
      supplierEntryId: form.get("supplier"),
      purchaseRequestId: form.get("purchaseRequestId"),
    });
    if (lookup !== null) void this.load(lookup);
  };
  private save = async (
    event: React.FormEvent<HTMLFormElement>,
  ): Promise<void> => {
    event.preventDefault();
    if (this.state.kind !== "reviewing") return;
    const preview = this.state.preview;
    const body = new FormData(event.currentTarget).get("body");
    if (typeof body !== "string") return;
    this.request?.abort();
    const request = new AbortController();
    this.request = request;
    this.setState({ kind: "saving" });
    try {
      await relationshipRequest(
        this.props,
        "correct",
        {
          version: preview.version,
          snapshotDigest: preview.snapshotDigest,
          relationshipDigest: preview.relationshipDigest,
          challenge: preview.challenge,
          supplierEntryId: preview.supplierEntryId,
          purchaseRequestId: preview.purchaseRequestId,
          body,
        },
        request.signal,
      );
      if (!request.signal.aborted) await this.props.onChanged();
    } catch (error) {
      if (!request.signal.aborted)
        this.setState({ kind: "failed", message: problem(error) });
    }
  };
  private reject = async (): Promise<void> => {
    this.request?.abort();
    const request = new AbortController();
    this.request = request;
    this.setState({ kind: "rejecting" });
    try {
      await relationshipRequest(this.props, "reject", {}, request.signal);
      if (!request.signal.aborted) await this.props.onChanged();
    } catch (error) {
      if (!request.signal.aborted)
        this.setState({ kind: "failed", message: problem(error) });
    }
  };
  render(): React.ReactNode {
    const state = this.state;
    const text = relationshipText();
    return (
      <div
        className="mail-relationship-correction email-review-edit"
        ref={this.root}
      >
        {state.kind === "loading" ||
        state.kind === "saving" ||
        state.kind === "rejecting" ? (
          <p role="status">{pendingMessage(state.kind)}</p>
        ) : null}
        {state.kind === "loading" ? (
          <button type="button" onClick={this.close}>
            {text.cancel}
          </button>
        ) : null}
        {state.kind === "failed" ? (
          <>
            <p role="alert">{state.message}</p>
            <button type="button" onClick={this.reject}>
              {text.rejectProposal}
            </button>
            <button type="button" onClick={this.close}>
              {text.close}
            </button>
          </>
        ) : null}
        {state.kind === "selecting" ? (
          <form onSubmit={this.select}>
            <h5>{inboxText().correctPurchasingLink}</h5>
            <p>{text.choose}</p>
            {state.suppliers.length === 0 ? (
              <p>{text.noSupplier}</p>
            ) : (
              <>
                <label>
                  <span>{text.supplierRecord}</span>
                  <Select.Root
                    name="supplier"
                    required
                    items={state.suppliers.map(supplierItem)}
                    defaultValue={state.suppliers[0]?.entryId ?? null}
                  >
                    <Select.Trigger>
                      <Select.Value />
                    </Select.Trigger>
                    <Select.Popup>
                      {state.suppliers.map(renderSupplier)}
                    </Select.Popup>
                  </Select.Root>
                </label>
                <label>
                  <span>{text.reference}</span>
                  <input
                    name="purchaseRequestId"
                    maxLength={256}
                    required
                    placeholder="PR-A"
                  />
                </label>
                <button className="connection-primary-action" type="submit">
                  {text.preview}
                </button>
              </>
            )}
            <button type="button" onClick={this.close}>
              {text.cancel}
            </button>
          </form>
        ) : null}
        {state.kind === "reviewing" ? (
          <form onSubmit={this.save}>
            <h5 tabIndex={-1}>{text.evidence}</h5>
            <p>
              <a
                href={this.props.supplierHref(state.preview.supplierId)}
                target="_blank"
                rel="noreferrer"
              >
                {state.preview.supplierName}
              </a>{" "}
              {text.purchaseRequest(state.preview.purchaseRequestId)}
            </p>
            <dl>{state.preview.facts.map(renderFact)}</dl>
            <p>{text.writeReplacement}</p>
            <label>
              <span>{text.replacement}</span>
              <textarea name="body" rows={8} maxLength={20_000} required />
            </label>
            <div className="connection-actions">
              <button className="connection-primary-action" type="submit">
                {text.save}
              </button>
              <button type="button" onClick={this.close}>
                {text.cancel}
              </button>
            </div>
          </form>
        ) : null}
      </div>
    );
  }
}

function pendingMessage(
  kind: "loading" | "saving" | "rejecting",
): string {
  const text = relationshipText().pending;
  switch (kind) {
    case "loading":
      return text.loading;
    case "saving":
      return text.saving;
    case "rejecting":
      return text.rejecting;
    default:
      return assertNever(kind);
  }
}

function supplierItem(
  supplier: MailSupplierCandidate,
): Readonly<{ value: string; label: string }> {
  return { value: supplier.entryId, label: supplier.displayName };
}

function renderSupplier(
  supplier: MailSupplierCandidate,
): React.ReactNode {
  return (
    <Select.Item key={supplier.entryId} value={supplier.entryId}>
      {supplier.displayName}
    </Select.Item>
  );
}

function renderFact(
  fact: Readonly<{ label: string; value: string }>,
): React.ReactNode {
  return (
    <div key={fact.label}>
      <dt>{fact.label}</dt>
      <dd>{fact.value}</dd>
    </div>
  );
}

async function relationshipRequest(
  props: Props,
  action: "relationship" | "correct" | "reject",
  body: unknown,
  signal: AbortSignal,
): Promise<Record<string, unknown>> {
  if (!document.cookie.split("; ").some(isCsrfCookie))
    throw new Error(relationshipText().sessionExpired);
  const response = await mailAnswer(
    controlWrite(
      `/v1/control/organisations/${encodeURIComponent(props.organisationId)}/email-replies/${encodeURIComponent(props.proposalId)}/${action}`,
      "POST",
      body,
      signal,
    ),
  );
  const raw = response.raw;
  if (!isRecord(raw)) throw new Error(relationshipText().unreadable);
  if (!response.ok) throw new Error(relationshipProblem(raw.error));
  return raw;
}

function isCsrfCookie(value: string): boolean {
  return value.startsWith("pantry_csrf=");
}

function relationshipProblem(code: unknown): string {
  const text = relationshipText().problem;
  if (code === "email_relationship_save_unconfirmed") return text.unconfirmed;
  if (
    code === "email_reply_edit_stale" ||
    code === "email_reply_challenge_stale"
  )
    return text.stale;
  if (code === "email_relationship_reply_required") return text.replyRequired;
  if (code === "email_supplier_needs_review") return text.needsReview;
  return text.other;
}

function problem(error: unknown): string {
  return error instanceof Error ? error.message : relationshipText().failed;
}
