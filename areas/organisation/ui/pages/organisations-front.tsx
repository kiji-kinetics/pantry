import React from "react";
import { ArrowRight, History, Store } from "lucide-react";
import { Link } from "react-router";

import { defineMessages, type Language } from "@kiji-kinetics/std/language";
import { formatRelativeTime } from "@kiji-kinetics/ui/formatting";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import "./organisations-front.css";

/*
 * The parts of the Organisations page around the list: the greeting with the
 * wheat drawing of kiji.sh, the way back to the last page, the section names
 * and the example shop.
 */

const MESSAGES = defineMessages({
  en: {
    greeting: {
      morning: "Good morning",
      afternoon: "Good afternoon",
      evening: "Good evening",
    },
    resume: (workspace: string, page: string, time: string) => (
      <>
        Continue in <strong>{workspace}</strong>
        <span className="organisations-resume-detail">
          {" · "}
          {page}, {time}
        </span>
      </>
    ),
    exampleShop: "Example shop",
    exampleDetail:
      "A full pâtisserie with orders, stock and agents at work. What you change stays in this tab.",
    openExample: "Open the demo",
  },
  ja: {
    greeting: {
      morning: "おはようございます",
      afternoon: "こんにちは",
      evening: "こんばんは",
    },
    resume: (workspace, page, time) => (
      <>
        <strong>{workspace}</strong>の続きから
        <span className="organisations-resume-detail">
          {" · "}
          {page}、{time}
        </span>
      </>
    ),
    exampleShop: "見本のお店",
    exampleDetail:
      "注文、在庫、エージェントの仕事が入った見本のパティスリーです。変更はこのタブの中だけに残ります。",
    openExample: "デモを開く",
  },
});

/** The last page that the person opened in one of their workspaces. */
export type ResumeLink = Readonly<{
  workspaceName: string;
  pageName: string;
  href: string;
  /** When the person opened it. */
  at: number;
}>;

/** The demo shop, which a link loads in the tab. */
export type ExampleShop = Readonly<{ name: string; href: string }>;

function greetingOf(messages: (typeof MESSAGES)[Language], now: Date): string {
  const hour = now.getHours();
  if (hour < 12) return messages.greeting.morning;
  if (hour < 18) return messages.greeting.afternoon;
  return messages.greeting.evening;
}

/** The head of the page: the greeting, the date, the page's action and the drawing. */
export function OrganisationsGreeting(
  props: Readonly<{ action?: React.ReactNode }>,
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const now = new Date();
  return (
    <header className="organisations-greeting">
      <div className="organisations-greeting-copy">
        <h1>{greetingOf(messages, now)}</h1>
        <p>
          {new Intl.DateTimeFormat(portalLocale(), {
            weekday: "long",
            day: "numeric",
            month: "long",
          }).format(now)}
        </p>
        {props.action === undefined ? null : (
          <div className="organisations-greeting-action">{props.action}</div>
        )}
      </div>
      <span className="organisations-greeting-ink" aria-hidden="true" />
    </header>
  );
}

/** A section of the page, with the small apricot mark of kiji.sh. */
export function OrganisationsSection(
  props: Readonly<{ id: string; title: string; children: React.ReactNode }>,
): React.ReactNode {
  return (
    <section className="organisations-section" aria-labelledby={props.id}>
      <h2 id={props.id} className="organisations-section-title">
        {props.title}
      </h2>
      {props.children}
    </section>
  );
}

export function ResumeRow(
  props: Readonly<{ link: ResumeLink }>,
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const { link } = props;
  return (
    <Link className="organisations-resume" to={link.href}>
      <History size={18} strokeWidth={1.5} aria-hidden="true" />
      <span className="organisations-resume-text">
        {messages.resume(
          link.workspaceName,
          link.pageName,
          formatRelativeTime(link.at),
        )}
      </span>
      <ArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />
    </Link>
  );
}

/** The demo, after the person's own organisations. Its link loads the page, so the demo starts in the tab. */
export function ExampleShopSection(
  props: Readonly<{ shop: ExampleShop }>,
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  return (
    <OrganisationsSection
      id="organisations-example"
      title={messages.exampleShop}
    >
      <div className="organisations-example">
        <span className="organisations-example-tile" aria-hidden="true">
          <Store size={22} strokeWidth={1.5} />
        </span>
        <span className="organisations-example-copy">
          <strong>{props.shop.name}</strong>
          <small>{messages.exampleDetail}</small>
        </span>
        <Link
          className="organisations-example-open"
          to={props.shop.href}
          reloadDocument
        >
          {messages.openExample}
        </Link>
      </div>
    </OrganisationsSection>
  );
}
