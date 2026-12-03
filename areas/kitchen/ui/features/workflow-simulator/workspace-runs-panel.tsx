import type { RunSnapshotPage } from "@kiji-kinetics/bakery-model/bakery-run-snapshot";
import React from "react";
import { controlRead } from "@kiji-kinetics/control/portal/control-client";
import type {
  BakeryWorkspaceAction,
  SimulatorConnection,
  WorkspaceRunSaveStatus,
  AgentRunSaveProposal,
} from "./simulator-state";
import type { RunSnapshotSummary } from "@kiji-kinetics/bakery-model/bakery-run-snapshot";
import {
  prepareProductionWorkspaceRun,
  prepareRehearsalRunWorkspace,
  readWorkspaceRuns,
  savePreparedWorkspaceRun,
  savePreparedAgentWorkspaceRun,
  verifyStoredWorkspaceRun,
  type PreparedWorkspaceRun,
} from "./workspace-runs-api";
import type { ProductionWorkcells } from "@kiji-kinetics/production-simulation/recipes/bakery/production-workcells";
import type { RunSnapshotKind } from "@kiji-kinetics/bakery-model/bakery-run-snapshot";
import { readProductionScenario } from "./production-scenario-api";
import type { StrictUnion, Variant } from "@kiji-kinetics/type-utils";
import { assertNever } from "@kiji-kinetics/std";
import { Button } from "@kiji-kinetics/ui/index";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage, portalLocale } from "@kiji-kinetics/ui/language-state";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";

export type PersistentSaveSource = Readonly<{
  identity: string;
  prepare(name: string): Promise<PreparedWorkspaceRun>;
}>;

export type WorkspaceRunSaveChanged = (
  action: Variant<
    BakeryWorkspaceAction,
    | "workspaceRunSaveStarted"
    | "workspaceRunSaveSettled"
    | "workspaceRunSaveRecovered"
    | "workspaceRunSaveMissing"
    | "workspaceRunSaveAbandoned"
    | "workspaceRunSaveProposalCleared"
  >,
) => void;

type Props = Readonly<{
  connection: Variant<SimulatorConnection, "workspace">;
  saveStatus: WorkspaceRunSaveStatus;
  saveChanged: WorkspaceRunSaveChanged;
}> &
  StrictUnion<
    | Readonly<{
        kind: "rehearsal-run" | "production";
        proposal: AgentRunSaveProposal | null;
        source: ProductionWorkcells | null;
        open(id: string): Promise<void>;
      }>
    | Readonly<{
        kind: "persistent-production";
        proposal: null;
        source: PersistentSaveSource | null;
        open: ((id: string) => Promise<void>) | null;
      }>
  >;

type Activity =
  | Readonly<{ kind: "idle"; message: string }>
  | Readonly<{
      kind: "preparing" | "saving" | "listing" | "opening" | "checking";
    }>
  | Readonly<{ kind: "failed"; message: string }>;
type PageCursors = readonly [null, ...string[]];
type SavedRunPage = RunSnapshotPage & Readonly<{ cursors: PageCursors }>;
type State = Readonly<{
  name: string;
  prepared: PreparedWorkspaceRun | null;
  page: SavedRunPage | null;
  activity: Activity;
}>;

const KIND_NAMES: Readonly<Record<RunSnapshotKind, string>> = {
  rehearsal: "リハーサル",
  production: "製造",
  "persistent-production": "常設オーブンの製造",
  appliance: "機器",
  linea: "Linea",
  eagle: "Eagle One",
};

