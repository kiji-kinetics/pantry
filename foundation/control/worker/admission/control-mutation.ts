import type { Variant } from "@kiji-kinetics/type-utils";
import { isRecord, settledValue } from "@kiji-kinetics/std";
import {
  resolveUser,
  type User,
} from "@kiji-kinetics/tenancy/data/control-plane";
import {
  hashPortalSubject,
  newControlMutationIdentity,
  parseControlMutationBoundary,
  prepareControlMutationReceipt,
  readControlMutationReplay,
  type ControlMutationBoundary,
  type ControlMutationIdentity,
  type ControlMutationReceiptScope,
  type ControlMutationReplay,
  type StoredControlMutationReceipt,
} from "@kiji-kinetics/tenancy/data/control-mutation";
import type { OnboardingProjectionV1 } from "@kiji-kinetics/contracts";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { QuerySource } from "@kiji-kinetics/tenancy/data/query-source";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { UserId } from "@kiji-kinetics/control-api/ids";
import type { AuthorizedOrganisationRequest } from "../authorization";
import { controlError, controlJson } from "../http";
import { controlCausationId } from "../mutation";
import { noteChange } from "../request-change";

type BoundaryKind = ControlMutationBoundary["kind"];

export type AdmittedMutation<K extends BoundaryKind> = Readonly<{
  boundary: Variant<ControlMutationBoundary, K>;
  scope: ControlMutationReceiptScope;
}>;

export type AdmittedUserMutation<K extends BoundaryKind> = AdmittedMutation<K> &
  Readonly<{ user: User }>;

type ReplayResponse<K extends BoundaryKind> = (
  receipt: StoredControlMutationReceipt,
  mutation: AdmittedMutation<K>,
) => Response | null | Promise<Response | null>;

export async function parseMutationBoundary<K extends BoundaryKind>(
  request: Request,
  body: Readonly<Record<string, unknown>>,
  kind: K,
): Promise<Variant<ControlMutationBoundary, K> | Response> {
  const boundary = await parseControlMutationBoundary({
    request,
    body,
    requireConfigurationVersion: kind === "configuration_versioned",
  });
  if (!boundary.ok || !hasBoundaryKind(boundary.value, kind)) {
    return controlError(
      boundary.ok ? "mutation_boundary_invalid" : boundary.error.code,
      422,
    );
  }
  noteChange(request, { key: boundary.value.idempotencyKey });
  return boundary.value;
}

function hasBoundaryKind<K extends BoundaryKind>(
  boundary: ControlMutationBoundary,
  kind: K,
): boundary is Variant<ControlMutationBoundary, K> {
  return boundary.kind === kind;
}

export async function resolveMutationUser(
  env: Env,
  userId: UserId,
): Promise<User | Response> {
  const user = await resolveUser({ db: env.DB, userId });
  return user ?? controlError("app_user_missing", 401);
}

export async function replayControlMutation<K extends BoundaryKind>(
  input: AdmittedMutation<K> &
    Readonly<{ db: QuerySource; replay?: ReplayResponse<K> }>,
): Promise<Response | null> {
  return answerReplay(input, await readControlMutationReplay(input));
}

function answerReplay<K extends BoundaryKind>(
  input: AdmittedMutation<K> & Readonly<{ replay?: ReplayResponse<K> }>,
  replay: ControlMutationReplay,
): Response | null | Promise<Response | null> {
  if (replay.kind === "conflict") {
    return controlError("idempotency_key_conflict", 409);
  }
  if (replay.kind === "absent") return null;
  return input.replay === undefined
    ? controlJson(replay.receipt.responseBody, replay.receipt.responseStatus)
    : input.replay(replay.receipt, {
        boundary: input.boundary,
        scope: input.scope,
      });
}

type MutationAdmission<K extends BoundaryKind> = Readonly<{
  request: Request;
  authorized: AuthorizedOrganisationRequest;
  body: Readonly<Record<string, unknown>>;
  boundary: K;
  route: string;
  operation: string;
  db?: QuerySource;
  replay?: ReplayResponse<NoInfer<K>>;
}>;

export async function admitControlMutation<K extends BoundaryKind>(
  input: MutationAdmission<K>,
): Promise<AdmittedMutation<K> | Response> {
  const boundary = await parseMutationBoundary(
    input.request,
    input.body,
    input.boundary,
  );
  if (boundary instanceof Response) return boundary;
  noteChange(input.request, { name: input.operation });
  const admitted = {
    boundary,
    scope: controlMutationScope(input.authorized, input.route, input.operation),
  };
  return (await replayMutation(input, admitted)) ?? admitted;
}

