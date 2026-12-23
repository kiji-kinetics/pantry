import React from "react";
import { useLocation } from "react-router";
import {
  PORTAL_PAGE_LABELS,
  PORTAL_SURFACE,
  SCREEN_READ_COMMAND,
  SCREEN_SURFACE,
  isAddressRecordPage,
  isPortalRecordPage,
  parseSurfaceObservation,
  portalPageTabs,
  surfaceCommandTarget,
  surfaceObservationBytes,
  type SurfacePageCommandV1,
  SURFACE_OBSERVATION_MAX_BYTES,
  type PortalPageViewSection,
  type PortalPageViewV1,
  type SurfaceArea,
  type AddressRecordPage,
  type PlaceRecordPage,
  type PortalNavigationCommand,
  type PortalPageTab,
  type SurfaceObservationV2,
  type SurfacePlace,
  type SurfaceRecord,
  type SurfaceSource,
} from "@kiji-kinetics/control-api";
import { leaveAsAgreed, leavingLosesChanges } from "../leave-guard";
import { pageAddress } from "../page-address";
import { showAgentLabel } from "./agent-surface-label";
import {
  readPortalRoute,
  workspacePageDescriptor,
  workspacePagePath,
  workspaceResourcePath,
  type WorkspaceDetailPage,
} from "../route";

/**
 * The page on the person's screen, for the chat beside it (Plan 87). A
 * message carries its mark, with no page code: its title, its navigation
 * group, its path, the record that it has open and the place on it. A page
 * that holds something only in the browser registers a view source, as Costs
 * does for its unsaved draft. The agent asks for that view with a command.
 */
export interface SurfaceViewSource {
  pageOrganisationId(): string;
  /** The Portal page that shows this view. */
  surfacePage(): WorkspaceDetailPage;
  capturePageView(): PortalPageViewV1 | null;
  /** The view commands that the agent may run on the page now (phase 4). */
  surfaceCommands?(): readonly string[];
  /** Runs an agent's view command with the page's own state changes. */
  runSurfaceCommand?(
    command: SurfacePageCommandV1["command"],
  ): Promise<SurfaceCommandOutcome>;
}

export type SurfaceCommandOutcome =
  Readonly<{ kind: "done" }> | Readonly<{ kind: "rejected"; message: string }>;

/** What a page command did, for the receipt that the bridge sends. */
type PageCommandResult =
  | Readonly<{ kind: "completed"; observation: SurfaceObservationV2 }>
  | Readonly<{ kind: "rejected"; message: string }>
  | Readonly<{ kind: "unavailable"; message: string }>;

type SurfaceOnScreen = Readonly<{
  page: WorkspaceDetailPage;
  path: string;
  record: SurfaceRecord | null;
  surfaceSessionId: string;
}>;

type OpenRecord = Readonly<{
  page: WorkspaceDetailPage;
  record: SurfaceRecord;
}>;

const BROWSER_INSTANCE_ID = crypto.randomUUID();
const RECORD_LABEL_LENGTH = 120;
const MAX_TABLE_ROWS = 200;
// About 5 KB of the 24 KiB limit, so the names never crowd out the view.
const MAX_SOURCES = 60;
const MAX_SELECTED = 50;
const SOURCE_KIND = /^[a-z][a-z0-9_]{0,59}$/;

let onScreen: SurfaceOnScreen | null = null;
const viewSources: SurfaceViewSource[] = [];
const openRecords: OpenRecord[] = [];
const placeSources: React.RefObject<AnyPlaceSource>[] = [];
const shownSources: (readonly SurfaceSource[])[] = [];

/** Follows the page on screen. The Portal frame calls it once. */
export function useSurfaceOnScreen(): void {
  const pathname = pageAddress(useLocation()).pathname;
  React.useEffect(followSurfaceOnScreen.bind(null, pathname), [pathname]);
}

function followSurfaceOnScreen(pathname: string): () => void {
  onScreen = surfaceOnScreen(pathname);
  publishSurfaceOnScreen();
  return leaveSurfaceOnScreen.bind(null, onScreen);
}

