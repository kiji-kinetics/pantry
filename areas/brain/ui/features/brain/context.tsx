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

export type ContextLinks = Readonly<{
  relatedCasesHref: string;
  discoveryHref: string;
  onScreenHref: string;
}>;

type ContextEntry = Readonly<{
  key: string;
  title: string;
  detail: string;
  href: string;
}>;

export function ContextView(props: {
  readonly links: ContextLinks | null;
  readonly onOpenPage: (href: string) => void;
}): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const language = useLanguage();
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
