import { Select } from "@kiji-kinetics/ui/select";
import React from "react";
import { Button } from "@kiji-kinetics/ui/index";
import { MutationLedger } from "@kiji-kinetics/control/portal/mutation-state";
import { ArchiveConfirm } from "@kiji-kinetics/area-integrations-contract/ui/features/integrations/archive-confirm";
import type { Variant } from "@kiji-kinetics/type-utils";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { roleName } from "@kiji-kinetics/ui/role-names";
import { portalLanguage, portalLocale } from "@kiji-kinetics/ui/language-state";
import {
  isInvitationMutation,
  isMemberMutation,
  isOwnerMember,
  isPendingInvitation,
  mutationBlocked,
  renderMutationFeedback,
} from "./settings-support";
import { integrationsMessages } from "./integrations-messages";
import type {
  ControlRole,
  OrganisationInvitation,
  OrganisationMember,
} from "@kiji-kinetics/control-api/portal/settings";
import type {
  SettingsMouseHandler,
  SettingsMutationFeedback,
  SettingsSelectHandler,
  WorkspaceSettingsPageProps,
} from "@kiji-kinetics/area-integrations-contract/ui/features/integrations/settings-types";

const MESSAGES = defineMessages({
  en: {
    members: "Members",
    googleAccount: "Google account",
    role: "Role",
    invite: "Invite",
    inviteNotice:
      "Share the invitation link. It works for 7 days, for this Google account only.",
    keepOneOwner: "Keep at least one owner.",
    ownerChangesOwner: "Only an owner can change an owner.",
    roleFor: (name: string) => `Role for ${name}`,
    confirmRemoval: "Confirm removal",
    invitedAs: (role: string, until: string) =>
      `Invited as ${role} · until ${until}`,
    revoke: "Revoke",
    confirmRevoke: "Confirm revoke",
    archiveTitle: "Archive workspace",
    archiveDetail:
      "Archive disconnects Shopify, Stripe and Slack at once and stops updates. You can restore it until data deletion starts.",
    restoreWorkspace: "Restore workspace",
  },
  ja: {
    members: "メンバー",
    googleAccount: "Google アカウント",
    role: "役割",
    invite: "招待",
    inviteNotice:
      "招待リンクを共有してください。リンクは7日間有効で、この Google アカウントでのみ使えます。",
    keepOneOwner: "オーナーを1人以上残してください。",
    ownerChangesOwner: "オーナーを変更できるのはオーナーだけです。",
    roleFor: (name) => `${name} の役割`,
    confirmRemoval: "削除を確定",
    invitedAs: (role, until) => `${role}として招待 · ${until}まで有効`,
    revoke: "取り消し",
    confirmRevoke: "取り消しを確定",
    archiveTitle: "ワークスペースのアーカイブ",
    archiveDetail:
      "アーカイブすると、Shopify、Stripe、Slack の接続をすぐに解除し、更新を停止します。データの削除が始まるまでは復元できます。",
    restoreWorkspace: "ワークスペースを復元",
  },
});

type WorkspaceMessages = (typeof MESSAGES)["en"];

type RoleItem = Readonly<{ value: ControlRole; label: string }>;

const INVITE_ROLES = ["admin", "operator", "viewer"] as const;
/** Only an owner gives the role Owner. */
const OWNER_ROLES = ["owner", ...INVITE_ROLES] as const;

function roleItems(
  roles: readonly ControlRole[],
  language: Language,
): RoleItem[] {
  return roles.map((value) => ({ value, label: roleName(value, language) }));
}