function leaveSurfaceOnScreen(left: SurfaceOnScreen | null): void {
  if (onScreen !== left) return;
  onScreen = null;
  publishSurfaceOnScreen();
}

/** The page on screen as the composer chip names it. */
export type SurfaceOnScreenView = Readonly<{
  page: WorkspaceDetailPage;
  area: SurfaceArea;
  title: string;
  record: SurfaceRecord | null;
  surfaceSessionId: string;
}>;

const screenListeners = new Set<() => void>();
let screenView: SurfaceOnScreenView | null = null;

/** The page on screen now, for a component that shows it. */
export function useSurfaceOnScreenView(): SurfaceOnScreenView | null {
  return React.useSyncExternalStore(subscribeSurfaceOnScreen, readScreenView);
}

export function surfaceOnScreenView(): SurfaceOnScreenView | null {
  return screenView;
}

function readScreenView(): SurfaceOnScreenView | null {
  return screenView;
}

function subscribeSurfaceOnScreen(listener: () => void): () => void {
  screenListeners.add(listener);
  return unsubscribeSurfaceOnScreen.bind(null, listener);
}

function unsubscribeSurfaceOnScreen(listener: () => void): void {
  screenListeners.delete(listener);
}

function publishSurfaceOnScreen(): void {
  const screen = onScreen;
  screenView =
    screen === null
      ? null
      : {
          page: screen.page,
          area: workspacePageDescriptor(screen.page).group,
          title: workspacePageDescriptor(screen.page).title,
          record: recordOnScreen(screen),
          surfaceSessionId: screen.surfaceSessionId,
        };
  for (const listener of screenListeners) listener();
}

function surfaceOnScreen(pathname: string): SurfaceOnScreen | null {
  const route = readPortalRoute(pathname);
  if (route.kind !== "workspace") return null;
  const destination = route.destination;
  // The full chat page shows no other page.
  if (destination.page === "chat") return null;
  return {
    page: destination.page,
    path: pathname,
    record:
      destination.kind === "resource"
        ? pageSurfaceRecord(
            destination.page,
            destination.resourceId,
            clip(destination.resourceId),
          )
        : null,
    surfaceSessionId: crypto.randomUUID(),
  };
}

const RECORD_KINDS = {
  products: "product",
  orders: "customer_order",
  suppliers: "supplier",
} as const satisfies Record<AddressRecordPage, string>;

/** The record that a Products, Orders or Suppliers detail page shows. */
export function pageSurfaceRecord(
  page: AddressRecordPage,
  id: string,
  label: string,
): SurfaceRecord {
  return { kind: RECORD_KINDS[page], id, label };
}

/**
 * Names the record that a page has open, such as the order in a side
 * drawer, while `record` is not null. The newest open record of the page on
 * screen wins, so a page that is kept off the screen names nothing. The label
 * is the name of the record, never its content.
 */
export function useSurfaceRecord(
  page: WorkspaceDetailPage,
  record: SurfaceRecord | null,
): void {
  const key = record === null ? null : JSON.stringify(record);
  React.useEffect(openSurfaceRecord.bind(null, page, record), [page, key]);
}

function openSurfaceRecord(
  page: WorkspaceDetailPage,
  record: SurfaceRecord | null,
): (() => void) | undefined {
  if (record === null) return undefined;
  const opened = { page, record: { ...record, label: clip(record.label) } };
  openRecords.push(opened);
  publishSurfaceOnScreen();
  return closeSurfaceRecord.bind(null, opened);
}

function closeSurfaceRecord(record: OpenRecord): void {
  const index = openRecords.lastIndexOf(record);
  if (index >= 0) openRecords.splice(index, 1);
  publishSurfaceOnScreen();
}

function recordOnScreen(screen: SurfaceOnScreen): SurfaceRecord | null {
  const open = openRecords.filter((each) => each.page === screen.page);
  return open.at(-1)?.record ?? screen.record;
}

/**
 * Where the person is on a page, and the page's own state changes that go to
 * another place on it. It holds names and ids, never the content of a record.
 * A part that the page does not have, or that is still loading, is absent.
 */
