import {
  applyPreferenceEdit,
  defaultPreferenceDocument,
  isPreferenceArea,
  isUserId,
  parsePreferenceEdit,
  parseUserPreferenceDocument,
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
import { cafeArea } from "./cafe";
import { commerceArea } from "./commerce";
import { devicesArea } from "./devices";
import { evalsArea } from "./evals";
import { inboxArea } from "./inbox";
import { kitchenArea } from "./kitchen";
import { demoRoom, menusArea, participant } from "./menus";
import { installRooms } from "./rooms";
import { settingsArea } from "./settings";
import { DEMO_PERSON, DemoShop } from "./shop";
import { stockArea } from "./stock";
import { stockDialogsArea } from "./stock-dialogs";
import { vaultArea } from "./vault";
import { workflowRoom, workflowsArea } from "./workflows";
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
  kitchenArea,
  cafeArea,
  menusArea,
  devicesArea,
  agentsArea,
  activityArea,
  evalsArea,
  inboxArea,
  settingsArea,
  accessArea,
  vaultArea,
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
 * The preferences of the demo person: the theme, the chat widths and the
 * language. They apply each edit as Pantry does, and the tab's storage keeps
 * them, so a choice stays after a reload. The shop itself starts again.
 */
function preferenceKey(area: PreferenceArea): string {
  return `pantry:demo:preferences:${area}`;
}

function demoUserId(): UserId {
  const userId: unknown = DEMO_PERSON.userId;
  if (!isUserId(userId)) throw new Error("The demo person needs a user ID.");
  return userId;
}

function storedPreference(area: PreferenceArea): UserPreferenceDocument {
  try {
    const raw = localStorage.getItem(preferenceKey(area));
    const parsed =
      raw === null ? null : parseUserPreferenceDocument(JSON.parse(raw));
    if (parsed?.ok === true) return parsed.value;
  } catch {
    // A demo without storage keeps the choice in the tab.
  }
  return defaultPreferenceDocument(demoUserId(), area, Date.now());
}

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
  try {
    localStorage.setItem(preferenceKey(area), JSON.stringify(document));
  } catch {
    // The answer still carries the choice for this tab.
  }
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
    return Response.json(body, { status });
  };
  installRooms((path) => workflowRoom(path, participant) ?? demoRoom(path));
}
