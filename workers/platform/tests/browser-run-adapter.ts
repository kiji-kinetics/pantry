// A real browser for the E2E journeys, in the place of Cloudflare Browser Run
// (CAFE-01). The local Workers runtime has no Quick Actions, so the binding
// `BROWSER` of a journey carries the options of a `snapshot` to this side.
// Here one Chrome draws the page that the Worker made, waits for the selector
// and answers the page's HTML and its screenshot, as Browser Run does. The
// browser reaches no network: the Portal's build answers each request of the
// page, which asks for the fonts of the boards. PANTRY_CHROME names another
// Chrome.
import { spawn, type ChildProcessByStdio } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import type { Readable } from "node:stream";

import { Request, Response } from "miniflare";

import { portalAssets } from "./portal-assets";

const CHROME_PATHS = [
  process.env.PANTRY_CHROME ?? "",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
];

type SnapshotOptions = Readonly<{
  html: string;
  viewport: Readonly<{ width: number; height: number }>;
  waitForSelector: Readonly<{ selector: string; timeout: number }>;
  screenshotOptions: Readonly<{ type: "jpeg" | "png"; quality: number }>;
}>;

export async function browserRunAdapter(request: Request): Promise<Response> {
  const started = Date.now();
  try {
    const result = await snapshot((await request.json()) as SnapshotOptions);
    return Response.json(
      { success: true, result, meta: { status: 200, title: "" } },
      { headers: { "X-Browser-Ms-Used": String(Date.now() - started) } },
    );
  } catch (error) {
    return Response.json(
      { success: false, errors: [{ code: 6002, message: String(error) }] },
      { status: 422 },
    );
  }
}

type Send = (
  method: string,
  params: Readonly<Record<string, unknown>>,
  sessionId?: string,
) => Promise<Record<string, unknown>>;

/** A DevTools event of one page; `connect` gives each event to its listener. */
type Listen = (
  event: string,
  listener: (params: Record<string, unknown>, sessionId?: string) => void,
) => void;

/** One browser for one page: it leaves no process when the journeys end. */
async function snapshot(
  options: SnapshotOptions,
): Promise<{ content: string; screenshot: string }> {
  const profile = mkdtempSync(join(tmpdir(), "pantry-browser-run-"));
  const chrome = startChrome(profile);
  const ended = new Promise((resolve) => chrome.once("exit", resolve));
  try {
    const { send, listen } = await connect(chrome);
    return await drawPage(send, listen, options);
  } finally {
    chrome.kill("SIGKILL");
    await ended;
    rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
  }
}

async function drawPage(
  send: Send,
  listen: Listen,
  options: SnapshotOptions,
): Promise<{ content: string; screenshot: string }> {
  const { targetId } = await send("Target.createTarget", {
    url: "about:blank",
  });
  const attached = await send("Target.attachToTarget", {
    targetId,
    flatten: true,
  });
  const page = String(attached.sessionId);
  await send(
    "Emulation.setDeviceMetricsOverride",
    { ...options.viewport, deviceScaleFactor: 1, mobile: false },
    page,
  );
  listen("Fetch.requestPaused", (paused, sessionId) => {
    if (sessionId === page) void answerFromPortal(send, page, paused);
  });
  await send("Fetch.enable", { patterns: [{ urlPattern: "http*" }] }, page);
  // The main frame of a page has the ID of its target.
  await send(
    "Page.setDocumentContent",
    { frameId: targetId, html: options.html },
    page,
  );
  const { selector, timeout } = options.waitForSelector;
  const content = await evaluate(
    send,
    page,
    `new Promise((resolve, reject) => {
      const end = Date.now() + ${String(timeout)};
      const look = () => {
        if (document.querySelector(${JSON.stringify(selector)}) !== null)
          resolve(document.documentElement.outerHTML);
        else if (Date.now() > end) reject(new Error("The selector never came"));
        else setTimeout(look, 50);
      };
      look();
    })`,
  );
  const { type, quality } = options.screenshotOptions;
  const { data } = await send(
    "Page.captureScreenshot",
    { format: type, quality },
    page,
  );
  return { content, screenshot: String(data) };
}

