import { controlError } from "@kiji-kinetics/control/worker/http";
import type { AuthorizedOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { resolveUser } from "@kiji-kinetics/tenancy/data/control-plane";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import {
  openRoomSockets,
  type CollaborationRoomKind,
  type CollaborationSocketFeatures,
  type CollaborationSocketRoom,
} from "./room-sockets";

type OpenableRoom = CollaborationSocketRoom & {
  open(
    authorized: AuthorizedOrganisationRequest,
    displayName: string,
    scope: OrganisationExecutionScope,
    features: CollaborationSocketFeatures,
  ): Promise<Response>;
};

export class OrganisationRooms<Room extends OpenableRoom> {
  readonly #rooms = new Map<OrganisationId, Room>();
  readonly #ctx: DurableObjectState;
  readonly #env: Pick<Env, "DB">;
  readonly #kind: CollaborationRoomKind;
  readonly #build: (
    organisationId: OrganisationId,
    onEmpty: () => void,
  ) => Room;

  constructor(
    input: Readonly<{
      ctx: DurableObjectState;
      env: Pick<Env, "DB">;
      kind: CollaborationRoomKind;
    }>,
    build: (organisationId: OrganisationId, onEmpty: () => void) => Room,
  ) {
    this.#ctx = input.ctx;
    this.#env = input.env;
    this.#kind = input.kind;
    this.#build = build;
  }

  isOpen(organisationId: OrganisationId): boolean {
    return openRoomSockets(this.#ctx, this.#kind).some(
      (socket) => socket.key === organisationId,
    );
  }

  openRoom(organisationId: OrganisationId): Room | null {
    return this.isOpen(organisationId) ? this.room(organisationId) : null;
  }

  room(organisationId: OrganisationId): Room {
    const existing = this.#rooms.get(organisationId);
    if (existing !== undefined) return existing;
    const room = this.#build(organisationId, () => {
      if (this.#rooms.get(organisationId) === room)
        this.#rooms.delete(organisationId);
    });
    this.#rooms.set(organisationId, room);
    return room;
  }

  socketRoom(
    organisationId: OrganisationId,
    key: string,
  ): CollaborationSocketRoom | null {
    return key === organisationId ? this.room(organisationId) : null;
  }

  async open(
    authorized: AuthorizedOrganisationRequest,
    scope: OrganisationExecutionScope,
    features: CollaborationSocketFeatures,
  ): Promise<Response> {
    const identity = await resolveUser({
      db: this.#env.DB,
      userId: authorized.authenticated.session.userId,
    });
    if (identity === null || identity.displayName.length > 256)
      return controlError("access_revoked", 403);
    return this.room(authorized.organisationId).open(
      authorized,
      identity.displayName,
      scope,
      features,
    );
  }
}
