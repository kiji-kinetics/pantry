import type {
  ConnectorDelivery,
  ConnectorDeliveryReceipt,
  ConnectorIdentity,
} from "@kiji-kinetics/contracts";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { SessionActorStub } from "@kiji-kinetics/actor-runtime/actors/actor-stubs";
import type { SessionId } from "@kiji-kinetics/kernel/ids";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { AlarmReconciler } from "@kiji-kinetics/actor-runtime/actors/lifecycle/actor-alarm";
import type { SessionActorRoute } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type {
  CaseWorkCodec,
  CaseWorkCommand,
  CaseWorkOutcome,
  ConnectorCaseWorkClaim,
} from "../connector-case-work";
import type { Variant } from "@kiji-kinetics/type-utils";
import type {
  ConnectorDeliveryRequest,
  ConnectorDeliveryResult,
  ConnectorIngressAcceptance,
  ConnectorResult,
} from "./types";

export interface ChannelAdapter {
  readonly name: string;
  createSchema(storage: DurableObjectStorage): void;
  readonly alarmDue?: ChannelAlarmDue;
  beforeCaseWork?(scope: OrganisationExecutionScope): Promise<void>;
  alarmSteps?(scope: OrganisationExecutionScope): ChannelAlarmSteps;
}

export type ChannelAlarmDue = (sql: SqlStorage) => readonly AlarmReconciler[];

export type ChannelAlarmSteps = Readonly<{
  together: readonly ChannelAlarmStep[];
  inOrder: readonly ChannelAlarmStep[];
}>;

export type ChannelAlarmStep = Readonly<{
  name: string;
  run: () => Promise<unknown>;
}>;

export type ConnectorChannels = Readonly<{
  adapters: readonly ChannelAdapter[];
  caseWork: CaseWorkChannel<CaseWorkCommand>;
  delivery: DeliveryChannel<unknown>;
}>;

export type LiveCaseTurn = Readonly<{
  sessionId: SessionId;
  sessionRoute: SessionActorRoute;
}>;

export type CaseWorkSteer = Readonly<{
  requesterPersonId: string;
  text: string;
  message: Parameters<
    SessionActorStub["steerCanonicalEmbeddedHarnessTurn"]
  >[0]["message"];
}>;

export interface CaseWorkChannel<Command extends CaseWorkCommand> {
  readonly codec: CaseWorkCodec<Command>;
  runTurn(
    claim: ConnectorCaseWorkClaim<Command>,
    scope: OrganisationExecutionScope,
    identity: ConnectorIdentity,
  ): Promise<CaseWorkOutcome>;
  tellAttemptsExhausted(
    claim: ConnectorCaseWorkClaim<Command>,
    work: Variant<ConnectorCaseWorkClaim<Command>["work"], "exhausted_notice">,
    scope: OrganisationExecutionScope,
    identity: ConnectorIdentity,
  ): Promise<CaseWorkOutcome>;
  liveTurn(running: Command): LiveCaseTurn | null;
  replyMaySteer(reply: Command, running: Command): boolean;
  steerInput(reply: Command): CaseWorkSteer | null;
  steerPlaced(reply: Command): Promise<void>;
}

export interface DeliveryChannel<Read> {
  startRead(input: ConnectorDeliveryRequest): Promise<Read> | null;
  send(
    input: ConnectorDeliveryRequest,
    scope: OrganisationExecutionScope,
    read: Promise<Read> | null,
  ): Promise<ConnectorDeliveryResult>;
  delivered(
    sql: SqlStorage,
    delivery: ConnectorDelivery,
    receipt: ConnectorDeliveryReceipt,
  ): void;
}

export type ConnectorChannelHost = Readonly<{
  storage: DurableObjectStorage;
  env: Env;
  trackExecution<Value>(start: () => Promise<Value>): Promise<Value>;
  admitAtScope(
    scope: OrganisationExecutionScope,
    identity: ConnectorIdentity,
  ): Promise<OrganisationExecutionScope | null>;
  acceptIngressAtScope(
    scope: OrganisationExecutionScope,
    raw: unknown,
  ): Promise<ConnectorIngressAcceptance>;
  deliverAtScope(
    scope: OrganisationExecutionScope,
    raw: unknown,
  ): Promise<ConnectorResult<ConnectorDeliveryResult>>;
  wakeCaseWorkDrain(): void;
}>;

export type ConnectorModuleHost = Readonly<{
  ctx: DurableObjectState;
  env: Env;
  admitExecution(
    identity: ConnectorIdentity,
  ): Promise<OrganisationExecutionScope | null>;
  armAlarm(): Promise<ConnectorResult<null>>;
  trackExecution<Value>(start: () => Promise<Value>): Promise<Value>;
}>;
