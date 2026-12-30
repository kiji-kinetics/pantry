import type { AuthorizedOrganisationRequest } from "./authorization";

type RequestChange = Readonly<{
  authorized: AuthorizedOrganisationRequest;
  name: string | null;
  subjectId: string | null;
  key: string | null;
}>;

const notes = new WeakMap<Request, RequestChange>();

export function noteAuthorizedChange(
  request: Request,
  authorized: AuthorizedOrganisationRequest,
): void {
  notes.set(request, { authorized, name: null, subjectId: null, key: null });
}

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