export function WorkspaceSettingsPage(
  props: WorkspaceSettingsPageProps,
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const language = useLanguage();
  const inviteRoles = roleItems(INVITE_ROLES, language);
  const lifecycle =
    props.organisation.role === "owner" ? (
      <section
        className="portal-band danger-band"
        aria-labelledby="lifecycle-title"
      >
        <div>
          <h2 id="lifecycle-title">{messages.archiveTitle}</h2>
          <p>{messages.archiveDetail}</p>
        </div>
        {props.organisation.lifecycle === "archived" ? (
          <Button
            onClick={props.actions.restoreOrganisation}
            disabled={mutationBlocked(props.mutations, {
              kind: "workspace_lifecycle",
            })}
          >
            {messages.restoreWorkspace}
          </Button>
        ) : (
          <ArchiveConfirm
            organisationName={props.organisation.name}
            busy={mutationBlocked(props.mutations, {
              kind: "workspace_lifecycle",
            })}
            onArchive={props.actions.archiveOrganisation}
            language={language}
          />
        )}
        {renderMutationFeedback(props.feedback, {
          kind: "workspace_lifecycle",
        })}
      </section>
    ) : null;
  return (
    <>
      <section className="portal-band" aria-labelledby="team-title">
        <div className="section-heading">
          <h2 id="team-title">{messages.members}</h2>
        </div>
        <div className="account-list">
          {renderOrganisationMembers(
            props.members,
            props.actions.changeMemberRole,
            props.actions.removeMember,
            props.mutations,
            props.pendingConfirm,
            props.requestConfirm,
            props.canManage,
            props.organisation.role === "owner",
            props.feedback,
            messages,
          )}
          {renderOrganisationInvitations(
            props.invitations,
            props.actions.revokeInvitation,
            props.mutations,
            props.pendingConfirm,
            props.requestConfirm,
            props.canManage,
            props.feedback,
            messages,
          )}
        </div>
        {props.canManage ? (
          <form className="inline-form" onSubmit={props.actions.inviteMember}>
            <label>
              <span>{messages.googleAccount}</span>
              <input name="email" type="email" required />
            </label>
            <label>
              <span>{messages.role}</span>
              <Select.Root
                name="role"
                items={inviteRoles}
                defaultValue="operator"
              >
                <Select.Trigger>
                  <Select.Value />
                </Select.Trigger>
                <Select.Popup>{inviteRoles.map(renderRoleItem)}</Select.Popup>
              </Select.Root>
            </label>
            <Button
              type="submit"
              variant="primary"
              disabled={mutationBlocked(props.mutations, {
                kind: "invite_member",
              })}
            >
              {messages.invite}
            </Button>
            {renderMutationFeedback(props.feedback, { kind: "invite_member" })}
            <p className="notice-text">{messages.inviteNotice}</p>
          </form>
        ) : null}
      </section>
      {props.canManage ? (props.operationalAreas ?? null) : null}
      {lifecycle}
    </>
  );
}

function renderOrganisationMembers(
  members: readonly OrganisationMember[],
  changeRole: SettingsSelectHandler,
  remove: SettingsMouseHandler,
  mutations: MutationLedger,
  pendingConfirm: string | null,
  requestConfirm: (key: string) => void,
  canManage: boolean,
  viewerIsOwner: boolean,
  feedback: SettingsMutationFeedback,
  messages: WorkspaceMessages,
): React.ReactNode {
  const ownerCount = members.filter(isOwnerMember).length;
  const controls = {
    mutations,
    pendingConfirm,
    requestConfirm,
    feedback,
    messages,
  };
  return members.map(
    renderOrganisationMember.bind(
      null,
      changeRole,
      remove,
      controls,
      canManage,
      viewerIsOwner,
      ownerCount,
    ),
  );
}

/** What each member and invitation row reads besides its own record. */
type RowControls = {
  readonly mutations: MutationLedger;
  readonly pendingConfirm: string | null;
  readonly requestConfirm: (key: string) => void;
  readonly feedback: SettingsMutationFeedback;
  readonly messages: WorkspaceMessages;
};

function renderOrganisationMember(
  changeRole: SettingsSelectHandler,
  remove: SettingsMouseHandler,
  controls: RowControls,
  canManage: boolean,
  viewerIsOwner: boolean,
  ownerCount: number,
  member: OrganisationMember,
): React.ReactNode {
  const messages = controls.messages;
  const isFinalOwner = member.role === "owner" && ownerCount === 1;
  // An admin manages the roles below owner. Only an owner changes an owner.
  const editable = canManage && (viewerIsOwner || member.role !== "owner");
  const roles = roleItems(
    viewerIsOwner ? OWNER_ROLES : INVITE_ROLES,
    portalLanguage(),
  );
  const rowBusy = isMemberMutation(controls.mutations, member.userId);
  return (
    <div className="account-row" key={member.userId}>
      <span>
        <strong>{member.displayName}</strong>
        <small>{member.email}</small>
        {editable && isFinalOwner ? (
          <small>{messages.keepOneOwner}</small>
        ) : null}
        {canManage && !editable ? (
          <small>{messages.ownerChangesOwner}</small>
        ) : null}
      </span>
      {editable ? (
        <div className="account-actions">
          <Select.Root
            items={roles}
            value={member.role}
            onValueChange={changeMemberRole.bind(
              null,
              changeRole,
              member.userId,
            )}
            disabled={rowBusy || isFinalOwner}
          >
            <Select.Trigger
              aria-label={messages.roleFor(member.displayName)}
              data-control-identity-id={member.userId}
            >
              <Select.Value />
            </Select.Trigger>
            <Select.Popup>{roles.map(renderRoleItem)}</Select.Popup>
          </Select.Root>
          <ConfirmButton
            confirmKey={`member-remove:${member.userId}`}
            pendingConfirm={controls.pendingConfirm}
            requestConfirm={controls.requestConfirm}
            onConfirmed={remove}
            disabled={rowBusy || isFinalOwner}
            label={integrationsMessages().remove}
            confirmLabel={messages.confirmRemoval}
            name={member.displayName}
            data={{ "control-identity-id": member.userId }}
          />
        </div>
      ) : (
        <span className="lifecycle">
          {roleName(member.role, portalLanguage())}
        </span>
      )}
      {renderMutationFeedback(controls.feedback, {
        kind: "member",
        userId: member.userId,
      })}
    </div>
  );
}

