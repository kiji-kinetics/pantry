import { Request, Response } from "miniflare";

import {
  browserRunAdapter,
  evaluate,
  openPage,
  withBrowser,
  type Listen,
  type PausedRequest,
  type Send,
} from "./browser-run-adapter";
import { portalAssets, tvPage } from "./portal-assets";

const ORIGIN = "https://localhost";
const STORAGE_KEY = "pantry.tv.v1";
const WAIT_MS = 15_000;

export type PlayerStep =
  | Readonly<{ kind: "wait"; selector: string }>
  | Readonly<{ kind: "tap"; selector: string }>
  | Readonly<{ kind: "key"; key: "Tab" | "Enter" }>
  | Readonly<{ kind: "pass"; ms: number }>
  | Readonly<{ kind: "read"; name: string; expression: string }>
  | Readonly<{ kind: "picture"; name: string }>;

export type PlayerOptions = Readonly<{
  viewport: Readonly<{ width: number; height: number }>;
  token: string;
  feed: string;
  steps: readonly PlayerStep[];
}>;

export type PlayerResult = Readonly<{
  reads: Readonly<Record<string, unknown>>;
  pictures: Readonly<Record<string, string>>;
  feedReads: readonly Readonly<Record<string, string>>[];
}>;

const KEYS = {
  Tab: { key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 },
  Enter: { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" },
} as const;

export async function browserAdapter(request: Request): Promise<Response> {
  if (new URL(request.url).pathname !== "/player")
    return browserRunAdapter(request);
  try {
    const options = (await request.json()) as PlayerOptions;
    const result = await withBrowser((send, listen) =>
      playScreen(send, listen, options),
    );
    return Response.json({ success: true, result });
  } catch (error) {
    return Response.json(
      { success: false, errors: [{ message: String(error) }] },
      { status: 422 },
    );
  }
}

async function playScreen(
  send: Send,
  listen: Listen,
  options: PlayerOptions,
): Promise<PlayerResult> {
  const feedReads: Record<string, string>[] = [];
  const answer = (request: PausedRequest): Promise<Response> => {
    const { pathname } = new URL(request.url);
    if (pathname === "/tv")
      return Promise.resolve(
        new Response(tvPage(), {
          headers: { "Content-Type": "text/html; charset=utf-8" },
        }),
      );
    if (pathname === "/v1/screens/feed") {
      feedReads.push(
        Object.fromEntries(
          Object.entries(request.headers).map(([name, value]) => [
            name.toLowerCase(),
            value,
          ]),
        ),
      );
      return Promise.resolve(
        new Response(options.feed, {
          headers: { "Content-Type": "application/json" },
        }),
      );
    }
    return portalAssets(new Request(request.url));
  };
  const { page } = await openPage(send, listen, options.viewport, answer);
  await send("Page.enable", {}, page);
  await send(
    "Page.addScriptToEvaluateOnNewDocument",
    {
      source: `localStorage.setItem(${JSON.stringify(STORAGE_KEY)}, ${JSON.stringify(
        JSON.stringify({ token: options.token, pairing: null, saved: null }),
      )});`,
    },
    page,
  );
  await send("Page.navigate", { url: `${ORIGIN}/tv` }, page);
  const reads: Record<string, unknown> = {};
  const pictures: Record<string, string> = {};
  for (const step of options.steps) {
    switch (step.kind) {
      case "wait":
        await centreOf(send, page, step.selector);
        break;
      case "tap": {
        const point = await centreOf(send, page, step.selector);
        for (const type of ["mousePressed", "mouseReleased"])
          await send(
            "Input.dispatchMouseEvent",
            { type, ...point, button: "left", clickCount: 1 },
            page,
          );
        break;
      }
      case "key":
        for (const type of ["keyDown", "keyUp"])
          await send(
            "Input.dispatchKeyEvent",
            { type, ...KEYS[step.key] },
            page,
          );
        break;
      case "pass":
        await passTime(send, listen, page, step.ms);
        break;
      case "read":
        reads[step.name] = JSON.parse(
          await evaluate(send, page, step.expression),
        );
        break;
      case "picture": {
        const { data } = await send(
          "Page.captureScreenshot",
          { format: "jpeg", quality: 85 },
          page,
        );
        pictures[step.name] = String(data);
        break;
      }
      default:
        step satisfies never;
    }
  }
  return { reads, pictures, feedReads };
}

async function centreOf(
  send: Send,
  page: string,
  selector: string,
): Promise<Readonly<{ x: number; y: number }>> {
  const end = Date.now() + WAIT_MS;
  for (;;) {
    const point = JSON.parse(
      await evaluate(
        send,
        page,
        `(() => {
          const box = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect();
          return JSON.stringify(box === undefined || box.width === 0
            ? null
            : { x: box.x + box.width / 2, y: box.y + box.height / 2 });
        })()`,
      ),
    ) as { x: number; y: number } | null;
    if (point !== null) return point;
    if (Date.now() > end) throw new Error(`The page never showed ${selector}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

async function passTime(
  send: Send,
  listen: Listen,
  page: string,
  ms: number,
): Promise<void> {
  const passed = new Promise<void>((resolve) => {
    listen("Emulation.virtualTimeBudgetExpired", (_params, sessionId) => {
      if (sessionId === page) resolve();
    });
  });
  await send(
    "Emulation.setVirtualTimePolicy",
    { policy: "advance", budget: ms },
    page,
  );
  await passed;
}
