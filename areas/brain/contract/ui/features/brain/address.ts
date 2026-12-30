import React from "react";
import { useLocation, useNavigate } from "react-router";
import {
  pageAddress,
  pageLink,
  parseChatReturnPath,
} from "@kiji-kinetics/ui/page-address";

export type BrainView =
  | "overview"
  | "learning"
  | "knowledge"
  | "skills"
  | "evals"
  | "activity"
  | "context";

export type BrainSection = "knowledge" | "agents";

const SECTION_OF_VIEW: Readonly<Record<BrainView, BrainSection>> = {
  overview: "knowledge",
  learning: "knowledge",
  knowledge: "knowledge",
  skills: "knowledge",
  context: "knowledge",
  activity: "agents",
  evals: "knowledge",
};

const SECTION_DEFAULT_VIEW: Readonly<Record<BrainSection, BrainView>> = {
  knowledge: "overview",
  agents: "activity",
};

export function brainViewSection(view: BrainView): BrainSection {
  return SECTION_OF_VIEW[view];
}

export type KnowledgeState = "review" | "in_use" | "not_in_use";

export type BrainAddress = Readonly<{
  view: BrainView;
  memoryId: string | null;
  state: KnowledgeState | null;
  evalId: string | null;
  caseId: string | null;
  nodeId: string | null;
}>;

const VIEWS: Readonly<Record<BrainView, true>> = {
  overview: true,
  learning: true,
  knowledge: true,
  skills: true,
  evals: true,
  activity: true,
  context: true,
};

const STATES: Readonly<Record<KnowledgeState, true>> = {
  review: true,
  in_use: true,
  not_in_use: true,
};

const MAX_IDENTITY = 256;

function isBrainView(raw: string | null): raw is BrainView {
  return raw !== null && Object.hasOwn(VIEWS, raw);
}

function knowledgeState(raw: string | null): KnowledgeState | null {
  return raw !== null && Object.hasOwn(STATES, raw)
    ? (raw as KnowledgeState)
    : null;
}

function identity(raw: string | null): string | null {
  return raw !== null && raw.length > 0 && raw.length <= MAX_IDENTITY
    ? raw
    : null;
}

export function brainAddress(
  view: BrainView,
  selection: Partial<Omit<BrainAddress, "view">> = {},
): BrainAddress {
  const caseId = view === "activity" ? (selection.caseId ?? null) : null;
  return {
    view,
    memoryId: view === "knowledge" ? (selection.memoryId ?? null) : null,
    state: view === "knowledge" ? (selection.state ?? null) : null,
    evalId: view === "evals" ? (selection.evalId ?? null) : null,
    caseId,
    nodeId: caseId === null ? null : (selection.nodeId ?? null),
  };
}

export function readBrainAddress(
  search: string,
  section: BrainSection | null = null,
): BrainAddress {
  const query = new URLSearchParams(search);
  const raw = query.get("view");
  const fallback =
    section === null ? "overview" : SECTION_DEFAULT_VIEW[section];
  const view =
    isBrainView(raw) && (section === null || SECTION_OF_VIEW[raw] === section)
      ? raw
      : fallback;
  return brainAddress(view, {
    memoryId: identity(query.get("memory")),
    state: knowledgeState(query.get("state")),
    evalId: identity(query.get("eval")),
    caseId: identity(query.get("case")),
    nodeId: identity(query.get("record")),
  });
}

export function brainAddressSearch(
  address: BrainAddress,
  search: string,
): string {
  const query = new URLSearchParams(search);
  const set = (name: string, value: string | null): void => {
    if (value === null) query.delete(name);
    else query.set(name, value);
  };
  set("view", address.view === "overview" ? null : address.view);
  set("memory", address.memoryId);
  set("state", address.state);
  set("eval", address.evalId);
  set("case", address.caseId);
  set("record", address.nodeId);
  const text = query.toString();
  return text.length === 0 ? "" : `?${text}`;
}

export function brainCaseHref(activityHref: string, caseId: string): string {
  const query = activityHref.indexOf("?");
  const path = query === -1 ? activityHref : activityHref.slice(0, query);
  const search = query === -1 ? "" : activityHref.slice(query);
  return `${path}${brainAddressSearch(brainAddress("activity", { caseId }), search)}`;
}

const BRAIN_PAGE_SEGMENTS: ReadonlySet<string> = new Set([
  "brain",
  "knowledge",
  "agents",
]);

function brainSectionPath(pathname: string, view: BrainView): string {
  const slash = pathname.lastIndexOf("/");
  if (!BRAIN_PAGE_SEGMENTS.has(pathname.slice(slash + 1))) return pathname;
  return `${pathname.slice(0, slash + 1)}${SECTION_OF_VIEW[view]}`;
}

function brainAddressHref(
  address: BrainAddress,
  page: Readonly<{ pathname: string; search: string }>,
): string {
  const path = brainSectionPath(page.pathname, address.view);
  return `${path}${brainAddressSearch(address, page.search)}${window.location.hash}`;
}

function brainPage(
  location: Parameters<typeof pageAddress>[0],
): Readonly<{ pathname: string; search: string }> {
  return parseChatReturnPath(location.state) === null
    ? { pathname: window.location.pathname, search: window.location.search }
    : pageAddress(location);
}

type BrainNavigation = Readonly<{
  address: BrainAddress;
  href: (address: BrainAddress) => string;
  open: (address: BrainAddress) => void;
}>;

export function useBrainNavigation(section: BrainSection): BrainNavigation {
  const navigate = useNavigate();
  const location = useLocation();
  const [address, setAddress] = React.useState<BrainAddress>(() =>
    readBrainAddress(brainPage(location).search, section),
  );
  React.useEffect(() => {
    const follow = (): void =>
      setAddress(readBrainAddress(window.location.search, section));
    window.addEventListener("popstate", follow);
    return () => window.removeEventListener("popstate", follow);
  }, [section]);
  React.useEffect(() => {
    if (parseChatReturnPath(location.state) !== null)
      setAddress(readBrainAddress(pageAddress(location).search, section));
  }, [location, section]);
  const href = React.useCallback(
    (next: BrainAddress): string => brainAddressHref(next, brainPage(location)),
    [location],
  );
  const open = React.useCallback(
    (next: BrainAddress): void => {
      const target = brainAddressHref(next, brainPage(location));
      if (SECTION_OF_VIEW[next.view] !== section) {
        void navigate(target);
        return;
      }
      if (parseChatReturnPath(location.state) !== null) {
        const link = pageLink(location, target);
        void navigate(link.to, { state: link.state });
        setAddress(next);
        return;
      }
      if (
        target !==
        `${window.location.pathname}${window.location.search}${window.location.hash}`
      )
        window.history.pushState(window.history.state, "", target);
      setAddress(next);
    },
    [location, navigate, section],
  );
  return { address, href, open };
}
