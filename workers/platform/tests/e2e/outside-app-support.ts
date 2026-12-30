import { exports } from "cloudflare:workers";
import {
  Client,
  StreamableHTTPClientTransport,
  UnauthorizedError,
  type OAuthClientProvider,
  type OAuthDiscoveryState,
  type StoredOAuthClientInformation,
  type StoredOAuthTokens,
} from "@modelcontextprotocol/client";
import { http, HttpResponse } from "msw";
import { expect } from "vitest";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";

import { PUBLIC_ORIGIN } from "./hibernatable-socket-support";
import { network } from "./network";
import { toolAnswer } from "./tool-answer-support";

const APPS = {
  claude: {
    document: "https://claude.ai/oauth/mcp-oauth-client-metadata",
    registered: "https://claude.ai/api/mcp/auth_callback",
    redirect: "https://claude.ai/api/mcp/auth_callback",
  },
  codex: {
    document: "https://chatgpt.com/oauth/codex/client.json",
    registered: "http://127.0.0.1/callback",
    redirect: "http://127.0.0.1:1455/callback",
  },
  antigravity: {
    document: "https://antigravity.google/oauth/client-metadata.json",
    registered: "https://antigravity.google/oauth-callback",
    redirect: "https://antigravity.google/oauth-callback",
  },
  stranger: {
    document: "https://stranger.example/oauth/client.json",
    registered: "https://stranger.example/callback",
    redirect: "https://stranger.example/callback",
  },
} as const;

type AppName = keyof typeof APPS;

export function serveClientDocuments(): readonly string[] {
  const asked: string[] = [];
  network.use(
    ...Object.values(APPS).map(({ document, registered }) =>
      http.get(document, () => {
        asked.push(document);
        return HttpResponse.json({
          client_id: document,
          client_name: "The name that the document gives",
          redirect_uris: [registered],
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
          token_endpoint_auth_method: "none",
        });
      }),
    ),
  );
  return asked;
}

export class PersonBrowser {
  readonly #cookies = new Map<string, string>();

  constructor(session: IssuedControlSession | null) {
    if (session !== null) this.signInAs(session);
  }

  signInAs(session: IssuedControlSession): void {
    this.#cookies.set("pantry_session", session.token);
    this.#cookies.set("pantry_csrf", session.csrfToken);
  }

  open(address: URL | string): Promise<Response> {
    return this.#fetch(address, {});
  }

  send(
    address: URL | string,
    form: Readonly<Record<string, string>>,
    origin: string = PUBLIC_ORIGIN,
  ): Promise<Response> {
    return this.#fetch(address, {
      method: "POST",
      headers: { origin },
      body: new URLSearchParams(form),
    });
  }

  async #fetch(address: URL | string, init: RequestInit): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set(
      "cookie",
      [...this.#cookies].map(([name, value]) => `${name}=${value}`).join("; "),
    );
    const response = await exports.default.fetch(
      new Request(new URL(address, PUBLIC_ORIGIN), {
        ...init,
        headers,
        redirect: "manual",
      }),
    );
    for (const cookie of response.headers.getSetCookie()) {
      const [pair = "", ...attributes] = cookie.split(";");
      const [name = "", ...value] = pair.split("=");
      if (attributes.some((each) => /^\s*max-age=0$/iu.test(each)))
        this.#cookies.delete(name);
      else this.#cookies.set(name, value.join("="));
    }
    return response;
  }
}

export type AppAnswer = Readonly<{
  refused: boolean;
  view: unknown;
  text: string;
}>;

export class OutsideApp implements OAuthClientProvider {
  readonly redirectUrl: string;
  readonly clientMetadataUrl: string;
  readonly clientMetadata;
  signInAt: URL | null = null;
  readonly requests: string[] = [];
  #registration: StoredOAuthClientInformation | undefined;
  #discovery: OAuthDiscoveryState | undefined;
  #tokens: StoredOAuthTokens | undefined;
  #verifier = "";
  #state = "";
  #client: Client | null = null;

  constructor(
    app: AppName,
    readonly address: string,
    private readonly protocol: "auto" | "legacy" = "auto",
  ) {
    const { document, redirect } = APPS[app];
    this.clientMetadataUrl = document;
    this.redirectUrl = redirect;
    this.clientMetadata = {
      client_name: app,
      redirect_uris: [redirect],
      token_endpoint_auth_method: "none",
    };
  }