export type SurfacePlaceSource<Page extends WorkspaceDetailPage> = Readonly<{
  page: Page;
  tab?: Readonly<{
    open: PortalPageTab<Page>;
    show: (tab: PortalPageTab<Page>) => void;
  }> | null;
  /** The words in the search field. */
  search?: Readonly<{
    words: string;
    write: (words: string) => void;
  }> | null;
  /** A filter with names, such as "attention"; `namedFilter` makes one. */
  filter?: Readonly<{
    /** Null: the page shows everything. */
    name: string | null;
    names: readonly string[];
    choose: (name: string | null) => void;
  }> | null;
  /** The ids of the rows that the person selected. */
  selected?: readonly string[];
  /** Changes that leaving loses, on a page that has no `LeaveGuard`. */
  unsaved?: boolean;
  /** Changes that are not saved and stay when the person leaves the page. */
  draft?: boolean;
}> &
  (Page extends PlaceRecordPage
    ? Readonly<{
        /** How the page opens one of its records; null while it cannot. */
        records: PlaceRecords | null;
      }>
    : Readonly<{ records?: null }>);

/** The records that a page opens in place, by id. */
type PlaceRecords = Readonly<{
  has: (id: string) => boolean;
  open: (id: string) => void;
}>;

/** A registered place: the list holds the places of all pages. */
type AnyPlaceSource = Omit<
  SurfacePlaceSource<WorkspaceDetailPage>,
  "tab" | "records"
> &
  Readonly<{
    tab?: Readonly<{ open: string; show: (tab: string) => void }> | null;
    records?: PlaceRecords | null;
  }>;

const NO_PLACE: SurfacePlace = {
  tab: null,
  filter: null,
  selected: [],
  unsaved: false,
};

/** The filter of a page by the list of its names; `all` shows everything. */
export function namedFilter<Name extends string>(
  names: readonly Name[],
  all: Name,
  name: Name,
  choose: (name: Name) => void,
): NonNullable<SurfacePlaceSource<WorkspaceDetailPage>["filter"]> {
  return {
    name: name === all ? null : name,
    names: names.filter((each) => each !== all),
    choose: (next) => choose(names.find((each) => each === next) ?? all),
  };
}

/**
 * Registers the place on a page while the component is mounted, for the chat
 * and for the agent that opens a tab or a filter. A part of a page can
 * register its own search field: for each fact the newest registration of the
 * page on screen that has it wins.
 */
export function useSurfacePlace<Page extends WorkspaceDetailPage>(
  place: SurfacePlaceSource<Page>,
): void {
  // The agent's command gives only a tab of `PORTAL_PAGE_TABS` for the page.
  const source = place as AnyPlaceSource;
  const latest = React.useRef(source);
  React.useLayoutEffect(() => {
    latest.current = source;
  });
  React.useEffect(registerSurfacePlace.bind(null, latest), []);
}

/** `useSurfacePlace` and `useSurfaceRecord` for a class component. */
export function SurfacePlaceMark<Page extends WorkspaceDetailPage>({
  record,
  ...place
}: SurfacePlaceSource<Page> &
  Readonly<{ record?: SurfaceRecord | null }>): React.ReactNode {
  useSurfacePlace<Page>(place as unknown as SurfacePlaceSource<Page>);
  useSurfaceRecord(place.page, record ?? null);
  return null;
}

function registerSurfacePlace(
  place: React.RefObject<AnyPlaceSource>,
): () => void {
  placeSources.push(place);
  return () => void placeSources.splice(placeSources.lastIndexOf(place), 1);
}

/** The registrations of a page, the newest first. */
function placesOf(page: WorkspaceDetailPage): readonly AnyPlaceSource[] {
  return placeSources
    .map((place) => place.current)
    .filter((place) => place.page === page)
    .reverse();
}

