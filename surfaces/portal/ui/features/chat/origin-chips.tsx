import React from "react";
import {
  PORTAL_PAGE_LABELS,
  type ChatOrigin,
  type PortalPage,
} from "@kiji-kinetics/control-api";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";
import { useLanguage } from "@kiji-kinetics/ui/language";
import {
  workspaceAreaLabel,
  workspacePageText,
} from "@kiji-kinetics/ui/page-names";
import "./origin-chips.css";

const ORIGIN_MESSAGES = defineMessages({
  en: { startedOn: (label: string) => `Started on ${label}` },
  ja: { startedOn: (label) => `${label}で開始` },
});

const PAGES = Object.keys(PORTAL_PAGE_LABELS) as PortalPage[];

/**
 * The title of a page in the Portal's language. A chat keeps the English
 * title that it was sent with, so the page is found by that title. Other
 * text stays as it is.
 */
export function pageTitleIn(title: string, language: Language): string {
  if (language === "en") return title;
  const page = PAGES.find(
    (candidate) => workspacePageText(candidate, "en").title === title,
  );
  return page === undefined ? title : workspacePageText(page, language).title;
}

function originParts(
  origin: ChatOrigin,
  language: Language,
): readonly string[] {
  return [
    workspaceAreaLabel(origin.area, language),
    pageTitleIn(origin.title, language),
    ...(origin.record === null ? [] : [origin.record.label]),
  ];
}

/** "Kitchen › Costs & margins", with the record when there is one. */
function chatOriginLabel(origin: ChatOrigin, language: Language): string {
  return originParts(origin, language).join(" › ");
}

/** Where the chat started, as one muted line in a chat list row (Plan 87). */
export function ChatOriginLine({
  origin,
}: {
  readonly origin: ChatOrigin | null;
}): React.ReactNode {
  const language = useLanguage();
  if (origin === null) return null;
  const label = chatOriginLabel(origin, language);
  return (
    <span
      className="chat-origin-line"
      title={ORIGIN_MESSAGES[language].startedOn(label)}
    >
      {label}
    </span>
  );
}
