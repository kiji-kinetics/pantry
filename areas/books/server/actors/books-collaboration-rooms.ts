import { authorizeOrganisationSocket } from "@kiji-kinetics/control/worker/admission/organisation-socket";
import type { PlacedActorRpc } from "@kiji-kinetics/actor-runtime/actors/actor-stubs";
import {
  requireActiveOrganisationActor,
  requireActiveOrganisationActorAtScope,
} from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  newRequestId,
  parseOrganisationId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { errorMessage } from "@kiji-kinetics/std";
import {
  collaborationSocketFeatures,
  openRoomSockets,
  type CollaborationParticipantAccess,
  type CollaborationParticipantCheck,
} from "@kiji-kinetics/collaboration/worker/collaboration-room";
import type {
  CollaborationRoomRoute,
  CollaborationSocketRooms,
} from "@kiji-kinetics/collaboration/worker/collaboration-room-dispatch";
import { OrganisationRooms } from "@kiji-kinetics/collaboration/worker/organisation-rooms";
import { PresenceRoom } from "@kiji-kinetics/collaboration/worker/presence-room";
import { createPresenceProtocol } from "@kiji-kinetics/collaboration";
import {
  BOOKS_ROOM_FRAME_LIMIT,
  BOOKS_ROOM_SPEC,
  type BooksRoomEvent,
  type BooksSelection,
} from "@kiji-kinetics/area-books-contract/ui/books-room";
import type { BooksRoomEnv } from "@kiji-kinetics/area-books-contract/server/books-entries";

/*
 * The room of the Books page in the Organisation actor (Plan 111): one room
 * for each Organisation, of the kind `books`. It is a room of presence only:
 * it stores nothing. Only an admin and the owner join it, as only they read
 * the books. After each change of the books, the room tells each open page
 * the month that changed; the page reads it again through its route.
 */

type BooksRoom = PresenceRoom<BooksSelection, BooksRoomEvent>;

const BOOKS_ROOM_PROTOCOL = createPresenceProtocol<
  BooksSelection,
  BooksRoomEvent
>(BOOKS_ROOM_SPEC);

const SOCKET_PATH = /^\/v1\/control\/organisations\/([^/]+)\/books\/socket$/u;

/** The organisation of a socket path of the Books, or null. */
function matchBooksSocket(pathname: string): OrganisationId | null {
  const match = SOCKET_PATH.exec(pathname);
  if (match?.[1] === undefined) return null;
  try {
    const organisationId = parseOrganisationId(decodeURIComponent(match[1]));
    return organisationId.ok ? organisationId.value : null;
  } catch {
    return null;
  }
}

/** An admin or the owner reads the books; any other role is refused. */
function booksReader(
  participant: CollaborationParticipantCheck,
): Promise<CollaborationParticipantAccess> {
  const role = participant.membership.role;
  return Promise.resolve(
    role === "owner" || role === "admin" ? "edit" : "refused",
  );
}

export class BooksRooms extends OrganisationRooms<BooksRoom> {
  readonly #ctx: DurableObjectState;

  constructor(ctx: DurableObjectState, env: Env) {
    super(
      env,
      (organisationId, onEmpty) =>
        new PresenceRoom({
          ctx,
          env,
          organisationId,
          protocol: BOOKS_ROOM_PROTOCOL,
          frameLimit: BOOKS_ROOM_FRAME_LIMIT,
          route: { kind: "books", key: organisationId },
          closeReason: "Books disconnected",
          onEmpty,
          participantAccess: booksReader,
        }),
    );
    this.#ctx = ctx;
  }

  /**
   * The books of the Organisation changed in `month`. With no page open,
   * the room is not built and nothing runs.
   */
  async changed(
    organisationId: OrganisationId,
    month: string | null,
  ): Promise<void> {
    const open = openRoomSockets(this.#ctx, "books").some(
      (socket) => socket.key === organisationId,
    );
    if (open) await this.room(organisationId).send({ kind: "changed", month });
  }
}

/** The route and the socket room of the Books, for the Organisation actor. */
export function booksCollaborationRooms(rooms: BooksRooms) {
  const route: CollaborationRoomRoute = (pathname) => {
    const organisationId = matchBooksSocket(pathname);
    if (organisationId === null) return null;
    return {
      checksOrganisationRecord: true,
      async authorize(request, env) {
        const authorized = await authorizeOrganisationSocket(
          request,
          env,
          organisationId,
          "admin",
        );
        if (!authorized.ok) return authorized;
        return {
          ok: true,
          organisationId: authorized.organisationId,
          respond: (scope) =>
            rooms.open(authorized, scope, collaborationSocketFeatures(request)),
        };
      },
    };
  };
  const sockets: Pick<CollaborationSocketRooms, "books"> = {
    books: (organisationId, key) => rooms.socketRoom(organisationId, key),
  };
  return { route, sockets };
}

/** The Organisation actor as the Books tell it of a change. */
type BooksRoomActor = PlacedActorRpc & {
  booksChanged(
    input: Readonly<{ organisationId: OrganisationId; month: string | null }>,
  ): Promise<Result<null, never>>;
};

/**
 * Tells the open Books pages of an Organisation that `month` changed. With
 * the admitted scope of the change, it reads no D1 to find the actor. A
 * failure only delays the pages until their next read: it is traced and
 * changes nothing.
 */
export async function booksChanged(
  env: BooksRoomEnv,
  at: OrganisationExecutionScope | OrganisationId,
  month: string | null,
): Promise<void> {
  try {
    const now = Date.now();
    const organisationId = typeof at === "string" ? at : at.organisationId;
    const organisation =
      typeof at === "string"
        ? await requireActiveOrganisationActor<BooksRoomActor>({
            env,
            organisationId,
            now,
          })
        : await requireActiveOrganisationActorAtScope<BooksRoomActor>({
            env,
            scope: at,
            now,
          });
    await organisation.booksChanged({ organisationId, month });
  } catch (error) {
    traceWarn("books.room_signal_failed", {
      requestId: newRequestId(),
      detail: errorMessage(error),
    });
  }
}
