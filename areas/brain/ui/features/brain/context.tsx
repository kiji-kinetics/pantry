import React from "react";
import { ChevronRight } from "lucide-react";

import { isPrimaryNavigationClick } from "@kiji-kinetics/ui/page-address";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { workspacePageText } from "@kiji-kinetics/ui/page-names";

const MESSAGES = defineMessages({
  en: {
    relatedCases: "Related Cases",
    discovery: "Context discovery",
    onScreen: "On screen",
    context: "Context",
    noAccess:
      "A related record gives no access: each reader sees only the records that they may read.",
    unavailable: "The pages of this workspace are not available here.",
    pages: "Pages that show Case context",
  },
  ja: {
    relatedCases: "関連するケース",
    discovery: "コンテキストの検出",
    onScreen: "画面上の情報",
    context: "コンテキスト",
    noAccess:
      "関連する記録があっても、アクセス権は付きません。各自が読める記録だけを表示します。",
    unavailable: "このワークスペースのページは、ここでは表示できません。",
    pages: "ケースのコンテキストを表示するページ",
  },
});

/**
 * The pages that own the inspection of Case context. The Brain page reads
 * nothing about context: it leads to its owners.
 */
export type ContextLinks = Readonly<{
  /** The collections of related records of a Case, and their review. */
  relatedCasesHref: string;
  /** The connection that finds related records, and its status. */
  discoveryHref: string;
  /** The pages that a Case's agent received from a screen (Plan 87). */
  onScreenHref: string;
}>;

type ContextEntry = Readonly<{
  key: string;
  title: string;
  detail: string;
  href: string;
}>;

/**
 * Where a person inspects the context that an agent may load for a Case:
 * the related records of a Case, the connection that finds them, and the
 * pages that an agent received from a screen. Each has its own page, and
 * this view links to them. The Knowledge page changes nothing here.
 */
export function ContextView(props: {
  /** Null where the workspace pages are not known, as in a preview. */
  readonly links: ContextLinks | null;
  readonly onOpenPage: (href: string) => void;
}): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const language = useLanguage();
  // Each entry names the page that owns it.
  const access = workspacePageText("access", language).title;
  const integrations = workspacePageText("integrations", language).title;
  const entries: readonly ContextEntry[] =
    props.links === null
      ? []
      : [
          {
            key: "related",
            title: messages.relatedCases,
            detail: access,
            href: props.links.relatedCasesHref,
          },
          {
            key: "discovery",
            title: messages.discovery,
            detail: integrations,
            href: props.links.discoveryHref,
          },
          {
            key: "on-screen",
            title: messages.onScreen,
            detail: access,
            href: props.links.onScreenHref,
          },
        ];
  return (
    <section className="brain-context" aria-labelledby="brain-context">
      <h2 className="visually-hidden" id="brain-context" tabIndex={-1}>
        {messages.context}
      </h2>
      {/* The one fact of this view: a relationship is not access. */}
      <p className="brain-muted">{messages.noAccess}</p>
      {entries.length === 0 ? (
        <p className="brain-kind-empty">{messages.unavailable}</p>
      ) : (
        <ul className="brain-rows" aria-label={messages.pages}>
          {entries.map((entry) => (
            <li key={entry.key}>
              <a
                className="brain-row"
                href={entry.href}
                onClick={(event) => {
                  if (!isPrimaryNavigationClick(event)) return;
                  event.preventDefault();
                  props.onOpenPage(entry.href);
                }}
              >
                <span className="brain-row-main">
                  <span className="brain-row-head">
                    <span className="brain-row-title">{entry.title}</span>
                  </span>
                  <span className="brain-row-meta">{entry.detail}</span>
                </span>
                <ChevronRight
                  className="brain-row-chevron"
                  size={16}
                  strokeWidth={1.6}
                  aria-hidden="true"
                />
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