const RUNS_TEXT = defineMessages({
  en: {
    productionName: "Bakery production",
    rehearsalName: "Multi-tray rehearsal",
    runChanged: "The run changed. Review a new copy before saving.",
    openedWhileLoading:
      "A run was opened while loading. Your current run is kept. Open the saved copy again to review it.",
    reviewCancelled: "Save review cancelled.",
    differs:
      "This run differs from the missing copy. Restore the original run and name before retrying its save.",
    reviewFrozen: "Review the frozen copy below before saving it.",
    changedAfterReview:
      "The run changed after review. Review the new copy before saving.",
    resolveEarlier: "Resolve the earlier save before submitting another copy.",
    uncertain: (name: string) =>
      `The save outcome for “${name}” is uncertain. Check that run before another save.`,
    agentCopyGone:
      "The original agent-prepared copy is unavailable. Reopen this workspace before trying another save.",
    receiptUncertain:
      "The saved copy is present, but its agent receipt is still uncertain. Check it again before another save.",
    noRuns: (kind: RunSnapshotKind) => `No saved ${kind} runs on this page.`,
    noRunsNext: (kind: RunSnapshotKind) =>
      `No saved ${kind} runs on this page. Continue to the next page.`,
    page: (page: number, count: number) =>
      `Page ${page} · ${count} saved ${count === 1 ? "run" : "runs"}.`,
    readyForReview:
      "Saved run ready for review. Confirm Use saved run to restore its setup and recorded results.",
    unreachable:
      "Unable to access saved runs. Check your connection and retry.",
    open: (name: string) => `Open ${name}`,
    section: "Workspace saved runs",
    productionRuns: "Workspace production runs",
    intro:
      "Named copies are shared with this workspace. Saving keeps the setup and connected evidence; it never starts equipment.",
    runName: "Run name (required)",
    reviewSave: "Review save",
    prepareRun: "Prepare a run to save a shared copy.",
    adminOnly:
      "A workspace admin can save shared copies. You can open existing copies.",
    reviewShared: "Review shared run save",
    chatPrepared:
      "Chat prepared this copy for review. Confirming saves these frozen bytes and leaves your current run unchanged.",
    saveAs: (name: string, kind: RunSnapshotKind) =>
      `Save “${name}” as a shared ${kind} copy?`,
    artifacts: (count: number) =>
      `This save also retains ${count} verified artifacts. Publication completes after every referenced file is stored.`,
    confirmSave: "Confirm save",
    checkSaved: "Check the saved run",
    closeToOpen: "Close this run to open another saved copy.",
    refresh: "Refresh saved runs",
    savedPage: (page: number) => `Saved runs · Page ${page}`,
    pages: "Saved run pages",
    previous: "Previous saved runs",
    next: "Next saved runs",
    saving: (name: string) => `Saving “${name}”…`,
    verified: (name: string) => `Saved and verified “${name}”.`,
    readbackFailed: (name: string, message: string) =>
      `Saved “${name}”, but readback could not be verified. Check that exact copy before any new save. ${message}`,
    readbackConfirmed: (name: string) =>
      `Saved copy “${name}” was verified by exact readback.`,
    notFound:
      "The saved run was not found. Review and retry only the same run and name. You can check it again before you retry.",
    checking: "Checking the exact saved run…",
    working: "Working on workspace saved runs…",
  },
  ja: {
    productionName: "ベーカリーの製造",
    rehearsalName: "複数天板のリハーサル",
    runChanged:
      "実行が変わりました。保存の前に新しいコピーを確認してください。",
    openedWhileLoading:
      "読み込み中に実行が開かれました。現在の実行はそのままです。確認するには、保存したコピーをもう一度開いてください。",
    reviewCancelled: "保存の確認を取り消しました。",
    differs:
      "この実行は見つからないコピーと違います。保存を再試行する前に、元の実行と名前に戻してください。",
    reviewFrozen: "保存の前に、下の固定したコピーを確認してください。",
    changedAfterReview:
      "確認のあとで実行が変わりました。保存の前に新しいコピーを確認してください。",
    resolveEarlier: "別のコピーを送る前に、前の保存を解決してください。",
    uncertain: (name) =>
      `「${name}」の保存の結果が不明です。次の保存の前にその実行を確認してください。`,
    agentCopyGone:
      "エージェントが用意した元のコピーがありません。次の保存の前にこのワークスペースを開き直してください。",
    receiptUncertain:
      "保存したコピーはありますが、エージェントの受領がまだ不明です。次の保存の前にもう一度確認してください。",
    noRuns: (kind) =>
      `このページに保存した${KIND_NAMES[kind]}の実行はありません。`,
    noRunsNext: (kind) =>
      `このページに保存した${KIND_NAMES[kind]}の実行はありません。次のページに進んでください。`,
    page: (page, count) => `${page}ページ · 保存した実行${count}件。`,
    readyForReview:
      "保存した実行を確認できます。設定と記録した結果を戻すには「保存した製造の実行を使う」で確定します。",
    unreachable:
      "保存した実行にアクセスできません。接続を確認して再試行してください。",
    open: (name) => `${name}を開く`,
    section: "ワークスペースの保存した実行",
    productionRuns: "ワークスペースの製造の実行",
    intro:
      "名前を付けたコピーはこのワークスペースで共有されます。保存は設定とつながった結果を残します。設備は動かしません。",
    runName: "実行の名前 (必須)",
    reviewSave: "保存を確認",
    prepareRun: "共有のコピーを保存するには、実行を準備します。",
    adminOnly:
      "共有のコピーを保存できるのはワークスペースの管理者です。既存のコピーは開けます。",
    reviewShared: "共有する実行の保存を確認",
    chatPrepared:
      "チャットがこのコピーを確認用に用意しました。確定すると、この固定したデータを保存します。現在の実行は変わりません。",
    saveAs: (name, kind) =>
      `「${name}」を共有の${KIND_NAMES[kind]}のコピーとして保存しますか?`,
    artifacts: (count) =>
      `この保存では、確認済みの成果物${count}件も残します。参照するすべてのファイルを保存すると公開が終わります。`,
    confirmSave: "保存を確定",
    checkSaved: "保存した実行を確認",
    closeToOpen: "別の保存したコピーを開くには、この実行を閉じます。",
    refresh: "保存した実行を更新",
    savedPage: (page) => `保存した実行 · ${page}ページ`,
    pages: "保存した実行のページ",
    previous: "前の保存した実行",
    next: "次の保存した実行",
    saving: (name) => `「${name}」を保存中…`,
    verified: (name) => `「${name}」を保存して確認しました。`,
    readbackFailed: (name, message) =>
      `「${name}」を保存しましたが、読み戻しで確認できませんでした。次の保存の前にそのコピーを確認してください。${message}`,
    readbackConfirmed: (name) =>
      `保存したコピー「${name}」を読み戻しで確認しました。`,
    notFound:
      "保存した実行が見つかりません。同じ実行と名前だけで確認して再試行してください。再試行の前にもう一度確認できます。",
    checking: "保存した実行を確認中…",
    working: "ワークスペースの保存した実行を処理中…",
  },
});