function placeOnPage(page: WorkspaceDetailPage): SurfacePlace {
  const places = placesOf(page);
  const words = places.map((place) => place.search?.words.trim() ?? "");
  const names = places.map((place) => place.filter?.name ?? "");
  const filter = [...words, ...names].find((name) => name !== "");
  return {
    ...NO_PLACE,
    tab: places.find((place) => place.tab != null)?.tab?.open ?? null,
    filter: filter === undefined ? null : clip(filter),
    selected: places
      .flatMap((place) => place.selected ?? [])
      .filter(validId)
      .slice(0, MAX_SELECTED),
    unsaved: losesChanges(page) || places.some((place) => place.draft === true),
  };
}

/** Whether the page holds changes that the person loses when it closes. */
function losesChanges(page: WorkspaceDetailPage): boolean {
  return (
    leavingLosesChanges(page) ||
    placesOf(page).some((place) => place.unsaved === true)
  );
}

/**
 * Names the saved records that a page shows, each by kind, id and revision,
 * while the page shows them (Plan 87 D19). The observation carries the names
 * and no value. A page passes the same array while its records do not change.
 */
export function useSurfaceSources(sources: readonly SurfaceSource[]): void {
  const key = JSON.stringify(sources);
  React.useEffect(showSurfaceSources.bind(null, sources), [key]);
}

function showSurfaceSources(
  sources: readonly SurfaceSource[],
): (() => void) | undefined {
  if (sources.length === 0) return undefined;
  shownSources.push(sources);
  return hideSurfaceSources.bind(null, sources);
}

function hideSurfaceSources(sources: readonly SurfaceSource[]): void {
  const index = shownSources.lastIndexOf(sources);
  if (index >= 0) shownSources.splice(index, 1);
}

// Each record one time, the newest page part first. A name that the contract
// refuses is left out, so it cannot remove the whole observation.
function captureSources(): SurfaceSource[] {
  const sources: SurfaceSource[] = [];
  const seen = new Set<string>();
  for (let index = shownSources.length - 1; index >= 0; index -= 1) {
    for (const source of shownSources[index] ?? []) {
      if (sources.length === MAX_SOURCES) return sources;
      const key = `${source.kind}\u0000${source.id}`;
      if (seen.has(key) || !validSource(source)) continue;
      seen.add(key);
      sources.push(source);
    }
  }
  return sources;
}

function validId(id: string): boolean {
  return id.length >= 1 && id.length <= 200;
}

function validSource(source: SurfaceSource): boolean {
  return (
    SOURCE_KIND.test(source.kind) &&
    validId(source.id) &&
    (source.revision === null ||
      (source.revision.length >= 1 && source.revision.length <= 120))
  );
}

/** Registers what a page shows while it is mounted. */
export function registerSurfaceView(source: SurfaceViewSource): () => void {
  viewSources.push(source);
  return unregisterSurfaceView.bind(null, source);
}

function unregisterSurfaceView(source: SurfaceViewSource): void {
  const index = viewSources.lastIndexOf(source);
  if (index >= 0) viewSources.splice(index, 1);
}

/**
 * The mark of the page on screen, for a message: names and ids, and no
 * content. Null when no Portal page is on screen.
 */
export function captureSurfaceMark(
  organisationId: string,
): SurfaceObservationV2 | null {
  return captureSurface(organisationId, () => []);
}

/** The page on screen with what it shows, for the answer to a command. */
export function captureSurfaceObservation(
  organisationId: string,
): SurfaceObservationV2 | null {
  return captureSurface(organisationId, captureView);
}

function captureSurface(
  organisationId: string,
  viewOf: typeof captureView,
): SurfaceObservationV2 | null {
  const screen = onScreen;
  if (screen === null) return null;
  const descriptor = workspacePageDescriptor(screen.page);
  const observation: SurfaceObservationV2 = {
    kind: "surface-observation",
    schemaVersion: 2,
    surface: screen.page,
    area: descriptor.group,
    instance: {
      browserInstanceId: BROWSER_INSTANCE_ID,
      surfaceSessionId: screen.surfaceSessionId,
      epoch: 0,
    },
    title: descriptor.title,
    path: screen.path,
    record: recordOnScreen(screen),
    place: placeOnPage(screen.page),
    capturedAt: Date.now(),
    view: viewOf(organisationId, screen.page),
    state: null,
    commands: captureCommands(organisationId, screen.page),
    sources: captureSources(),
  };
  // The server refuses a malformed observation with the whole message, so
  // an observation that fails the contract here is left out instead.
  return parseSurfaceObservation(fitSurfaceObservation(observation));
}