function renderOrganisationInvitations(
  invitations: readonly OrganisationInvitation[],
  revoke: SettingsMouseHandler,
  mutations: MutationLedger,
  pendingConfirm: string | null,
  requestConfirm: (key: string) => void,
  canManage: boolean,
  feedback: SettingsMutationFeedback,
  messages: WorkspaceMessages,
): React.ReactNode {
  const controls = {
    mutations,
    pendingConfirm,
    requestConfirm,
    feedback,
    messages,
  };
  return invitations
    .filter(isPendingInvitation)
    .map(
      renderOrganisationInvitationRow.bind(null, revoke, controls, canManage),
    );
}

function renderOrganisationInvitationRow(
  revoke: SettingsMouseHandler,
  controls: RowControls,
  canManage: boolean,
  invitation: Variant<OrganisationInvitation, "pending">,
): React.ReactNode {
  const messages = controls.messages;
  return (
    <div className="account-row" key={invitation.organisationInvitationId}>
      <span>
        <strong>{invitation.invitedEmail}</strong>
        <small>
          {messages.invitedAs(
            roleName(invitation.role, portalLanguage()),
            formatInvitationExpiry(invitation.expiresAt),
          )}
        </small>
      </span>
      {canManage ? (
        <ConfirmButton
          confirmKey={`revoke:${invitation.organisationInvitationId}`}
          pendingConfirm={controls.pendingConfirm}
          requestConfirm={controls.requestConfirm}
          onConfirmed={revoke}
          disabled={isInvitationMutation(
            controls.mutations,
            invitation.organisationInvitationId,
          )}
          label={messages.revoke}
          confirmLabel={messages.confirmRevoke}
          name={invitation.invitedEmail}
          data={{ "invitation-id": invitation.organisationInvitationId }}
        />
      ) : null}
      {renderMutationFeedback(controls.feedback, {
        kind: "invitation",
        invitationId: invitation.organisationInvitationId,
      })}
    </div>
  );
}

export function ConfirmButton(props: {
  readonly confirmKey: string;
  readonly pendingConfirm: string | null;
  readonly requestConfirm: (key: string) => void;
  readonly onConfirmed: SettingsMouseHandler;
  readonly disabled: boolean;
  readonly label: string;
  readonly confirmLabel: string;
  /** The row's name; the accessible name is the label and this name. */
  readonly name?: string;
  readonly data: Readonly<Record<string, string>>;
}): React.ReactNode {
  const confirming = props.pendingConfirm === props.confirmKey;
  const label = confirming ? props.confirmLabel : props.label;
  const attributes: Record<string, string> = {};
  for (const [key, value] of Object.entries(props.data))
    attributes[`data-${key}`] = value;
  return (
    <Button
      {...attributes}
      variant={confirming ? "danger" : "secondary"}
      aria-pressed={confirming}
      aria-label={
        props.name === undefined ? undefined : `${label} ${props.name}`
      }
      disabled={props.disabled}
      onClick={
        confirming
          ? runConfirmedAction.bind(null, props.onConfirmed)
          : requestButtonConfirm.bind(
              null,
              props.requestConfirm,
              props.confirmKey,
            )
      }
    >
      {label}
    </Button>
  );
}

function ConfirmedAction(
  action: SettingsMouseHandler,
  event: React.MouseEvent<HTMLButtonElement>,
): void {
  void action(event);
}

function runConfirmedAction(
  action: SettingsMouseHandler,
  event: React.MouseEvent<HTMLButtonElement>,
): void {
  ConfirmedAction(action, event);
}

function requestButtonConfirm(
  request: (key: string) => void,
  key: string,
): void {
  request(key);
}

function renderRoleItem(role: RoleItem): React.ReactNode {
  return (
    <Select.Item key={role.value} value={role.value}>
      {role.label}
    </Select.Item>
  );
}

function changeMemberRole(
  changeRole: SettingsSelectHandler,
  userId: string,
  role: string | null,
): void {
  if (role !== null) void changeRole(userId, role);
}

function formatInvitationExpiry(expiresAt: number): string {
  return new Date(expiresAt).toLocaleDateString(portalLocale(), {
    month: "short",
    day: "numeric",
  });
}