function runsText(): (typeof RUNS_TEXT)["en"] {
  return RUNS_TEXT[portalLanguage()];
}

export class WorkspaceRunsPanel extends React.Component<Props, State> {
  state: State = {
    name:
      this.props.kind !== "rehearsal-run"
        ? runsText().productionName
        : runsText().rehearsalName,
    prepared: null,
    page: null,
    activity: { kind: "idle", message: "" },
  };
  private mounted = false;
  private generation = 0;
  private readbacks = new AbortController();
  private readonly nameInput = React.createRef<HTMLInputElement>();
  private readonly reviewHeading = React.createRef<HTMLHeadingElement>();
  private readonly errorMessage = React.createRef<HTMLParagraphElement>();
  private readonly pageHeading = React.createRef<HTMLHeadingElement>();

  componentDidMount(): void {
    this.mounted = true;
    this.readbacks = new AbortController();
    this.setState(
      { activity: { kind: "idle", message: "" } },
      this.refresh.bind(this),
    );
    if (this.props.proposal !== null) this.focusReview();
  }
  componentDidUpdate(previous: Props): void {
    if (
      this.props.proposal !== null &&
      previous.proposal?.effectId !== this.props.proposal.effectId
    )
      this.focusReview();
    if (
      previous.connection.organisationId !==
      this.props.connection.organisationId
    ) {
      this.generation++;
      this.setState(
        {
          prepared: null,
          page: null,
          activity: { kind: "idle", message: "" },
        },
        this.refresh.bind(this),
      );
    } else if (
      this.state.activity.kind !== "saving" &&
      (this.state.prepared !== null ||
        this.state.activity.kind === "preparing") &&
      (sourceIdentity(previous) !== sourceIdentity(this.props) ||
        !this.props.connection.canManage)
    ) {
      this.generation++;
      this.setState(
        {
          prepared: null,
          activity: {
            kind: "idle",
            message: runsText().runChanged,
          },
        },
        this.focusName.bind(this),
      );
    } else if (
      this.state.activity.kind === "opening" &&
      sourceIdentity(previous) !== sourceIdentity(this.props)
    ) {
      this.generation++;
      this.setState({
        activity: {
          kind: "failed",
          message: runsText().openedWhileLoading,
        },
      });
    }
  }
  componentWillUnmount(): void {
    this.mounted = false;
    this.generation++;
    this.readbacks.abort();
  }

