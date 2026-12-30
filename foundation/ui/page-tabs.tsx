import React from "react";
import { isPrimaryNavigationClick } from "./page-address";
import "./page-tabs.css";

export type PageTab = {
  readonly id: string;
  readonly label: string;
  readonly href: string;
  readonly current: boolean;
  readonly attention?: { readonly count: number; readonly label: string };
};

export function PageTabs(props: {
  readonly label: string;
  readonly tabs: readonly PageTab[];
  readonly open: (href: string) => void;
}): React.ReactNode {
  const strip = React.useRef<HTMLElement>(null);
  const current = props.tabs.find(isCurrentTab)?.id ?? null;
  React.useLayoutEffect(keepCurrentTabInView.bind(null, strip), [current]);
  return (
    <nav className="pantry-page-tabs" aria-label={props.label} ref={strip}>
      {props.tabs.map(renderPageTab.bind(null, props.open))}
    </nav>
  );
}

function isCurrentTab(tab: PageTab): boolean {
  return tab.current;
}

function renderPageTab(
  open: (href: string) => void,
  tab: PageTab,
): React.ReactNode {
  const attention = tab.attention;
  return (
    <a
      className="pantry-page-tab"
      key={tab.id}
      href={tab.href}
      aria-current={tab.current ? "page" : undefined}
      aria-label={
        attention === undefined ? undefined : `${tab.label}, ${attention.label}`
      }
      onClick={openPageTab.bind(null, open, tab.href)}
    >
      {tab.label}
      {attention === undefined ? null : (
        <span className="pantry-page-tab-count" aria-hidden="true">
          {attention.count}
        </span>
      )}
    </a>
  );
}

function openPageTab(
  open: (href: string) => void,
  href: string,
  event: React.MouseEvent<HTMLAnchorElement>,
): void {
  if (!isPrimaryNavigationClick(event)) return;
  event.preventDefault();
  open(href);
}

function keepCurrentTabInView(
  strip: React.RefObject<HTMLElement | null>,
): (() => void) | undefined {
  const element = strip.current;
  const tab = element?.querySelector<HTMLElement>('[aria-current="page"]');
  if (element == null || tab == null) return undefined;
  showTab(element, tab);
  const observer = new ResizeObserver(showTab.bind(null, element, tab));
  observer.observe(element);
  observer.observe(tab);
  return observer.disconnect.bind(observer);
}

function showTab(element: HTMLElement, tab: HTMLElement): void {
  const hiddenLeft = tab.offsetLeft < element.scrollLeft;
  const hiddenRight =
    tab.offsetLeft + tab.offsetWidth > element.scrollLeft + element.clientWidth;
  if (hiddenLeft || hiddenRight)
    element.scrollLeft = Math.max(0, tab.offsetLeft - 16);
}
