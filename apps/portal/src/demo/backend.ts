import {
  applyPreferenceEdit,
  defaultPreferenceDocument,
  isPreferenceArea,
  isUserId,
  parsePreferenceEdit,
  type PreferenceArea,
  type UserId,
  type UserPreferenceDocument,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";

import {
  isRead,
  NOT_SAVED,
  ok,
  type DemoAnswer,
  type DemoArea,
  type DemoRequest,
} from "./answers";
import { accessArea } from "./access";
import { activityArea } from "./activity";
import { agentsArea } from "./agents";
import { chatArea, chatStream } from "./chat";
import { booksArea, booksRoom } from "./books";
import { cafeArea } from "./cafe";
import { commerceArea } from "./commerce";
import { devicesArea } from "./devices";
import { evalsArea } from "./evals";
import { inboxArea } from "./inbox";
import { kitchenArea } from "./kitchen";
import { bakePlanArea } from "./bake-plan";
import { sellOutsArea } from "./sell-outs";
import { shopDayArea } from "./shop-day";
import { demoRoom, menusArea, participant } from "./menus";
import { needsMeArea } from "./needs-me";
import { storedDocument, storeDocument } from "./preferences";
import { installRooms } from "./rooms";
import { settingsArea } from "./settings";
import { slackArea } from "./slack";
import { DEMO_PERSON, DemoShop } from "./shop";
import { stockArea } from "./stock";
import { stockDialogsArea } from "./stock-dialogs";
import { vaultArea } from "./vault";
import { voiceArea } from "./voice";
import { workflowRoom, workflowsArea } from "./workflows";
import { rosterArea, shopHoursArea } from "./shop-hours";
import { ORGANISATION_ID, session, workspaceArea } from "./workspace";

/*
 * The server of the demo, in the tab. It answers each request to `/v1`, and
 * it sends none of them to Pantry. A file of the build, such as a photo or a
 * physics bundle, loads as usual.
 */
const AREAS: readonly DemoArea[] = [
  workspaceArea,
  commerceArea,
  stockArea,
  stockDialogsArea,
  workflowsArea,
  // Before the Kitchen and Café areas, which refuse the other paths they own.
  shopDayArea,
  sellOutsArea,
  bakePlanArea,
  kitchenArea,
  cafeArea,
  shopHoursArea,
  rosterArea,
  booksArea,
  menusArea,
  devicesArea,
  agentsArea,
  activityArea,
  evalsArea,
  inboxArea,
  needsMeArea,
  settingsArea,
  slackArea,
  accessArea,
  vaultArea,
  voiceArea,
  chatArea,
];

const ORGANISATION_ROOT = `/v1/control/organisations/${ORGANISATION_ID}`;

/** The reads that no area answers; `demo-journey.js` expects an empty list. */
type DemoMisses = Set<string>;

declare global {
  interface Window {
    demoMisses?: DemoMisses;
  }
}

/*
 * The preferences of the demo person. They apply each edit as Pantry does,
 * and the tab's storage keeps them (`preferences.ts`). The shop starts again
 * on each load, in the language of the person (`language.ts`).
 */
function demoUserId(): UserId {
  const userId: unknown = DEMO_PERSON.userId;
  if (!isUserId(userId)) throw new Error("The demo person needs a user ID.");
  return userId;
}

function storedPreference(area: PreferenceArea): UserPreferenceDocument {
  return (
    storedDocument(area) ??
    defaultPreferenceDocument(demoUserId(), area, Date.now())
  );
}

function languageOf(document: UserPreferenceDocument): string | null {
  return document.area === "language" ? document.values.language : null;
}

/**
 * The time from the save answer to the new start of the tab. The Portal
 * keeps the answer first, so the new start shows the new language at once.
 */
const RESTART_AFTER_MS = 300;

function preference(area: string, method: string, body: unknown): DemoAnswer {
  if (!isPreferenceArea(area))
    return {
      status: 404,
      body: { ok: false, error: "preferences_area_unknown" },
    };
  const current = storedPreference(area);
  // Pantry answers with the bare document, as `controlJson` sends it.
  if (method === "GET") return { status: 200, body: current };
  const edit = isRecord(body) ? parsePreferenceEdit(area, body.command) : null;
  if (edit === null)
    return {
      status: 422,
      body: { ok: false, error: "preferences_request_invalid" },
    };
  const document = {
    ...applyPreferenceEdit(current, edit),
    revision: current.revision + 1,
    updatedAt: Date.now(),
  };
  storeDocument(document);
  // The shop's records have one language, so a new language starts the shop
  // again: the tab loads again after the Portal has the answer.
  if (languageOf(document) !== languageOf(current))
    setTimeout(() => window.location.reload(), RESTART_AFTER_MS);
  return { status: 200, body: { kind: "saved", document } };
}

function answer(
  request: Omit<DemoRequest, "path">,
  pathname: string,
): DemoAnswer {
  if (pathname === "/v1/control/session") return ok(session());
  const area = /^\/v1\/control\/user\/preferences\/([^/]+)$/u.exec(
    pathname,
  )?.[1];
  if (area !== undefined) return preference(area, request.method, request.body);
  if (
    pathname === ORGANISATION_ROOT ||
    pathname.startsWith(`${ORGANISATION_ROOT}/`)
  ) {
    const scoped = {
      ...request,
      path: pathname.slice(ORGANISATION_ROOT.length),
    };
    for (const answers of AREAS) {
      const found = answers(scoped);
      if (found !== null) return found;
    }
    if (!isRead(scoped)) return NOT_SAVED;
  }
  window.demoMisses?.add(`${request.method} ${pathname}`);
  return { status: 404, body: { ok: false, error: "not_in_demo" } };
}

async function bodyOf(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
): Promise<unknown> {
  const text =
    typeof init?.body === "string"
      ? init.body
      : input instanceof Request
        ? await input.clone().text()
        : "";
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

export function installDemoBackend(): void {
  const shop = new DemoShop();
  const realFetch = window.fetch.bind(window);
  window.demoMisses = new Set();
  window.fetch = async (input, init) => {
    const url = new URL(
      input instanceof Request ? input.url : String(input),
      window.location.origin,
    );
    const ours = url.origin === window.location.origin;
    if (!ours || !url.pathname.startsWith("/v1/"))
      return realFetch(input, init);
    const method = (
      init?.method ?? (input instanceof Request ? input.method : "GET")
    ).toUpperCase();
    if (url.pathname === `${ORGANISATION_ROOT}/chat/stream`)
      return chatStream(url.searchParams);
    const { status, body } = answer(
      {
        method,
        query: url.searchParams,
        body: await bodyOf(input, init),
        shop,
      },
      url.pathname,
    );
    init?.signal?.throwIfAborted();
    // A file, such as a document of the books, answers as its bytes.
    return body instanceof Blob
      ? new Response(body, {
          status,
          headers: { "content-type": body.type },
        })
      : Response.json(body, { status });
  };
  installRooms(
    (path) =>
      workflowRoom(path, participant) ??
      booksRoom(path, participant) ??
      demoRoom(path),
  );
}
