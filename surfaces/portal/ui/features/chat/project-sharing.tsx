import { Select } from "@kiji-kinetics/ui/select";
import { parseChatDisclosureFailure, chatDisclosureMessage } from "@kiji-kinetics/control-api";
import React from "react";
import { LockKeyhole, Users } from "lucide-react";
import {
  isProjectRole,
  isUserId,
  parseProjectAccessDetails,
  type Project,
  type ProjectAccessCommand,
  type ProjectAccessDetails,
  type ProjectCandidate,
  type ProjectMember,
  type ProjectRole,
  type UserId,
} from "@kiji-kinetics/control-api";
import { errorMessage, isRecord } from "@kiji-kinetics/std";
import { controlRead, controlWrite, readCookie, refusedBody } from "@kiji-kinetics/control/portal/control-client";
import { DialogHeading, cancelDialog, syncDialog } from "@kiji-kinetics/ui/dialog";
import { chatText } from "./chat-messages";
import "./project-sharing.css";

const PROJECT_ROLES: readonly ProjectRole[] = ["viewer", "editor", "owner"];

type RoleItem = Readonly<{ value: ProjectRole; label: string }>;

function roleItems(labels: Readonly<Record<ProjectRole, string>>): RoleItem[] {
  return PROJECT_ROLES.map((value) => ({ value, label: labels[value] }));
}

/** What members read, for the owner who adds them and for each member. */
function ProjectAccessNote(): React.ReactNode {
  return <p className="muted">{chatText().sharing.accessNote}</p>;
}

type Props = Readonly<{
  organisationId: string;
  project: Project;
  onChanged: () => Promise<void>;
}>;
type LoadState =
  | Readonly<{ kind: "closed" }>
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "failed"; message: string }>
  | Readonly<{
      kind: "ready";
      details: ProjectAccessDetails;
      selectedUserId: UserId | null;
      role: ProjectRole;
      busy: boolean;
      error: string | null;
    }>;

export class ProjectSharing extends React.Component<
  Props,
  { panel: LoadState }
