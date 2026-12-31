import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router";
import "@kiji-kinetics/surface-portal/ui/styles.css";
import VoiceBench from "@kiji-kinetics/surface-portal/ui/voice-bench";
import VoicePageMark from "@kiji-kinetics/surface-voice/ui/features/voice/page-mark";
import { useVoiceControlOn } from "@kiji-kinetics/surface-voice/ui/features/voice/setting";
import { PageHeader } from "@kiji-kinetics/ui/page-components";
import {
  TodayPreviewPage,
  installTodayPreviewFetch,
  todayScenario,
} from "./today-preview-data";

const root = document.getElementById("root");
if (root === null || !import.meta.env.DEV)
  throw new Error("Today preview is development-only.");

installTodayPreviewFetch(todayScenario(window.location.search));

const ORGANISATION_ID = "organisation_preview";

function PreviewVoice(): React.ReactNode {
  return useVoiceControlOn(ORGANISATION_ID) ? (
    <>
      <VoicePageMark
        organisationId={ORGANISATION_ID}
        organisationHandle="preview"
        workspaceHandle="cafe"
        chatOpen={false}
        mayChat
      />
      <VoiceBench organisationId={ORGANISATION_ID} />
    </>
  ) : null;
}

createRoot(root).render(
  <MemoryRouter initialEntries={[`/${window.location.search}`]}>
    <div className="portal-shell portal-shell-workspace">
      <main className="portal-main">
        <div className="portal-main-inner">
          <PageHeader title="Today" description={null} />
          <TodayPreviewPage
            organisationHandle="preview"
            workspaceHandle="cafe"
            pageHref={(page) => `/portal/preview/cafe/${page}`}
          />
          <PreviewVoice />
        </div>
      </main>
    </div>
  </MemoryRouter>,
);
