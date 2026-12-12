import { controlError } from "@kiji-kinetics/control/worker/http";
import type { AuthorizedOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { resolveUser } from "@kiji-kinetics/tenancy/data/control-plane";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type {
  CollaborationSocketFeatures,
  CollaborationSocketRoom,
} from "./room-sockets";

/** A room that a person opens with the name that the others see. */
type OpenableRoom = CollaborationSocketRoom & {
  open(
    authorized: AuthorizedOrganisationRequest,
    displayName: string,
    scope: OrganisationExecutionScope,
    features: CollaborationSocketFeatures,
  ): Promise<Response>;
};

/**
 * The rooms of one kind in the Organisation actor, one for each
 * Organisation, such as the Costs sheet and the Books. A room is built at
 * its first use and leaves the map when its last socket closed, so an idle
 * Organisation holds none.
 */
export class OrganisationRooms<Room extends OpenableRoom> {
  readonly #rooms = new Map<OrganisationId, Room>();
  readonly #env: Pick<Env, "DB">;
  readonly #build: (
    organisationId: OrganisationId,
    onEmpty: () => void,
  ) => Room;

  constructor(
    env: Pick<Env, "DB">,
    build: (organisationId: OrganisationId, onEmpty: () => void) => Room,
  ) {
    this.#env = env;
    this.#build = build;
  }

  /** The room of an Organisation, built now if it has none. */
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

  /** The room of a socket after a wake: its key is the Organisation. */
  socketRoom(
    organisationId: OrganisationId,
    key: string,
  ): CollaborationSocketRoom | null {
    return key === organisationId ? this.room(organisationId) : null;
  }

  /** Opens a socket with the person's name, which the others see. */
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