  // A save check is an exact readback: it reads storage itself and never
  // waits on a read that another caller, such as the agent, started.
  private readback(path: string): Promise<unknown> {
    return controlRead(path, this.readbacks.signal);
  }

  private busy(): boolean {
    return (
      this.visibleSaveStatus().kind === "saving" ||
      (this.state.activity.kind !== "idle" &&
        this.state.activity.kind !== "failed")
    );
  }

  private visibleSaveStatus(): WorkspaceRunSaveStatus {
    const status = this.props.saveStatus;
    return status.kind !== "idle" &&
      status.organisationId === this.props.connection.organisationId
      ? status
      : { kind: "idle" };
  }

  private saveReviewBlocked(): boolean {
    const status = this.visibleSaveStatus();
    return (
      status.kind === "outcome-unknown" ||
      status.kind === "saved-readback-failed"
    );
  }

  private changeName(event: React.ChangeEvent<HTMLInputElement>): void {
    this.setState({ name: event.target.value, prepared: null });
  }

  private cancelReview(): void {
    const proposal = this.props.proposal ?? null;
    const status = this.visibleSaveStatus();
    if (
      proposal !== null &&
      status.kind === "not-found" &&
      status.agentEffectId === proposal.effectId &&
      status.id === proposal.prepared.id
    )
      this.props.saveChanged({
        kind: "workspaceRunSaveAbandoned",
        organisationId: status.organisationId,
        requestId: status.requestId,
        id: status.id,
        effectId: proposal.effectId,
      });
    else if (proposal !== null)
      this.props.saveChanged({
        kind: "workspaceRunSaveProposalCleared",
        id: proposal.prepared.id,
        effectId: proposal.effectId,
      });
    this.setState(
      {
        prepared: null,
        activity: { kind: "idle", message: runsText().reviewCancelled },
      },
      this.focusName.bind(this),
    );
  }

  private focusName(): void {
    this.nameInput.current?.focus();
  }

  focusReview(): void {
    this.reviewHeading.current?.focus();
  }

  private async prepare(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    const props = this.props;
    if (
      this.busy() ||
      this.saveReviewBlocked() ||
      !props.connection.canManage ||
      props.source === null
    )
      return;
    if (this.state.name.trim() === "") {
      this.nameInput.current?.focus();
      return;
    }
    const generation = ++this.generation;
    this.setState({ activity: { kind: "preparing" }, prepared: null });
    try {
      const prepared = await prepareSource(props, this.state.name);
      if (!this.current(generation)) return;
      const saveStatus = this.visibleSaveStatus();
      if (
        saveStatus.kind === "not-found" &&
        (prepared.id !== saveStatus.id ||
          prepared.snapshot.name !== saveStatus.name ||
          saveStatus.agentEffectId !== null)
      ) {
        this.setState(
          {
            activity: {
              kind: "failed",
              message: runsText().differs,
            },
          },
          this.focusError.bind(this),
        );
        return;
      }
      this.setState(
        {
          prepared,
          activity: {
            kind: "idle",
            message: runsText().reviewFrozen,
          },
        },
        this.focusReview.bind(this),
      );
    } catch (error) {
      this.fail(generation, error);
    }
  }