function captureView(
  organisationId: string,
  page: WorkspaceDetailPage,
): PortalPageViewSection[] {
  const source = viewSource(organisationId, page);
  if (source === null) return [];
  try {
    return source.capturePageView()?.sections.map(fitSection) ?? [];
  } catch {
    return [];
  }
}

function captureCommands(
  organisationId: string,
  page: WorkspaceDetailPage,
): string[] {
  const source = viewSource(organisationId, page);
  return source === null
    ? []
    : [SCREEN_READ_COMMAND, ...(source.surfaceCommands?.() ?? [])];
}

// The newest source of the page wins, as a remount registers again.
function viewSource(
  organisationId: string,
  page: WorkspaceDetailPage,
): SurfaceViewSource | null {
  for (let index = viewSources.length - 1; index >= 0; index -= 1) {
    const source = viewSources[index];
    if (source?.pageOrganisationId() !== organisationId) continue;
    if (source.surfacePage() === page) return source;
  }
  return null;
}

/**
 * Runs an agent's command on the page on screen, then shows the agent's
 * label on its target and captures the page again (Plan 87 phase 4). A
 * command for a page instance that is no longer on screen does not run.
 */
export async function runPageCommand(
  organisationId: string,
  command: SurfacePageCommandV1,
): Promise<PageCommandResult> {
  if (command.surface === PORTAL_SURFACE)
    return openAgentPage(organisationId, command.command, command.agentLabel);
  const screen = onScreen;
  if (
    screen === null ||
    screen.surfaceSessionId !== command.target.surfaceSessionId
  )
    return PAGE_GONE;
  if (command.surface === SCREEN_SURFACE) return captured(organisationId);
  const source = viewSource(organisationId, screen.page);
  if (
    screen.page !== command.surface ||
    source?.runSurfaceCommand === undefined
  )
    return PAGE_GONE;
  const outcome = await source.runSurfaceCommand(command.command);
  if (outcome.kind === "rejected") return outcome;
  showAgentLabel(surfaceCommandTarget(command.command), command.agentLabel);
  return captured(organisationId);
}

const PAGE_GONE = {
  kind: "unavailable",
  message: "The page of this command is no longer on the person's screen.",
} as const;

/** The answer to a command: the page as the person sees it now. */
function captured(organisationId: string): PageCommandResult {
  const observation = captureSurfaceObservation(organisationId);
  return observation === null
    ? { kind: "rejected", message: "The page could not be captured." }
    : { kind: "completed", observation };
}

/**
 * Drops the last rows of the largest table until the observation fits the
 * size limit. A table keeps its `totalRows`, so the model knows rows are
 * missing.
 */
function fitSurfaceObservation(
  observation: SurfaceObservationV2,
): SurfaceObservationV2 | null {
  let fitted = observation;
  while (surfaceObservationBytes(fitted) > SURFACE_OBSERVATION_MAX_BYTES) {
    const largest = largestTable(fitted.view);
    if (largest < 0) return null;
    fitted = {
      ...fitted,
      view: fitted.view.map(dropRows.bind(null, largest)),
    };
  }
  return fitted;
}

function largestTable(view: readonly PortalPageViewSection[]): number {
  let largest = -1;
  let rows = 0;
  view.forEach(function findLargest(section, index) {
    const count = section.table?.rows.length ?? 0;
    if (count > rows) {
      largest = index;
      rows = count;
    }
  });
  return largest;
}

function dropRows(
  largest: number,
  section: PortalPageViewSection,
  index: number,
): PortalPageViewSection {
  if (index !== largest || section.table === null) return section;
  const keep = Math.floor(section.table.rows.length * 0.8);
  return {
    ...section,
    table: { ...section.table, rows: section.table.rows.slice(0, keep) },
  };
}

