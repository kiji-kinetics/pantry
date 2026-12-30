import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type {
  OrganisationAdmissionAction,
  OrganisationUserAuthority,
  RequestAuthority,
} from "@kiji-kinetics/contracts";
import { assertNever, canonicalJson } from "@kiji-kinetics/std";
import {
  parseControlSessionId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import { parseUserId, type UserId } from "@kiji-kinetics/control-api/ids";
import { resolveControlSessionById } from "../data/control-plane";
import type { ActiveControlSession } from "../data/control-plane";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { Variant } from "@kiji-kinetics/type-utils";
import {
  inboxAutomationRecords,
  workflowAutomationRecords,
  type AutomationRecordCondition,
} from "./automation-records";

export type { OrganisationAdmissionAction, OrganisationUserAuthority };

export type OrganisationAccessBindings = Pick<Env, "DB">;

export type OrganisationAccessFence = Readonly<{
  placementEpoch: number;
  placementCellId: string;
  fenceToken: string;
}>;

export function acceptedExecutionAuthority(
  sessionId: string,
  turnId: string,
): OrganisationUserAuthority {
  return {
    kind: "accepted_execution",
    acceptedExecutionId: JSON.stringify([sessionId, turnId]),
  };
}

export type OrganisationAccessFailure = Readonly<{
  code:
    | "authority_unavailable"
    | "membership_ineligible"
    | "instance_ineligible"
    | "scope_forbidden";
}>;

type AccessAnswer = Promise<Result<null, OrganisationAccessFailure>>;

export interface OrganisationAccess {
  checkAuthority(
    input: Readonly<{
      authority: RequestAuthority;
      userAuthority: OrganisationUserAuthority;
      action: OrganisationAdmissionAction;
    }>,
  ): AccessAnswer;
  checkAutomation(
    input: Readonly<{
      authority: Variant<
        RequestAuthority,
        "workflow" | "agent_mailbox" | "whatsapp_support"
      >;
      action: OrganisationAdmissionAction;
    }>,
  ): AccessAnswer;
  checkUser(
    input: Readonly<{
      userId: UserId;
      authority: OrganisationUserAuthority;
      action: OrganisationAdmissionAction;
    }>,
  ): AccessAnswer;
}

export function createOrganisationAccess(
  env: OrganisationAccessBindings,
  organisationId: OrganisationId,
  database: OrganisationDatabase,
  fence: OrganisationAccessFence,
): OrganisationAccess {
  return new NativeOrganisationAccess(
    env,
    organisationId,
    database,
    fence,
    new Map(),
    "each_call",
  );
}

export function organisationAccessOfOneRead(
  access: OrganisationAccess,
): OrganisationAccess {
  return access instanceof NativeOrganisationAccess
    ? access.ofOneRead()
    : access;
}

const READ_ANSWER_MS = 5_000;

function questionAuthority(authority: OrganisationUserAuthority): unknown {
  return authority.kind === "disclosure_recipient"
    ? { kind: authority.kind }
    : authority;
}

type AskedUserAnswers = Map<
  string,
  Readonly<{ at: number; answer: AccessAnswer }>
>;

const ORGANISATION_COLUMNS = `EXISTS (SELECT 1 FROM organisation_placement p
      WHERE p.organisation_id = ? AND p.status = 'active' AND p.placement_epoch = ?
        AND p.placement_cell_id = ? AND p.fence_token = ?) AS fenceCurrent,
    (SELECT o.status FROM organisation o WHERE o.organisation_id = ?) AS organisationStatus,
    (SELECT b.lifecycle FROM organisation_onboarding b WHERE b.organisation_id = ?) AS lifecycle`;

const ENDED_LIFECYCLES: ReadonlySet<unknown> = new Set(["purging", "purged"]);

const ELIGIBLE_STATUSES: ReadonlySet<unknown> = new Set(["active", "deleted"]);

type OrganisationRow = Readonly<{
  fenceCurrent: unknown;
  organisationStatus: unknown;
  lifecycle: unknown;
}>;

class NativeOrganisationAccess implements OrganisationAccess {
  constructor(
    private readonly env: OrganisationAccessBindings,
    private readonly organisationId: OrganisationId,
    private readonly database: OrganisationDatabase,
    private readonly fence: OrganisationAccessFence,
    private readonly asked: AskedUserAnswers,
    private readonly asks: "each_call" | "one_time_for_one_read",
  ) {}

  ofOneRead(): OrganisationAccess {
    return new NativeOrganisationAccess(
      this.env,
      this.organisationId,
      this.database,
      this.fence,
      this.asked,
      "one_time_for_one_read",
    );
  }

  checkUser(
    input: Parameters<OrganisationAccess["checkUser"]>[0],
  ): AccessAnswer {
    const question = canonicalJson([
      input.userId,
      questionAuthority(input.authority),
      input.action,
    ]);
    const now = Date.now();
    const known = this.asked.get(question);
    if (
      this.asks === "one_time_for_one_read" &&
      known !== undefined &&
      now - known.at < READ_ANSWER_MS
    )
      return known.answer;
    for (const [earlier, { at }] of this.asked)
      if (now - at >= READ_ANSWER_MS) this.asked.delete(earlier);
    const answer = this.askUser(input);
    this.asked.set(question, { at: now, answer });
    return answer;
  }

  private async askUser(
    input: Parameters<OrganisationAccess["checkUser"]>[0],
  ): AccessAnswer {
    if (
      (input.authority.kind === "disclosure_recipient" &&
        input.action !== "disclose") ||
      (input.authority.kind === "authenticated_provider_event" &&
        input.action !== "execute")
    )
      return { ok: false, error: { code: "scope_forbidden" } };
    const [member, session] = await Promise.all([
      this.readMember(input.userId),
      this.nativeSession(input),
    ]);
    if (!member.ok) return member;
    if (!session.ok) return session;
    const role = member.value;
    if (
      role === "viewer" &&
      input.action !== "disclose" &&
      input.action !== "replay"
    )
      return { ok: false, error: { code: "membership_ineligible" } };
    return { ok: true, value: null };
  }

  private async readMember(
    userId: UserId,
  ): Promise<Result<string, OrganisationAccessFailure>> {
    try {
      const row = await this.database
        .withSession("first-primary")
        .prepare(
          `SELECT ${ORGANISATION_COLUMNS},
    (SELECT g.role FROM service_role_grant g
      WHERE g.organisation_id = ? AND g.user_id = ? AND g.status = 'active') AS role`,
        )
        .bind(...this.organisationBindings(), this.organisationId, userId)
        .first<OrganisationRow & { role: unknown }>();
      const organisation = organisationEligibility(row);
      if (!organisation.ok) return organisation;
      return typeof row?.role === "string"
        ? { ok: true, value: row.role }
        : { ok: false, error: { code: "membership_ineligible" } };
    } catch {
      return { ok: false, error: { code: "authority_unavailable" } };
    }
  }

  private async nativeSession(
    input: Parameters<OrganisationAccess["checkUser"]>[0],
  ): Promise<Result<null, OrganisationAccessFailure>> {
    if (input.authority.kind !== "authenticated_session")
      return { ok: true, value: null };
    const sessionId = parseControlSessionId(input.authority.nativeSessionId);
    if (!sessionId.ok) return { ok: false, error: { code: "scope_forbidden" } };
    try {
      const session = await resolveControlSessionById({
        db: this.env.DB,
        controlSessionId: sessionId.value,
        now: Date.now(),
      });
      return session.ok && session.value.userId === input.userId
        ? { ok: true, value: null }
        : { ok: false, error: { code: "membership_ineligible" } };
    } catch {
      return { ok: false, error: { code: "authority_unavailable" } };
    }
  }

  async checkAuthority(
    input: Parameters<OrganisationAccess["checkAuthority"]>[0],
  ): AccessAnswer {
    if (input.authority.organisationId !== this.organisationId)
      return { ok: false, error: { code: "scope_forbidden" } };
    switch (input.authority.kind) {
      case "control": {
        const userId = parseUserId(input.authority.userId);
        if (!userId.ok)
          return { ok: false, error: { code: "scope_forbidden" } };
        return this.checkUser({
          userId: userId.value,
          authority: input.userAuthority,
          action: input.action,
        });
      }
      case "direct_conversation":
      case "shared_conversation": {
        try {
          const row = await this.database
            .prepare(
              `SELECT user_id AS userId FROM service_role_grant
             WHERE organisation_id = ? AND person_id = ? AND role = ? AND status = 'active'`,
            )
            .bind(
              this.organisationId,
              input.authority.requesterPersonId,
              input.authority.role,
            )
            .first<{ userId: unknown }>();
          const userId =
            row === null || typeof row.userId !== "string"
              ? null
              : parseUserId(row.userId);
          if (userId === null || !userId.ok)
            return { ok: false, error: { code: "membership_ineligible" } };
          return this.checkUser({
            userId: userId.value,
            authority: input.userAuthority,
            action: input.action,
          });
        } catch {
          return { ok: false, error: { code: "authority_unavailable" } };
        }
      }
      case "workflow":
      case "agent_mailbox":
      case "whatsapp_support":
        return this.checkAutomation({
          authority: input.authority,
          action: input.action,
        });
      default:
        return assertNever(input.authority);
    }
  }

  async checkAutomation(
    input: Parameters<OrganisationAccess["checkAutomation"]>[0],
  ): AccessAnswer {
    if (input.authority.organisationId !== this.organisationId)
      return { ok: false, error: { code: "scope_forbidden" } };
    let current: AutomationRecordCondition;
    switch (input.authority.kind) {
      case "workflow":
        current = workflowAutomationRecords
          .use()
          .workflowIsCurrent(input.authority);
        break;
      case "agent_mailbox":
        current = inboxAutomationRecords
          .use()
          .agentMailboxIsCurrent(input.authority);
        break;
      case "whatsapp_support":
        current = inboxAutomationRecords
          .use()
          .whatsAppSupportIsCurrent(input.authority);
        break;
      default:
        return assertNever(input.authority);
    }
    try {
      const row = await this.database
        .withSession("first-primary")
        .prepare(
          `SELECT ${ORGANISATION_COLUMNS}, (${current.sql}) AS automationCurrent`,
        )
        .bind(...this.organisationBindings(), ...current.bindings)
        .first<OrganisationRow & { automationCurrent: unknown }>();
      const organisation = organisationEligibility(row);
      if (!organisation.ok) return organisation;
      return row?.automationCurrent === 1
        ? { ok: true, value: null }
        : { ok: false, error: { code: "membership_ineligible" } };
    } catch {
      return { ok: false, error: { code: "authority_unavailable" } };
    }
  }

  private organisationBindings(): readonly (string | number)[] {
    return [
      this.organisationId,
      this.fence.placementEpoch,
      this.fence.placementCellId,
      this.fence.fenceToken,
      this.organisationId,
      this.organisationId,
    ];
  }
}

function organisationEligibility(
  row: OrganisationRow | null,
): Result<null, OrganisationAccessFailure> {
  if (row?.fenceCurrent !== 1)
    return { ok: false, error: { code: "authority_unavailable" } };
  if (
    !ELIGIBLE_STATUSES.has(row.organisationStatus) ||
    ENDED_LIFECYCLES.has(row.lifecycle)
  )
    return { ok: false, error: { code: "instance_ineligible" } };
  return { ok: true, value: null };
}

export type AuthorizedConversationScope = Readonly<{
  organisationId: OrganisationId;
  userId: UserId;
  accountAuthority: OrganisationUserAuthority;
}>;

export function authenticatedConversationScope(
  organisationId: OrganisationId,
  session: ActiveControlSession,
): AuthorizedConversationScope {
  return {
    organisationId,
    userId: session.userId,
    accountAuthority: {
      kind: "authenticated_session",
      nativeSessionId: session.controlSessionId,
    },
  };
}
