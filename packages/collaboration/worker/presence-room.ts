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
  openRoomSockets,
  RoomSockets,
  type CollaborationRoomKind,
  type CollaborationParticipantAccess,
  type CollaborationParticipantCheck,
  type CollaborationSocketFeatures,
  type CollaborationSocketRoom,
  type CollaborationSocketRoute,
} from "./room-sockets";

type Join = Variant<PresenceRoomClientMessage<unknown>, "join">;

/**
 * A room of presence only (FND-10, Plan 111), for a page with no shared
 * document, such as the Books. It shares the sockets, the presence, the
 * access checks and the sweep of a document room, and it has no document, no
 * sync and no storage. A client joins; the room checks its access live and
 * answers with its session. The page tells the room of an event, such as a
 * change of its data, and the room sends it to each socket whose access
 * holds. An event carries no content.
 */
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

  /**
   * Sends `event` to each socket of the room whose access holds, checked as
   * for presence: at most `PRESENCE_ACCESS_REUSE_MS` late.
   */
  send(event: Event): Promise<void> {
    this.#sockets.holdWork();
    return this.#sockets
      .enqueue(this.#send.bind(this, event))
      .finally(this.#sockets.releaseWork.bind(this.#sockets));
  }

  async #send(event: Event): Promise<void> {
    if (this.#sockets.dropped) return;
    const admission = await this.#sockets.presenceScope();
    if (!admission.ok) {
      await this.#sockets.closeAll();
      return;
    }
    const frame = this.#protocol.encodeServerMessage(event);
    for (const peer of await this.#sockets.peers()) {
      const access = await this.#sockets.presenceAccess(peer, admission.value);
      if (!access.ok) this.#sockets.refuse(peer.socket, access.error.code);
      else this.#sockets.send(peer.socket, frame);
    }
  }

  /** A client joins: its access, checked live, and its session. */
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

/**
 * The presence rooms of one page in the Organisation actor, such as the Books
 * and the recipe sheets: one room for each Organisation. A person joins
 * through the socket route; a change of the page's data reaches each open
 * page through `send`. With no page open, no room is built and `send` runs
 * nothing.
 */
export class PresenceRooms<
  Selection,
  Event extends Readonly<{ kind: string }>,
> extends OrganisationRooms<PresenceRoom<Selection, Event>> {
  readonly #ctx: DurableObjectState;
  readonly #kind: CollaborationRoomKind;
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
      /** The path of the socket. Its first group is the Organisation. */
      path: RegExp;
      /** The least role that opens a socket. */
      role: ControlRole;
      /** The feature's own check, after the role (see `RoomSockets`). */
      participantAccess?: ParticipantAccess;
    }>,
  ) {
    const { kind, path, role, participantAccess, ...room } = input;
    super(
      input.env,
      (organisationId, onEmpty) =>
        new PresenceRoom({
          ...room,
          organisationId,
          route: { kind, key: organisationId },
          onEmpty,
          ...(participantAccess === undefined ? {} : { participantAccess }),
        }),
    );
    this.#ctx = input.ctx;
    this.#kind = kind;
    this.#path = path;
    this.#role = role;
  }

  /** Sends `event` to the open pages of the Organisation, if any. */
  async send(organisationId: OrganisationId, event: Event): Promise<void> {
    const open = openRoomSockets(this.#ctx, this.#kind).some(
      (socket) => socket.key === organisationId,
    );
    if (open) await this.room(organisationId).send(event);
  }

  /**
   * The route of the socket, for the Organisation actor. The actor finds the
   * room of a socket after a wake through `socketRoom`.
   */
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

/** The Organisation that the first group of `path` names, or null. */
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