export async function admitUserMutation<K extends BoundaryKind>(
  input: MutationAdmission<K> &
    Readonly<{ env: Env; user: "before_replay" | "after_replay" }>,
): Promise<AdmittedUserMutation<K> | Response> {
  const userId = input.authorized.authenticated.session.userId;
  if (input.user === "after_replay") {
    const admitted = await admitControlMutation(input);
    if (admitted instanceof Response) return admitted;
    const user = await resolveMutationUser(input.env, userId);
    return user instanceof Response ? user : { ...admitted, user };
  }
  const boundary = await parseMutationBoundary(
    input.request,
    input.body,
    input.boundary,
  );
  if (boundary instanceof Response) return boundary;
  const admitted = {
    boundary,
    scope: controlMutationScope(input.authorized, input.route, input.operation),
  };
  const [userRead, replayRead] = await Promise.allSettled([
    resolveMutationUser(input.env, userId),
    readControlMutationReplay({
      ...admitted,
      db: input.db ?? input.authorized.executionScope.database,
    }),
  ]);
  const user = settledValue(userRead);
  if (user instanceof Response) return user;
  noteChange(input.request, { name: input.operation });
  const answer = await answerReplay(
    { ...admitted, replay: input.replay },
    settledValue(replayRead),
  );
  return answer ?? { ...admitted, user };
}

export function controlMutationScope(
  authorized: AuthorizedOrganisationRequest,
  route: string,
  operation: string,
): ControlMutationReceiptScope {
  return {
    userId: authorized.authenticated.session.userId,
    organisationScope: authorized.organisationId,
    route,
    operation,
  };
}

function replayMutation<K extends BoundaryKind>(
  input: MutationAdmission<K>,
  admitted: AdmittedMutation<K>,
): Promise<Response | null> {
  return replayControlMutation({
    ...admitted,
    db: input.db ?? input.authorized.executionScope.database,
    replay: input.replay,
  });
}

export async function controlMutationIdentity(
  request: Request,
  user: Pick<User, "issuer" | "subject">,
  now: number,
): Promise<ControlMutationIdentity> {
  return newControlMutationIdentity({
    portalSubjectHash: await hashPortalSubject(user.issuer, user.subject),
    causationId: controlCausationId(request),
    now,
  });
}

export async function recordSessionMutationReceipt(
  authorized: AuthorizedOrganisationRequest,
  mutation: AdmittedMutation<BoundaryKind>,
  response: Readonly<{ status: number; body: unknown }>,
  now: number,
): Promise<void> {
  await prepareControlMutationReceipt(authorized.executionScope.database, {
    scope: mutation.scope,
    boundary: mutation.boundary,
    identity: newControlMutationIdentity({
      portalSubjectHash: await hashPortalSubject(
        "control",
        authorized.authenticated.session.userId,
      ),
      causationId: mutation.boundary.idempotencyKey,
      now,
    }),
    responseStatus: response.status,
    responseBody: response.body,
  }).run();
}

export const onboardingProjection = definePort<
  (
    input: Readonly<{
      db: OrganisationDatabase;
      organisationId: OrganisationId;
      membership: AuthorizedOrganisationRequest["membership"];
      now: number;
    }>,
  ) => Promise<OnboardingProjectionV1 | null>
>("onboarding_projection");

export async function mutationProjection(
  authorized: AuthorizedOrganisationRequest,
  missing: string,
): Promise<OnboardingProjectionV1> {
  const projection = await onboardingProjection.use()({
    db: authorized.executionScope.database,
    organisationId: authorized.organisationId,
    membership: authorized.membership,
    now: Date.now(),
  });
  if (projection === null) throw new Error(missing);
  return projection;
}

export async function projectionResponse(
  authorized: AuthorizedOrganisationRequest,
  missing: string,
  fields: Readonly<Record<string, unknown>>,
  status?: number,
): Promise<Response> {
  const projection = await mutationProjection(authorized, missing);
  return controlJson({ kind: "success", projection, ...fields }, status);
}

export function projectionReplay(
  authorized: AuthorizedOrganisationRequest,
): (receipt: StoredControlMutationReceipt) => Promise<Response> {
  return async (receipt) => {
    if (
      !isRecord(receipt.responseBody) ||
      receipt.responseBody.organisation_id !== authorized.organisationId ||
      typeof receipt.responseBody.receipt_id !== "string"
    ) {
      throw new Error(
        "control mutation receipt projection identity is invalid",
      );
    }
    return projectionResponse(
      authorized,
      "control mutation replay projection is missing",
      { receipt: receipt.responseBody },
      receipt.responseStatus,
    );
  };
}