  private async save(): Promise<void> {
    const props = this.props;
    const proposal = props.proposal ?? null;
    const prepared = proposal?.prepared ?? this.state.prepared;
    if (
      this.busy() ||
      this.saveReviewBlocked() ||
      prepared === null ||
      !props.connection.canManage ||
      (proposal === null && props.source === null)
    )
      return;
    const generation = ++this.generation;
    this.setState({ activity: { kind: "saving" } });
    let requestId: string | null = null;
    try {
      let current = prepared;
      if (proposal === null) {
        if (props.source === null) return;
        current = await prepareSource(props, this.state.name);
      }
      if (!this.current(generation)) return;
      if (current.id !== prepared.id) {
        this.setState({
          prepared: null,
          activity: {
            kind: "failed",
            message: runsText().changedAfterReview,
          },
        });
        return;
      }
      const saveStatus = this.visibleSaveStatus();
      if (
        saveStatus.kind === "saving" ||
        saveStatus.kind === "outcome-unknown" ||
        saveStatus.kind === "saved-readback-failed"
      ) {
        this.setState({
          prepared: null,
          activity: {
            kind: "idle",
            message: runsText().resolveEarlier,
          },
        });
        return;
      }
      if (
        saveStatus.kind === "not-found" &&
        (current.id !== saveStatus.id ||
          current.snapshot.name !== saveStatus.name ||
          (proposal?.effectId ?? null) !== saveStatus.agentEffectId)
      ) {
        this.setState(
          {
            prepared: null,
            activity: {
              kind: "failed",
              message: runsText().differs,
            },
          },
          this.focusError.bind(this),
        );
        return;
      }
      requestId = crypto.randomUUID();
      props.saveChanged({
        kind: "workspaceRunSaveStarted",
        runKind: prepared.snapshot.kind,
        organisationId: props.connection.organisationId,
        requestId,
        id: prepared.id,
        name: prepared.snapshot.name,
        agentEffectId: proposal?.effectId ?? null,
      });
      const saved =
        proposal === null
          ? await savePreparedWorkspaceRun(
              props.connection.organisationId,
              props.connection.mutate,
              prepared,
              this.readback.bind(this),
            )
          : await savePreparedAgentWorkspaceRun(
              props.connection.organisationId,
              props.connection.mutate,
              prepared,
              proposal.effectId,
              this.readback.bind(this),
            );
      props.saveChanged({
        kind: "workspaceRunSaveSettled",
        runKind: prepared.snapshot.kind,
        organisationId: props.connection.organisationId,
        requestId,
        outcome: saved,
      });
      if (!this.current(generation)) return;
      this.setState({
        prepared: null,
        page: null,
        activity: { kind: "idle", message: "" },
      });
    } catch (error) {
      if (requestId !== null) {
        props.saveChanged({
          kind: "workspaceRunSaveSettled",
          runKind: prepared.snapshot.kind,
          organisationId: props.connection.organisationId,
          requestId,
          outcome: {
            kind: "outcome-unknown",
            id: prepared.id,
            message: runsText().uncertain(prepared.snapshot.name),
          },
        });
      }
      this.fail(generation, error);
    }
  }

  private refresh(): void {
    void this.list([null]);
  }
  private async checkSavedRun(): Promise<void> {
    const props = this.props;
    const status = this.visibleSaveStatus();
    if (
      this.busy() ||
      (status.kind !== "outcome-unknown" &&
        status.kind !== "saved-readback-failed" &&
        status.kind !== "not-found")
    )
      return;
    const id =
      status.kind === "saved-readback-failed" ? status.snapshot.id : status.id;
    const name =
      status.kind === "saved-readback-failed"
        ? status.snapshot.name
        : status.name;
    const generation = ++this.generation;
    this.setState({ activity: { kind: "checking" } });
    try {
      const result = await verifyStoredWorkspaceRun(
        props.connection.organisationId,
        snapshotKind(props),
        id,
        name,
        this.readback.bind(this),
      );
      if (result.kind === "verified" && status.agentEffectId !== null) {
        const proposal = props.proposal;
        if (
          proposal === null ||
          proposal.effectId !== status.agentEffectId ||
          proposal.prepared.id !== id ||
          proposal.prepared.snapshot.name !== name
        )
          throw new Error(runsText().agentCopyGone);
        const replayed = await savePreparedAgentWorkspaceRun(
          props.connection.organisationId,
          props.connection.mutate,
          proposal.prepared,
          proposal.effectId,
          this.readback.bind(this),
        );
        if (replayed.kind !== "verified" || replayed.snapshot.id !== id)
          throw new Error(runsText().receiptUncertain);
      }
      props.saveChanged({
        kind:
          result.kind === "verified"
            ? "workspaceRunSaveRecovered"
            : "workspaceRunSaveMissing",
        runKind: snapshotKind(props),
        organisationId: props.connection.organisationId,
        requestId: status.requestId,
        id,
        name,
      });
      if (!this.current(generation)) return;
      this.setState({ activity: { kind: "idle", message: "" } });
    } catch (error) {
      this.fail(generation, error);
    }
  }
  private next(): void {
    const page = this.state.page;
    if (page === null || page.nextCursor === null) return;
    void this.list([...page.cursors, page.nextCursor]);
  }
  private previous(): void {
    const page = this.state.page;
    if (page === null || page.cursors.length <= 1) return;
    const [, ...following] = page.cursors;
    void this.list([null, ...following.slice(0, -1)]);
  }
  private focusPage(focus: boolean): void {
    if (focus) this.pageHeading.current?.focus();
  }
  private focusError(): void {
    this.errorMessage.current?.focus();
  }
  private async list(cursors: PageCursors): Promise<void> {
    if (this.busy()) return;
    const generation = ++this.generation;
    const focus = this.state.page !== null;
    this.setState({ activity: { kind: "listing" } });
    try {
      const page = await readWorkspaceRuns(
        this.props.connection.organisationId,
        snapshotKind(this.props),
        cursors.at(-1) ?? null,
        controlRead,
      );
      if (!this.current(generation)) return;
      const text = runsText();
      let message: string;
      if (page.snapshots.length === 0) {
        message =
          page.nextCursor === null
            ? text.noRuns(snapshotKind(this.props))
            : text.noRunsNext(snapshotKind(this.props));
      } else {
        message = text.page(cursors.length, page.snapshots.length);
      }
      this.setState(
        {
          page: {
            snapshots: page.snapshots,
            nextCursor: page.nextCursor,
            cursors,
          },
          activity: {
            kind: "idle",
            message,
          },
        },
        this.focusPage.bind(this, focus),
      );
    } catch (error) {
      this.fail(generation, error);
    }
  }

