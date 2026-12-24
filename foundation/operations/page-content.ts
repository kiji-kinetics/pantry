import {
  portalPageTabs,
  type PortalHomePage,
  type PortalPageTab,
} from "@kiji-kinetics/control-api";
import type { Static, TSchema } from "typebox";
import type { Read } from "./read";

/**
 * A place on a page: where the person is, or where an agent looks. It has
 * names and ids only. The content comes from the reads of the page.
 */
export type PagePlace = Readonly<{
  /** The open record, by the id that a read, a tool or the page gave. */
  record: string | null;
  tab: string | null;
  /** The words of the search field, or the name of a filter. */
  filter: string | null;
}>;

/** One read of a page, and how the place on the page fills its input. */
type PageRead<Bindings, Tab extends string = string> = Readonly<{
  read: Read<Bindings>;
  /** The tabs that show it. Null: the page shows it on each tab. */
  tabs: readonly Tab[] | null;
  /** Null: the place does not say enough, such as no open record. */
  input: (place: PagePlace, now: number) => unknown;
}>;

/** A tool that reads more of the page. The agent calls it itself. */
type PageTool<Tool extends string> = Readonly<{ tool: Tool; shows: string }>;

export type PageContent<
  Bindings,
  Tool extends string,
  Tab extends string = string,
> = Readonly<{
  reads: readonly PageRead<Bindings, Tab>[];
  tools: readonly PageTool<Tool>[];
}>;

/**
 * What each page of the Portal shows, as reads and as read tools. A page
 * with no entry does not compile, so an agent can read each page. A read
 * names only tabs that its page has.
 */
export type PageContents<Bindings, Tool extends string = string> = Readonly<{
  [Page in PortalHomePage]: PageContent<Bindings, Tool, PortalPageTab<Page>>;
}>;

/** A read of a page. The input has the type of the read. */
export function shownBy<
  Bindings,
  Input extends TSchema,
  const Value extends Static<Input> | null,
  Tab extends string = never,
>(
  read: Read<Bindings, string, Input>,
  input: (place: PagePlace, now: number) => Value,
  tabs: readonly Tab[] | null = null,
): PageRead<Bindings, Tab> {
  return { read, input, tabs };
}

/**
 * The reads of a page at a place, each with its input. With no tab, the place
 * is the tab that opens first. Null: another tab shows the read, or the place
 * does not say enough for it, so the agent calls it with its own input.
 */
export function readsAt<Bindings>(
  { reads }: Pick<PageContent<Bindings, string>, "reads">,
  page: PortalHomePage,
  place: PagePlace,
  now: number,
): readonly Readonly<{ read: Read<Bindings>; input: unknown }>[] {
  const tab = place.tab ?? portalPageTabs(page)[0] ?? null;
  return reads.map(({ read, input, tabs }) => ({
    read,
    input:
      tabs === null || (tab !== null && tabs.includes(tab))
        ? input({ ...place, tab }, now)
        : null,
  }));
}
