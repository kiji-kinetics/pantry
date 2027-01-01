import { languageFromLocale } from "@kiji-kinetics/std/language";
import { useLatestRead } from "@kiji-kinetics/ui/index";
import { LanguageScope, useMessages } from "@kiji-kinetics/ui/language";
import { usePortalTheme } from "@kiji-kinetics/ui/use-portal-theme";
import React from "react";
import { fetchControlSession } from "../../portal-reads";
import { KITCHEN_SCREEN_MESSAGES } from "./messages";
import { PairingPage } from "./pairing-page";
import "./kitchen-screen.css";

const KitchenWall = React.lazy(async () => ({
  default: (await import("./wall")).KitchenWall,
}));

const SESSION_READ_MS = 30 * 60_000;

export function KitchenScreenApp(): React.ReactNode {
  return (
    <LanguageScope language={languageFromLocale(navigator.language)}>
      <KitchenScreen />
    </LanguageScope>
  );
}

function KitchenScreen(): React.ReactNode {
  const text = useMessages(KITCHEN_SCREEN_MESSAGES);
  usePortalTheme();
  const { read, reload } = useLatestRead(fetchControlSession, {
    everyMs: SESSION_READ_MS,
  });
  const checkSession = React.useCallback(() => void reload(), [reload]);
  React.useEffect(() => {
    document.title = `${text.title} · Kiji Pantry`;
  }, [text]);
  if (read.kind !== "ready")
    return (
      <Waiting
        words={read.kind === "loading" ? text.starting : text.noAnswer}
        again={read.kind === "failed" ? checkSession : null}
      />
    );
  const session = read.value;
  const organisationId = session?.sharedScreen
    ? session.memberships[0]?.organisationId
    : undefined;
  if (session === null || organisationId === undefined)
    return (
      <PairingPage
        signedIn={
          session === null || session.sharedScreen
            ? null
            : session.identity.displayName
        }
        paired={checkSession}
      />
    );
  return (
    <React.Suspense fallback={<Waiting words={text.starting} again={null} />}>
      <KitchenWall
        organisationId={organisationId}
        name={session.identity.displayName}
        checkSession={checkSession}
      />
    </React.Suspense>
  );
}

const AGAIN_MS = 10_000;

function Waiting(
  props: Readonly<{ words: string; again: (() => void) | null }>,
): React.ReactNode {
  const { again } = props;
  React.useEffect(() => {
    if (again === null) return undefined;
    const timer = window.setInterval(again, AGAIN_MS);
    return () => window.clearInterval(timer);
  }, [again]);
  return (
    <main className="kitchen-screen">
      <p role="status">{props.words}</p>
    </main>
  );
}
