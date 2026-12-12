import type {
  PresenceProtocol,
  PresenceRoomClientMessage,
} from "@kiji-kinetics/collaboration";
import type { AuthorizedOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { Variant } from "@kiji-kinetics/type-utils";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import {
  RoomSockets,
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
export class PresenceRoom<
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
      participantAccess?(
        participant: CollaborationParticipantCheck,
        scope: OrganisationExecutionScope,
      ): Promise<CollaborationParticipantAccess>;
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
