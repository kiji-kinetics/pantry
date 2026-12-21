// Playwright for the browser journeys. It is no dependency of the workspace:
// PLAYWRIGHT_MODULE names an installed one, and without it the journeys read
// services/commerce/output/tools (git-ignored), where this makes one:
//   npm install --prefix services/commerce/output/tools playwright@1.64.1
//   services/commerce/output/tools/node_modules/.bin/playwright install chromium webkit
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const tools = fileURLToPath(new URL("../../output/tools/", import.meta.url));

type Locator = {
  click(options?: object): Promise<void>;
  fill(text: string): Promise<void>;
  press(key: string): Promise<void>;
  check(): Promise<void>;
  uncheck(): Promise<void>;
  focus(): Promise<void>;
  selectOption(value: string): Promise<unknown>;
  textContent(): Promise<string | null>;
  inputValue(): Promise<string>;
  scrollIntoViewIfNeeded(): Promise<void>;
  getAttribute(name: string): Promise<string | null>;
  waitFor(options?: object): Promise<void>;
  count(): Promise<number>;
  isVisible(): Promise<boolean>;
  isDisabled(): Promise<boolean>;
  isChecked(): Promise<boolean>;
  boundingBox(): Promise<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>;
  evaluate<T>(work: (element: Element) => T): Promise<T>;
  first(): Locator;
};

export type Scope = {
  locator(selector: string): Locator;
  getByRole(role: string, options?: object): Locator;
  getByLabel(text: string, options?: object): Locator;
  getByText(text: string | RegExp, options?: object): Locator;
};

export type Frame = Scope & {
  url(): string;
  name(): string;
  evaluate<T, A = undefined>(
    work: (input: A) => T | Promise<T>,
    input?: A,
  ): Promise<T>;
  waitForFunction(
    work: () => unknown,
    input?: unknown,
    options?: object,
  ): Promise<unknown>;
};

export type Page = Scope & {
  goto(address: string): Promise<unknown>;
  reload(): Promise<unknown>;
  close(): Promise<void>;
  url(): string;
  frames(): Frame[];
  frameLocator(selector: string): Scope;
  evaluate<T, A = undefined>(
    work: (input: A) => T | Promise<T>,
    input?: A,
  ): Promise<T>;
  waitForFunction(
    work: () => unknown,
    input?: unknown,
    options?: object,
  ): Promise<unknown>;
  waitForEvent(name: string, options?: object): Promise<Page>;
  waitForTimeout(ms: number): Promise<void>;
  setViewportSize(size: { width: number; height: number }): Promise<void>;
  screenshot(options: object): Promise<unknown>;
  keyboard: {
    press(key: string): Promise<void>;
    type(text: string): Promise<void>;
  };
  mouse: { click(x: number, y: number): Promise<void> };
  on(name: string, handler: (value: never) => void): void;
};

export type Route = {
  request(): {
    url(): string;
    method(): string;
    allHeaders(): Promise<Record<string, string>>;
    postData(): string | null;
    frame(): Frame;
  };
  fulfill(answer: object): Promise<void>;
  abort(): Promise<void>;
};

export type Context = {
  route(pattern: string, handler: (route: Route) => unknown): Promise<void>;
  newPage(): Promise<Page>;
  close(): Promise<void>;
  addInitScript(script: string): Promise<void>;
};

export type Browser = {
  newContext(options?: object): Promise<Context>;
  close(): Promise<void>;
};

type Playwright = Record<
  "chromium" | "webkit",
  { launch(options?: object): Promise<Browser> }
>;

export function playwright(): Playwright {
  const load = createRequire(`${tools}package.json`);
  return load(process.env.PLAYWRIGHT_MODULE ?? "playwright") as Playwright;
}
