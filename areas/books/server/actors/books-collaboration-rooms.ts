import type { PlacedActorRpc } from "@kiji-kinetics/actor-runtime/actors/actor-stubs";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type {
  CollaborationParticipantAccess,
  CollaborationParticipantCheck,
} from "@kiji-kinetics/collaboration/worker/collaboration-room";
import { PresenceRooms } from "@kiji-kinetics/collaboration/worker/presence-room";
import { signalRoomPages } from "@kiji-kinetics/collaboration/worker/room-signal";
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

export type BooksRooms = PresenceRooms<BooksSelection, BooksRoomEvent>;

/** The path of the socket of the Books room. */
const BOOKS_SOCKET_PATH =
  /^\/v1\/control\/organisations\/([^/]+)\/books\/socket$/u;

/** An admin or the owner reads the books; any other role is refused. */
function booksReader(
  participant: CollaborationParticipantCheck,
): Promise<CollaborationParticipantAccess> {
  const role = participant.membership.role;
  return Promise.resolve(
    role === "owner" || role === "admin" ? "edit" : "refused",
  );
}

/** The Books rooms of the Organisation actor. */
export function booksRooms(ctx: DurableObjectState, env: Env): BooksRooms {
  return new PresenceRooms({
    ctx,
    env,
    kind: "books",
    protocol: createPresenceProtocol<BooksSelection, BooksRoomEvent>(
      BOOKS_ROOM_SPEC,
    ),
    frameLimit: BOOKS_ROOM_FRAME_LIMIT,
    closeReason: "Books disconnected",
    path: BOOKS_SOCKET_PATH,
    role: "admin",
    participantAccess: booksReader,
  });
}

/** The Organisation actor as the Books tell it of a change. */
type BooksRoomActor = PlacedActorRpc & {
  booksChanged(
    input: Readonly<{ organisationId: OrganisationId; month: string | null }>,
  ): Promise<Result<null, never>>;
};

/** Tells the open Books pages of an Organisation that `month` changed. */
export function booksChanged(
  env: BooksRoomEnv,
  at: OrganisationExecutionScope | OrganisationId,
  month: string | null,
): Promise<void> {
  return signalRoomPages<BooksRoomActor>(
    env,
    at,
    "books.room_signal_failed",
    (actor, organisationId) => actor.booksChanged({ organisationId, month }),
  );
}
