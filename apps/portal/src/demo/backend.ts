import {
  DEFAULT_APPEARANCE,
  DEFAULT_CHAT_PREFERENCES,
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
import { demoRoom, menusArea } from "./menus";
import { installRooms } from "./rooms";
import { settingsArea } from "./settings";
import { DEMO_PERSON, DemoShop } from "./shop";
import { stockArea } from "./stock";
import { stockDialogsArea } from "./stock-dialogs";
import { vaultArea } from "./vault";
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

const preferences = new Map<string, unknown>();
const PREFERENCES: Readonly<Record<string, unknown>> = {
  appearance: DEFAULT_APPEARANCE,
  chat: DEFAULT_CHAT_PREFERENCES,
  kitchen: {
    appearance: { kind: "inherit" },
    scene: { labels: "auto", minimap: false },
  },
};

function preference(area: string, method: string, body: unknown): DemoAnswer {
  if (method !== "GET" && isRecord(body) && "values" in body)
    preferences.set(area, body.values);
  return {
    status: 200,
    body: {
      userId: DEMO_PERSON.userId,
      area,
      schemaVersion: 1,
      revision: 1,
      updatedAt: Date.now(),
      values: preferences.get(area) ?? PREFERENCES[area] ?? {},
    },
  };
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
  installRooms(demoRoom);
}