// One title that is too long must not remove the whole observation.
function fitSection(section: PortalPageViewSection): PortalPageViewSection {
  return { ...capTableRows(section), title: clip(section.title) };
}

function capTableRows(section: PortalPageViewSection): PortalPageViewSection {
  if (section.table === null || section.table.rows.length <= MAX_TABLE_ROWS)
    return section;
  return {
    ...section,
    table: {
      ...section.table,
      rows: section.table.rows.slice(0, MAX_TABLE_ROWS),
    },
  };
}

function clip(label: string): string {
  return label.length <= RECORD_LABEL_LENGTH
    ? label
    : `${label.slice(0, RECORD_LABEL_LENGTH - 1)}…`;
}

/** The workspace of the Portal frame, and its way to open a page. */
type AgentNavigator = Readonly<{
  organisationHandle: string;
  workspaceHandle: string;
  open: (href: string) => void;
}>;

let agentNavigator: AgentNavigator | null = null;

// A page opens in a few frames; a lazy page can take a second.
const NAVIGATION_WAIT_MS = 5_000;
const NAVIGATION_POLL_MS = 50;

/**
 * Lets the agent open the pages of the workspace as the person's own click
 * on the navigation does. The Portal frame calls it once; with no workspace,
 * the agent opens no page.
 */
export function useAgentNavigation(navigator: AgentNavigator | null): void {
  // The opener follows the router location, so it registers after each
  // render; the effect only sets a module value.
  React.useEffect(registerAgentNavigator.bind(null, navigator));
}

function registerAgentNavigator(navigator: AgentNavigator | null): () => void {
  agentNavigator = navigator;
  return unregisterAgentNavigator.bind(null, navigator);
}

function unregisterAgentNavigator(navigator: AgentNavigator | null): void {
  if (agentNavigator === navigator) agentNavigator = null;
}

/**
 * Opens the page of an agent's navigation beside the chat, waits until it is
 * on screen, shows the agent's label on its navigation entry, and answers
 * with the page that the person now sees.
 */
async function openAgentPage(
  organisationId: string,
  command: PortalNavigationCommand,
  agentLabel: string,
): Promise<PageCommandResult> {
  const navigator = agentNavigator;
  if (navigator === null)
    return {
      kind: "unavailable",
      message: "No Portal workspace is open in the person's browser.",
    };
  const { page, recordId, tab, filter } = command;
  const { organisationHandle, workspaceHandle } = navigator;
  const left = onScreen;
  const inPlace = recordId !== undefined && !isAddressRecordPage(page);
  // A tab, a filter or a record in place needs no navigation when the page is
  // open: the navigation would start the page again at its first tab.
  const stays =
    left?.page === page &&
    left.record === null &&
    (inPlace || tab !== undefined || filter !== undefined);
  // A filter or a record in place closes nothing. Another tab can close a form.
  const leaves = !stays || tab !== undefined;
  if (
    left !== null &&
    leaves &&
    command.leaveUnsaved !== true &&
    losesChanges(left.page)
  )
    return {
      kind: "rejected",
      message: `${PORTAL_PAGE_LABELS[left.page]} on the person's screen has changes that are not saved. The screen did not move. Ask the person if the page may close without a save. If they agree, call the tool again with leaveUnsaved true.`,
    };
  if (recordId !== undefined && !isPortalRecordPage(page))
    return {
      kind: "rejected",
      message: `${PORTAL_PAGE_LABELS[page]} opens no record.`,
    };
  const path =
    recordId !== undefined && isAddressRecordPage(page)
      ? workspaceResourcePath(
          organisationHandle,
          workspaceHandle,
          RECORD_KINDS[page],
          recordId,
        )
      : workspacePagePath(organisationHandle, workspaceHandle, page);
  if (!stays) leaveAsAgreed(() => navigator.open(path));
  const moves = !stays && left?.path !== path;
  if (
    !(await until(
      () =>
        !(moves && onScreen === left) &&
        pageIsOnScreen(page, inPlace ? undefined : recordId),
    ))
  )
    return {
      kind: "rejected",
      message: `The Portal did not open ${PORTAL_PAGE_LABELS[page]}.`,
    };
  if (inPlace && !(await showRecord(page, recordId)))
    return {
      kind: "rejected",
      message: `${PORTAL_PAGE_LABELS[page]} is open, but it shows no record with the id ${recordId}.`,
    };
  const missed = await showPlace(page, tab, filter);
  if (missed !== null) return { kind: "rejected", message: missed };
  // The navigation entry of the new page renders in the next frame.
  await new Promise(requestAnimationFrame);
  showAgentLabel(surfaceCommandTarget(command), agentLabel);
  return captured(organisationId);
}

