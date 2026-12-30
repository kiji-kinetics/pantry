import type {
  PresenceProtocol,
  PresenceRoomClientMessage,
} from "@kiji-kinetics/collaboration";
import type { AuthorizedOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import { authorizeOrganisationSocket } from "@kiji-kinetics/control/worker/admission/organisation-socket";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { Variant } from "@kiji-kinetics/type-utils";
import {
  parseOrganisationId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import type { ControlRole } from "@kiji-kinetics/tenancy/data/control-plane";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { CollaborationRoomRoute } from "./collaboration-room-dispatch";
import { OrganisationRooms } from "./organisation-rooms";
import {
  collaborationSocketFeatures,
  RoomSockets,
  type CollaborationRoomKind,
  type CollaborationParticipantAccess,
  type CollaborationParticipantCheck,
  type CollaborationSocketFeatures,
  type CollaborationSocketRoom,
  type CollaborationSocketRoute,
} from "./room-sockets";

type Join = Variant<PresenceRoomClientMessage<unknown>, "join">;

class PresenceRoom<
  Selection,
  Event extends Readonly<{ kind: string }>,
> implements CollaborationSocketRoom {
  readonly #protocol: PresenceProtocol<Selection, Event>;
  readonly #sockets: RoomSockets<
    Selection,
    "invalid_message" | "access_revoked" | "storage_unavailable" | "room_full",
    Join
  >;

  constructor(
    input: Readonly<{
      ctx: DurableObjectState;
      env: Env;
      organisationId: OrganisationId;
      protocol: PresenceProtocol<Selection, Event>;
      frameLimit: number;
      route: CollaborationSocketRoute;
      closeReason: string;
      onEmpty: () => void;
      role: ControlRole;
      participantAccess?: ParticipantAccess;
    }>,
  ) {
    const protocol = input.protocol;
    this.#protocol = protocol;
    this.#sockets = new RoomSockets({
      ctx: input.ctx,
      env: input.env,
      organisationId: input.organisationId,
      route: input.route,
      closeReason: input.closeReason,
      onEmpty: input.onEmpty,
      frameLimit: input.frameLimit,
      role: input.role,
      failureCodes: {
        invalidMessage: "invalid_message",
        accessRevoked: "access_revoked",
        storageUnavailable: "storage_unavailable",
        roomFull: "room_full",
      },
      parse: (frame) => protocol.parseClientMessage(frame),
      handle: this.#join.bind(this),
      presenceFrame: (participants) =>
        protocol.encodeServerMessage({
          kind: "presence_changed",
          participants,
        }),
      failureFrame: (code) =>
        protocol.encodeServerMessage({ kind: "failure", code }),
      participantAccess: input.participantAccess,
    });
  }

  open(
    authorized: AuthorizedOrganisationRequest,
    displayName: string,
    scope: OrganisationExecutionScope,
    features: CollaborationSocketFeatures,
  ): Promise<Response> {
    return this.#sockets.open(authorized, displayName, scope, features);
  }

  receive(socket: WebSocket, data: string | ArrayBuffer): void {
    this.#sockets.receive(socket, data);
  }

  closed(socket: WebSocket): void {
    this.#sockets.closed(socket);
  }

  sweep(): Promise<void> {
    return this.#sockets.sweep();
  }

  send(events: readonly Event[]): Promise<void> {
    return this.#sockets.signal(
      events.map((event) => this.#protocol.encodeServerMessage(event)),
    );
  }

  async #join(socket: WebSocket): Promise<void> {
    const admission = await this.#sockets.captureScope();
    if (!admission.ok) {
      await this.#sockets.closeAll();
      return;
    }
    const access = await this.#sockets.contentAccess(socket, admission.value);
    const attachment = this.#sockets.attachment(socket);
    if (access === null || attachment === null) return;
    this.#sockets.send(
      socket,
      this.#protocol.encodeServerMessage({
        kind: "joined",
        sessionId: attachment.sessionId,
        access,
      }),
    );
    await this.#sockets.refreshPresence("reuse");
  }
}

type ParticipantAccess = (
  participant: CollaborationParticipantCheck,
  scope: OrganisationExecutionScope,
) => Promise<CollaborationParticipantAccess>;

export class PresenceRooms<
  Selection,
  Event extends Readonly<{ kind: string }>,
> extends OrganisationRooms<PresenceRoom<Selection, Event>> {
  readonly #path: RegExp;
  readonly #role: ControlRole;

  constructor(
    input: Readonly<{
      ctx: DurableObjectState;
      env: Env;
      kind: CollaborationRoomKind;
      protocol: PresenceProtocol<Selection, Event>;
      frameLimit: number;
      closeReason: string;
      path: RegExp;
      role: ControlRole;
      participantAccess?: ParticipantAccess;
    }>,
  ) {
    const { kind, path, participantAccess, ...room } = input;
    super(
      { ctx: input.ctx, env: input.env, kind },
      (organisationId, onEmpty) =>
        new PresenceRoom({
          ...room,
          organisationId,
          route: { kind, key: organisationId },
          onEmpty,
          ...(participantAccess === undefined ? {} : { participantAccess }),
        }),
    );
    this.#path = path;
    this.#role = input.role;
  }

  async send(
    organisationId: OrganisationId,
    ...events: readonly Event[]
  ): Promise<void> {
    if (events.length === 0) return;
    await this.openRoom(organisationId)?.send(events);
  }

  route(): CollaborationRoomRoute {
    return (pathname) => {
      const organisationId = organisationOfPath(this.#path, pathname);
      if (organisationId === null) return null;
      return {
        checksOrganisationRecord: true,
        authorize: async (request, env) => {
          const authorized = await authorizeOrganisationSocket(
            request,
            env,
            organisationId,
            this.#role,
          );
          if (!authorized.ok) return authorized;
          return {
            ok: true,
            organisationId: authorized.organisationId,
            respond: (scope) =>
              this.open(
                authorized,
                scope,
                collaborationSocketFeatures(request),
              ),
          };
        },
      };
    };
  }
}

function organisationOfPath(
  path: RegExp,
  pathname: string,
): OrganisationId | null {
  const raw = path.exec(pathname)?.[1];
  if (raw === undefined) return null;
  try {
    const organisationId = parseOrganisationId(decodeURIComponent(raw));
    return organisationId.ok ? organisationId.value : null;
  } catch {
    return null;
  }
}