  private async open(id: string): Promise<void> {
    if (this.busy() || this.props.open === null) return;
    const generation = ++this.generation;
    this.setState({ activity: { kind: "opening" } });
    try {
      await this.props.open(id);
      if (!this.current(generation)) return;
      this.setState({
        activity: {
          kind: "idle",
          message: runsText().readyForReview,
        },
      });
    } catch (error) {
      this.fail(generation, error);
    }
  }

  private current(generation: number): boolean {
    return this.mounted && this.generation === generation;
  }
  private fail(generation: number, error: unknown): void {
    if (this.current(generation))
      this.setState(
        {
          activity: {
            kind: "failed",
            message:
              error instanceof Error ? error.message : runsText().unreachable,
          },
        },
        this.focusError.bind(this),
      );
  }

  private renderSavedRun(saved: RunSnapshotSummary): React.ReactNode {
    return (
      <li key={saved.id}>
        <Button
          disabled={this.busy() || this.props.open === null}
          onClick={this.open.bind(this, saved.id)}
        >
          {runsText().open(saved.name)}
        </Button>
        <small>
          {" · "}
          {new Date(saved.savedAt).toLocaleString(portalLocale(), {
            dateStyle: "medium",
            timeStyle: "short",
          })}
        </small>
      </li>
    );
  }

