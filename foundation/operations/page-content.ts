import {
  portalPageTabs,
  type PortalHomePage,
  type PortalPageTab,
} from "@kiji-kinetics/control-api";
import type { Static, TSchema } from "typebox";
import type { Read } from "./read";

export type PagePlace = Readonly<{
  record: string | null;
  tab: string | null;
  filter: string | null;
}>;

type PageRead<Bindings, Tab extends string = string> = Readonly<{
  read: Read<Bindings>;
  tabs: readonly Tab[] | null;
  input: (place: PagePlace, now: number) => unknown;
}>;

type PageTool<Tool extends string> = Readonly<{ tool: Tool; shows: string }>;

export type PageContent<
  Bindings,
  Tool extends string,
  Tab extends string = string,
> = Readonly<{
  reads: readonly PageRead<Bindings, Tab>[];
  tools: readonly PageTool<Tool>[];
}>;

export type PageContents<Bindings, Tool extends string = string> = Readonly<{
  [Page in PortalHomePage]: PageContent<Bindings, Tool, PortalPageTab<Page>>;
}>;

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