function pageIsOnScreen(
  page: WorkspaceDetailPage,
  recordId: string | undefined,
): boolean {
  return (
    onScreen?.page === page &&
    (recordId === undefined || onScreen.record?.id === recordId)
  );
}

/** Opens a record with the page's own state change, and waits for it. */
function showRecord(page: WorkspaceDetailPage, id: string): Promise<boolean> {
  return settlePlace(
    page,
    ({ records }) =>
      records?.has(id) === true ? records.open.bind(null, id) : undefined,
    () => onScreen !== null && recordOnScreen(onScreen)?.id === id,
  );
}

/**
 * Opens the tab and sets the filter with the page's own state changes, and
 * waits until the page shows them. It answers with what the page did not do.
 */
async function showPlace(
  page: WorkspaceDetailPage,
  tab: string | undefined,
  filter: string | undefined,
): Promise<string | null> {
  const label = PORTAL_PAGE_LABELS[page];
  if (
    tab !== undefined &&
    !(
      portalPageTabs(page).includes(tab) &&
      (await settlePlace(
        page,
        (place) => place.tab?.show.bind(null, tab),
        () => placeOnPage(page).tab === tab,
      ))
    )
  )
    return `${label} is open, but it did not show its tab ${tab}. The page may not have this tab for this person.`;
  if (filter === "") filterChange(page, filter)?.();
  else if (
    filter !== undefined &&
    !(await settlePlace(
      page,
      () => filterChange(page, filter),
      () => placeOnPage(page).filter === filter,
    ))
  )
    return `${label} is open, but it did not take the filter ${filter}. This view has no search field and no filter with that name.`;
  return null;
}

/**
 * Asks each new registration of the page for the change, until the page shows
 * it. A page registers after its data loads, and again when it starts again.
 */
async function settlePlace(
  page: WorkspaceDetailPage,
  changeOf: (place: AnyPlaceSource) => (() => void) | undefined,
  shows: () => boolean,
): Promise<boolean> {
  const asked = new Set<React.RefObject<AnyPlaceSource>>();
  return until(() => {
    if (shows()) return true;
    for (const place of placeSources) {
      if (place.current.page !== page || asked.has(place)) continue;
      const change = changeOf(place.current);
      if (change === undefined) continue;
      asked.add(place);
      leaveAsAgreed(change);
      break;
    }
    return false;
  });
}

/** The change that shows a filter: one of the names, or words to search. */
function filterChange(
  page: WorkspaceDetailPage,
  filter: string,
): (() => void) | undefined {
  const places = placesOf(page);
  const search = places.find((place) => place.search != null)?.search;
  const named = places.find((place) => place.filter != null)?.filter;
  if (filter !== "" && named?.names.includes(filter) === true)
    return () => {
      search?.write("");
      named.choose(filter);
    };
  if (search == null && filter !== "") return undefined;
  return () => {
    named?.choose(null);
    search?.write(filter);
  };
}

async function until(done: () => boolean): Promise<boolean> {
  const deadline = Date.now() + NAVIGATION_WAIT_MS;
  while (Date.now() < deadline) {
    if (done()) return true;
    await new Promise((resolve) => setTimeout(resolve, NAVIGATION_POLL_MS));
  }
  return false;
}