  render(): React.ReactNode {
    const busy = this.busy();
    const prepared = this.props.proposal?.prepared ?? this.state.prepared;
    const saveReviewBlocked = this.saveReviewBlocked();
    const activity = this.state.activity;
    const saveStatus = this.visibleSaveStatus();
    const recoveryId = saveRecoveryId(saveStatus);
    const text = runsText();
    return (
      <section
        className="workcell-save-run"
        aria-label={text.section}
        aria-busy={busy}
      >
        <h4>
          {this.props.kind !== "rehearsal-run"
            ? text.productionRuns
            : text.section}
        </h4>
        <p>{text.intro}</p>
        {this.props.connection.canManage && this.props.source !== null ? (
          <form onSubmit={this.prepare.bind(this)}>
            <label htmlFor="workcell-snapshot-name">{text.runName}</label>
            <input
              ref={this.nameInput}
              id="workcell-snapshot-name"
              name="runName"
              required
              pattern=".*\S.*"
              maxLength={80}
              value={this.state.name}
              onChange={this.changeName.bind(this)}
              disabled={busy || saveReviewBlocked}
            />
            <Button
              variant="primary"
              type="submit"
              disabled={busy || saveReviewBlocked}
            >
              {text.reviewSave}
            </Button>
          </form>
        ) : (
          <p>
            {this.props.connection.canManage ? text.prepareRun : text.adminOnly}
          </p>
        )}
        {prepared !== null && (
          <div className="workcell-save-review">
            <h5 ref={this.reviewHeading} tabIndex={-1}>
              {text.reviewShared}
            </h5>
            {this.props.proposal !== null && <p>{text.chatPrepared}</p>}
            <p>{text.saveAs(prepared.snapshot.name, prepared.snapshot.kind)}</p>
            {prepared.kind === "artifacts" && (
              <p>{text.artifacts(prepared.files.length)}</p>
            )}
            <Button
              variant="primary"
              disabled={busy || saveReviewBlocked}
              onClick={this.save.bind(this)}
            >
              {text.confirmSave}
            </Button>
            <Button
              variant="link"
              disabled={busy || agentSaveRecoveryPending(saveStatus)}
              onClick={this.cancelReview.bind(this)}
            >
              {COMMON_MESSAGES[portalLanguage()].cancel}
            </Button>
          </div>
        )}
        {recoveryId !== null && (
          <Button disabled={busy} onClick={this.checkSavedRun.bind(this)}>
            {text.checkSaved}
          </Button>
        )}
        {this.props.open === null && <p>{text.closeToOpen}</p>}
        <Button onClick={this.refresh.bind(this)} disabled={busy}>
          {text.refresh}
        </Button>
        {this.state.page !== null && (
          <>
            <h5 ref={this.pageHeading} tabIndex={-1}>
              {text.savedPage(this.state.page.cursors.length)}
            </h5>
            <ul>
              {this.state.page.snapshots.map(this.renderSavedRun.bind(this))}
            </ul>
            <nav aria-label={text.pages}>
              <Button
                disabled={busy || this.state.page.cursors.length <= 1}
                onClick={this.previous.bind(this)}
              >
                {text.previous}
              </Button>
              <Button
                disabled={busy || this.state.page.nextCursor === null}
                onClick={this.next.bind(this)}
              >
                {text.next}
              </Button>
            </nav>
          </>
        )}
        <p role="status">{panelStatusMessage(saveStatus, activity)}</p>
        <p ref={this.errorMessage} role="alert" tabIndex={-1}>
          {activity.kind === "failed" ? activity.message : ""}
        </p>
      </section>
    );
  }
}

function sourceIdentity(props: Props): unknown {
  return props.kind === "persistent-production"
    ? (props.source?.identity ?? null)
    : props.source;
}

function snapshotKind(props: Props): RunSnapshotKind {
  return props.kind === "rehearsal-run" ? "rehearsal" : props.kind;
}

function saveRecoveryId(status: WorkspaceRunSaveStatus): string | null {
  switch (status.kind) {
    case "saved-readback-failed":
      return status.snapshot.id;
    case "outcome-unknown":
    case "not-found":
      return status.id;
    case "idle":
    case "saving":
    case "verified":
    case "readback-confirmed":
      return null;
    default:
      return assertNever(status);
  }
}

function agentSaveRecoveryPending(status: WorkspaceRunSaveStatus): boolean {
  return (
    status.kind !== "idle" &&
    status.agentEffectId !== null &&
    (status.kind === "saving" ||
      status.kind === "outcome-unknown" ||
      status.kind === "saved-readback-failed")
  );
}

function saveStatusMessage(status: WorkspaceRunSaveStatus): string {
  const text = runsText();
  switch (status.kind) {
    case "idle":
      return "";
    case "saving":
      return text.saving(status.name);
    case "verified":
      return text.verified(status.snapshot.name);
    case "saved-readback-failed":
      return text.readbackFailed(status.snapshot.name, status.message);
    case "outcome-unknown":
      return status.message;
    case "readback-confirmed":
      return text.readbackConfirmed(status.name);
    case "not-found":
      return text.notFound;
    default:
      return assertNever(status);
  }
}

function panelStatusMessage(
  status: WorkspaceRunSaveStatus,
  activity: Activity,
): string {
  if (activity.kind === "checking") return runsText().checking;
  const saveMessage = saveStatusMessage(status);
  if (saveMessage !== "") return saveMessage;
  if (activity.kind === "idle") return activity.message;
  if (activity.kind === "failed") return "";
  return runsText().working;
}

async function prepareSource(
  props: Props,
  name: string,
): Promise<PreparedWorkspaceRun> {
  if (props.source === null)
    throw new Error("Prepare or pause a run before saving it.");
  switch (props.kind) {
    case "persistent-production":
      return props.source.prepare(name);
    case "production":
      return prepareProductionWorkspaceRun(
        props.connection.organisationId,
        name,
        props.source,
        readProductionScenario,
      );
    case "rehearsal-run":
      return prepareRehearsalRunWorkspace(name, props.source);
    default:
      return assertNever(props);
  }
}