  state(): string {
    this.#state = crypto.randomUUID();
    return this.#state;
  }
  clientInformation(): StoredOAuthClientInformation | undefined {
    return this.#registration;
  }
  saveClientInformation(registration: StoredOAuthClientInformation): void {
    this.#registration = registration;
  }
  discoveryState(): OAuthDiscoveryState | undefined {
    return this.#discovery;
  }
  saveDiscoveryState(discovery: OAuthDiscoveryState): void {
    this.#discovery = discovery;
  }
  tokens(): StoredOAuthTokens | undefined {
    return this.#tokens;
  }
  saveTokens(tokens: StoredOAuthTokens): void {
    this.#tokens = tokens;
  }
  redirectToAuthorization(address: URL): void {
    this.signInAt = address;
  }
  saveCodeVerifier(verifier: string): void {
    this.#verifier = verifier;
  }
  codeVerifier(): string {
    return this.#verifier;
  }
  invalidateCredentials(scope: string): void {
    if (scope === "all" || scope === "tokens") this.#tokens = undefined;
    if (scope === "all" || scope === "client") this.#registration = undefined;
    if (scope === "all" || scope === "discovery") this.#discovery = undefined;
  }

  accessToken(): string {
    if (this.#tokens === undefined) throw new Error("The app has no token");
    return this.#tokens.access_token;
  }

  forgetAccessToken(): void {
    if (this.#tokens === undefined) throw new Error("The app has no token");
    this.#tokens = { ...this.#tokens, access_token: "expired" };
  }

  async findSignIn(): Promise<URL> {
    this.signInAt = null;
    await expect(this.#open()).rejects.toThrow(UnauthorizedError);
    return this.signInPage();
  }

  signInPage(): URL {
    if (this.signInAt === null) throw new Error("The app found no sign-in");
    return this.signInAt;
  }

  async connect(browser: PersonBrowser): Promise<string> {
    const page = await browser.open(await this.findSignIn());
    const asked = await page.text();
    expect(page.status, asked).toBe(200);
    await this.finish(await this.answerPage(browser, asked, "allow"));
    return asked;
  }

  async answerPage(
    browser: PersonBrowser,
    page: string,
    choice: "allow" | "decline",
  ): Promise<URL> {
    const answered = await this.sendAnswer(browser, page, choice);
    expect(answered.status, await answered.clone().text()).toBe(302);
    const back = new URL(answered.headers.get("location") ?? "");
    expect(back.href.startsWith(this.redirectUrl)).toBe(true);
    expect(back.searchParams.get("state")).toBe(this.#state);
    return back;
  }

  sendAnswer(
    browser: PersonBrowser,
    page: string,
    choice: "allow" | "decline",
  ): Promise<Response> {
    return browser.send(this.signInPage(), { ...hiddenFields(page), choice });
  }

  async finish(back: URL): Promise<void> {
    await this.#transport().finishAuth(back.searchParams);
    await this.#open();
  }

  server(): Readonly<{ title: string; instructions: string }> {
    return {
      title: this.#opened().getServerVersion()?.title ?? "",
      instructions: this.#opened().getInstructions() ?? "",
    };
  }

  async tools() {
    return (await this.#opened().listTools()).tools;
  }

  async call(
    name: string,
    input: Record<string, unknown> = {},
  ): Promise<AppAnswer> {
    const answer = await this.#opened().callTool({ name, arguments: input });
    const text = answer.content
      .map((part) => (part.type === "text" ? part.text : ""))
      .join("");
    const refused = answer.isError === true;
    return { refused, view: refused ? null : toolAnswer(text), text };
  }

  async expectEnded(): Promise<void> {
    this.signInAt = null;
    await expect(this.call("shop_hours_read", WEEK)).rejects.toThrow(
      UnauthorizedError,
    );
    this.signInPage();
  }

  #opened(): Client {
    if (this.#client === null) throw new Error("The app is not connected");
    return this.#client;
  }

  async #open(): Promise<void> {
    const client = new Client(
      { name: "journey", version: "1" },
      { versionNegotiation: { mode: this.protocol } },
    );
    await client.connect(this.#transport());
    this.#client = client;
  }

  #transport(): StreamableHTTPClientTransport {
    return new StreamableHTTPClientTransport(new URL(this.address), {
      authProvider: this,
      fetch: async (address, init) => {
        const request = new Request(address, init);
        const { origin, pathname } = new URL(request.url);
        if (origin !== PUBLIC_ORIGIN) throw new Error(`Not Pantry: ${origin}`);
        const response = await exports.default.fetch(request);
        this.requests.push(`${request.method} ${pathname} ${response.status}`);
        return response;
      },
    });
  }
}

export const WEEK = { from: null, days: 7 };

function hiddenFields(page: string): Record<string, string> {
  const fields = page.matchAll(
    /<input type="hidden" name="([^"]+)" value="([^"]+)">/gu,
  );
  const form = Object.fromEntries(
    [...fields].map(([, name = "", value = ""]) => [name, value]),
  );
  if (form.handle === undefined)
    throw new Error(`No form on the page: ${page}`);
  return form;
}