/** Answers one request of the page from the Portal's build, as its network does. */
async function answerFromPortal(
  send: Send,
  page: string,
  paused: Record<string, unknown>,
): Promise<void> {
  const { requestId, request } = paused as {
    requestId: string;
    request: { url: string };
  };
  try {
    const answer = await portalAssets(new Request(request.url));
    await send(
      "Fetch.fulfillRequest",
      {
        requestId,
        responseCode: answer.status,
        responseHeaders: [...answer.headers].map(([name, value]) => ({
          name,
          value,
        })),
        body: Buffer.from(await answer.arrayBuffer()).toString("base64"),
      },
      page,
    );
  } catch {
    // The browser ended, or the Portal gave no answer: the page keeps the
    // fonts of this computer and reports the fonts that it lacks.
    await send(
      "Fetch.failRequest",
      { requestId, errorReason: "Failed" },
      page,
    ).catch(() => undefined);
  }
}

async function evaluate(
  send: Send,
  page: string,
  expression: string,
): Promise<string> {
  const { result, exceptionDetails } = (await send(
    "Runtime.evaluate",
    { expression, awaitPromise: true, returnByValue: true },
    page,
  )) as { result: { value: string }; exceptionDetails?: unknown };
  if (exceptionDetails !== undefined)
    throw new Error(JSON.stringify(exceptionDetails));
  return result.value;
}

function startChrome(
  profile: string,
): ChildProcessByStdio<null, null, Readable> {
  const chrome = CHROME_PATHS.find((path) => path !== "" && existsSync(path));
  if (chrome === undefined)
    throw new Error(
      "Set PANTRY_CHROME to a Chrome: this journey draws a page.",
    );
  return spawn(
    chrome,
    [
      "--headless=new",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-background-networking",
      "--hide-scrollbars",
      // No name resolves: the Portal's files answer each request of the page.
      "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1",
      ...(process.env.CI === undefined ? [] : ["--no-sandbox"]),
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
}

/** The DevTools connection to a Chrome that starts. */
async function connect(
  chrome: ChildProcessByStdio<null, null, Readable>,
): Promise<{ send: Send; listen: Listen }> {
  const address = await new Promise<string>((resolve, reject) => {
    chrome.once("exit", () => reject(new Error("Chrome ended")));
    createInterface({ input: chrome.stderr }).on("line", (line) => {
      const found = /^DevTools listening on (ws:\S+)$/u.exec(line)?.[1];
      if (found !== undefined) resolve(found);
    });
  });
  const socket = new WebSocket(address);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve);
    socket.addEventListener("error", reject);
  });
  const waiting = new Map<
    number,
    PromiseWithResolvers<Record<string, unknown>>
  >();
  const listeners = new Map<string, Parameters<Listen>[1]>();
  socket.addEventListener("message", ({ data }) => {
    const message = JSON.parse(String(data)) as {
      id?: number;
      method?: string;
      params?: Record<string, unknown>;
      sessionId?: string;
      result?: Record<string, unknown>;
      error?: unknown;
    };
    if (message.id === undefined) {
      listeners.get(message.method ?? "")?.(
        message.params ?? {},
        message.sessionId,
      );
      return;
    }
    const call = waiting.get(message.id);
    if (message.error !== undefined)
      call?.reject(new Error(JSON.stringify(message.error)));
    else call?.resolve(message.result ?? {});
  });
  let last = 0;
  const send: Send = (method, params, sessionId) => {
    const id = (last += 1);
    const call = Promise.withResolvers<Record<string, unknown>>();
    waiting.set(id, call);
    socket.send(JSON.stringify({ id, method, params, sessionId }));
    return call.promise;
  };
  return { send, listen: (event, listener) => listeners.set(event, listener) };
}
