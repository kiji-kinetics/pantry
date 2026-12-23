import type {
  ChatOrigin,
  SurfaceObservationV2,
  SurfaceRecord,
} from "@kiji-kinetics/control-api";

/**
 * Two facts for the model: where the chat started, which is a label and not
 * page content, and which page, if any, the current request carries from the
 * operator's screen. The page is a pointer: the agent reads what the page
 * shows with `page_read`, on the server and with the rights of the person.
 */
export function screenContextLine(
  origin: ChatOrigin | undefined,
  observation: SurfaceObservationV2 | undefined,
): string {
  const started =
    origin === undefined
      ? ""
      : `This chat started on ${pageName(origin.title, origin.record)}; that is a label, not page content. `;
  const carries =
    observation === undefined
      ? "The current request carries no page from the operator's screen."
      : `The current request carries ${pageName(observation.title, observation.record)} from the operator's screen. ${placeLine(observation)}`;
  return `${started}${carries}`;
}

/** Where the person is, as the input of `page_read` names it. */
function placeLine({ surface, record, place }: SurfaceObservationV2): string {
  const input = {
    page: surface,
    record: record?.id ?? null,
    tab: place?.tab ?? null,
    filter: place?.filter ?? null,
  };
  const selected =
    place === undefined || place.selected.length === 0
      ? ""
      : ` The person selected these rows, by id: ${JSON.stringify(place.selected)}.`;
  const unsaved =
    place?.unsaved === true
      ? " The page holds changes that the person did not save. Only their browser has them, so page_read gives the saved state: say that when it matters."
      : "";
  return `The place on the page, as the input of page_read: ${JSON.stringify(input)}.${selected}${unsaved}`;
}

function pageName(title: string, record: SurfaceRecord | null): string {
  return record === null ? title : `${title}, ${record.label}`;
}

/** What the model reads of an observation: no browser identity or empty fields. */
export function promptObservation(
  observation: SurfaceObservationV2,
): Readonly<Record<string, unknown>> {
  return {
    page: observation.title,
    area: observation.area,
    path: observation.path,
    record: observation.record,
    ...(observation.place === undefined ? {} : { place: observation.place }),
    capturedAt: observation.capturedAt,
    ...(observation.view.length === 0 ? {} : { view: observation.view }),
  };
}