> {
  state: { panel: LoadState } = { panel: { kind: "closed" } };
  private readonly dialog = React.createRef<HTMLDialogElement>();
  private requestVersion = 0;
  private readonly headingId = `project-sharing-${crypto.randomUUID()}`;
  /** The panel that the dialog shows, kept while the dialog fades out. */
  private shown: LoadState = { kind: "closed" };
  private readonly closed = (): void => {
    this.shown = { kind: "closed" };
    this.forceUpdate();
  };

  componentDidUpdate(previous: Props): void {
    if (
      previous.organisationId !== this.props.organisationId ||
      previous.project.id !== this.props.project.id
    )
      this.close();
    syncDialog(this.dialog, this.state.panel.kind !== "closed", this.closed);
  }
  componentWillUnmount(): void {
    this.requestVersion += 1;
    syncDialog(this.dialog, false);
  }
  private close(): void {
    this.requestVersion += 1;
    this.setState({ panel: { kind: "closed" } });
  }
  private async open(): Promise<void> {
    const version = ++this.requestVersion;
    this.setState({ panel: { kind: "loading" } });
    try {
      const raw = await controlRead(this.path());
      const details = parseProjectAccessDetails(raw);
      if (details === null) throw new Error(chatText().sharing.readAccess);
      if (version !== this.requestVersion) return;
      this.setState({
        panel: {
          kind: "ready",
          details,
          selectedUserId: null,
          role: "editor",
          busy: false,
          error: null,
        },
      });
    } catch (error) {
      if (version !== this.requestVersion) return;
      this.setState({
        panel: { kind: "failed", message: errorMessage(error) },
      });
    }
  }
  private path(): string {
    return `/v1/control/organisations/${encodeURIComponent(this.props.organisationId)}/projects/${encodeURIComponent(this.props.project.id)}/access`;
  }
  private selectUser(value: string | null): void {
    const panel = this.state.panel;
    if (panel.kind !== "ready") return;
    const raw = value ?? "";
    this.setState({
      panel: { ...panel, selectedUserId: isUserId(raw) ? raw : null },
    });
  }
  private selectRole(role: string | null): void {
    const panel = this.state.panel;
    if (panel.kind !== "ready" || role === null || !isProjectRole(role)) return;
    this.setState({ panel: { ...panel, role } });
  }
  private async addMember(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    const panel = this.state.panel;
    if (panel.kind !== "ready" || panel.busy) return;
    if (panel.selectedUserId === null) {
      this.setState({
        panel: {
          ...panel,
          error: chatText().sharing.choosePerson,
        },
      });
      return;
    }
    const command: ProjectAccessCommand =
      panel.details.access.kind === "personal"
        ? {
            kind: "share_project",
            operationId: crypto.randomUUID(),
            expectedAccessRevision: panel.details.access.accessRevision,
            members: [{ userId: panel.selectedUserId, role: panel.role }],
          }
        : {
            kind: "set_project_member",
            operationId: crypto.randomUUID(),
            expectedAccessRevision: panel.details.access.accessRevision,
            userId: panel.selectedUserId,
            role: panel.role,
          };
    await this.mutate(command);
  }
  private async changeRole(
    member: ProjectMember,
    role: string | null,
  ): Promise<void> {
    const panel = this.state.panel;
    if (panel.kind !== "ready" || role === null || !isProjectRole(role)) return;
    await this.mutate({
      kind: "set_project_member",
      operationId: crypto.randomUUID(),
      expectedAccessRevision: panel.details.access.accessRevision,
      userId: member.userId,
      role,
    });
  }
  private async removeMember(member: ProjectMember): Promise<void> {
    const panel = this.state.panel;
    if (panel.kind !== "ready") return;
    await this.mutate({
      kind: "remove_project_member",
      operationId: crypto.randomUUID(),
      expectedAccessRevision: panel.details.access.accessRevision,
      userId: member.userId,
    });
  }
  private async mutate(command: ProjectAccessCommand): Promise<void> {
    const panel = this.state.panel;
    if (panel.kind !== "ready" || panel.busy) return;
    const version = ++this.requestVersion;
    this.setState({ panel: { ...panel, busy: true, error: null } });
    try {
      const csrf = readCookie("pantry_csrf");
      if (csrf === null)
        throw new Error(chatText().signInAgain.manageAccess);
      const result = await controlWrite(this.path(), "POST", command).catch(
        refusedBody,
      );
      if (!isRecord(result) || result.kind !== "accepted") {
        throw new Error(projectAccessProblem(result));
      }
      if (version !== this.requestVersion) return;
      await this.props.onChanged();
      if (version !== this.requestVersion) return;
      await this.open();
    } catch (error) {
      if (version !== this.requestVersion) return;
      this.setState({
        panel: { ...panel, busy: false, error: errorMessage(error) },
      });
    }
  }
  private renderMember(
    panel: LoadState,
    member: ProjectMember,
  ): React.ReactNode {
    if (panel.kind !== "ready") return null;
    const owner =
      panel.details.access.kind === "personal" ||
      panel.details.access.role === "owner";
    const chat = chatText();
    const memberRoles = roleItems(chat.role);
    return (
      <li key={member.userId}>
        <span>{member.displayName}</span>
        {owner ? (
          <>
            <Select.Root
              items={memberRoles}
              value={member.role}
              disabled={panel.busy}
              onValueChange={this.changeRole.bind(this, member)}
            >
              <Select.Trigger
                aria-label={chat.sharing.roleFor(member.displayName)}
              >
                <Select.Value />
              </Select.Trigger>
              <Select.Popup>{memberRoles.map(renderRole)}</Select.Popup>
            </Select.Root>
            <button
              type="button"
              disabled={panel.busy}
              onClick={this.removeMember.bind(this, member)}
              aria-label={chat.sharing.removeMember(member.displayName)}
            >
              {chat.sharing.remove}
            </button>
          </>
        ) : (
          <span className="muted">{chat.role[member.role]}</span>
        )}
      </li>
    );
  }
  render(): React.ReactNode {
    if (this.state.panel.kind !== "closed") this.shown = this.state.panel;
    const panel = this.shown;
    const shared = this.props.project.access.kind === "shared";
    const owner =
      panel.kind === "ready" &&
      (panel.details.access.kind === "personal" ||
        panel.details.access.role === "owner");
    const chat = chatText();
    const text = chat.sharing;
    const shareRoles = roleItems(text.shareRole);
    return (
      <>
        <button
          type="button"
          className="project-sharing-button"
          aria-label={text.manageAccessTo(this.props.project.name)}
          title={shared ? text.sharedProject : text.shareProject}
          onClick={this.open.bind(this)}
        >
          {shared ? (
            <Users size={15} aria-hidden="true" />
          ) : (
            <LockKeyhole size={15} aria-hidden="true" />
          )}
        </button>
        <dialog
          ref={this.dialog}
          className="project-dialog project-sharing-dialog"
          aria-labelledby={this.headingId}
          onCancel={cancelDialog.bind(null, this.close.bind(this))}
        >
          <DialogHeading
            id={this.headingId}
            title={text.projectAccess}
            close={this.close.bind(this)}
          />
          <p className="project-sharing-name">{this.props.project.name}</p>
          {panel.kind === "loading" ? (
            <p role="status">{text.loadingMembers}</p>
          ) : null}
          {panel.kind === "failed" ? (
            <>
              <p role="alert">{panel.message}</p>
              <button type="button" onClick={this.open.bind(this)}>
                {chat.retry}
              </button>
            </>
          ) : null}
          {panel.kind === "ready" ? (
            <>
              <ul className="project-members">
                {panel.details.members.map(this.renderMember.bind(this, panel))}
              </ul>
              {owner ? (
                <form onSubmit={this.addMember.bind(this)}>
                  <label>
                    {text.person}
                    <Select.Root
                      required
                      items={panel.details.candidates.map(candidateItem)}
                      value={panel.selectedUserId}
                      disabled={panel.busy}
                      onValueChange={this.selectUser.bind(this)}
                    >
                      <Select.Trigger>
                        <Select.Value placeholder={text.chooseTeamMember} />
                      </Select.Trigger>
                      <Select.Popup>
                        {panel.details.candidates.map(renderCandidate)}
                      </Select.Popup>
                    </Select.Root>
                  </label>
                  <label>
                    {text.access}
                    <Select.Root
                      items={shareRoles}
                      value={panel.role}
                      disabled={panel.busy}
                      onValueChange={this.selectRole.bind(this)}
                    >
                      <Select.Trigger>
                        <Select.Value />
                      </Select.Trigger>
                      <Select.Popup>
                        {shareRoles.map(renderRole)}
                      </Select.Popup>
                    </Select.Root>
                  </label>
                  <ProjectAccessNote />
                  {panel.error === null ? null : (
                    <p role="alert">{panel.error}</p>
                  )}
                  <div className="project-dialog-actions">
                    <button type="button" onClick={this.close.bind(this)}>
                      {chat.done}
                    </button>
                    <button
                      type="submit"
                      className="primary-button"
                      disabled={panel.busy}
                    >
                      {panel.busy
                        ? chat.saving
                        : panel.details.access.kind === "personal"
                          ? text.shareProject
                          : text.addMember}
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  <ProjectAccessNote />
                  <button type="button" onClick={this.close.bind(this)}>
                    {chat.done}
                  </button>
                </>
              )}
            </>
          ) : null}
        </dialog>
      </>
    );
  }
}

function candidateItem(
  candidate: ProjectCandidate,
): Readonly<{ value: string; label: string }> {
  return { value: candidate.userId, label: candidate.displayName };
}

function renderCandidate(candidate: ProjectCandidate): React.ReactNode {
  return (
    <Select.Item key={candidate.userId} value={candidate.userId}>
      {candidate.displayName}
    </Select.Item>
  );
}

function renderRole(role: RoleItem): React.ReactNode {
  return (
    <Select.Item key={role.value} value={role.value}>
      {role.label}
    </Select.Item>
  );
}

function projectAccessProblem(raw: unknown): string {
  const failure = parseChatDisclosureFailure(raw);
  if (failure !== null) return chatDisclosureMessage(failure.reason);
  const text = chatText().sharing;
  if (!isRecord(raw)) return text.updateFailed;
  switch (raw.code) {
    case "project_last_owner":
      return text.lastOwner;
    case "project_reference_unavailable":
      return text.referenceUnavailable;
    case "project_unavailable":
      return text.noPermission;
    default:
      return text.accessChanged;
  }
}
