import type { AuthorizedOrganisationRequest } from "./authorization";

/**
 * What a page request changes, for the activity of the Organisation (FND-12).
 * The authorization of a request notes who may change something with it, and
 * the admission or the handler notes the name of the change. The router reads
 * the note after the answer and writes one line.
 */
type RequestChange = Readonly<{
  authorized: AuthorizedOrganisationRequest;
  /** The name of the change, when the body and not the path decides it. */
  name: string | null;
  /** The record of the change, when only the handler knows it. */
  subjectId: string | null;
  /**
   * The key of an admitted request. The admission answers a repeated request
   * from its receipt, so both write one line. Null: each request is a change.
   */
  key: string | null;
}>;

/** A note lives as long as its request. */
const notes = new WeakMap<Request, RequestChange>();

/** The person of a request that may change something. */
export function noteAuthorizedChange(
  request: Request,
  authorized: AuthorizedOrganisationRequest,
): void {
  notes.set(request, { authorized, name: null, subjectId: null, key: null });
}

/** Adds what the change is. A request that may change nothing keeps no note. */
export function noteChange(
  request: Request,
  change: Partial<Omit<RequestChange, "authorized">>,
): void {
  const note = notes.get(request);
  if (note !== undefined) notes.set(request, { ...note, ...change });
}

export function notedChange(request: Request): RequestChange | null {
  return notes.get(request) ?? null;
}
