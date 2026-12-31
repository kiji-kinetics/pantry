import React from "react";
import {
  COLLABORATION_PING,
  COLLABORATION_PING_INTERVAL_MS,
} from "@kiji-kinetics/collaboration";
import {
  MENU_SCREEN_PAGES_HEADER,
  MENU_SCREEN_SOCKET_PROTOCOL,
  parseMenuScreenFeed,
  parseMenuScreenPairing,
  parseMenuScreenPairingState,
  parseMenuScreenSignal,
  type MenuBoardRelease,
  type MenuScreenFeed,
  type MenuScreenPairing,
} from "@kiji-kinetics/cafe-control-api";
import {
  parseMenuScreenPickup,
  type MenuScreenPickup,
} from "@kiji-kinetics/control-api";
import { backoffDelay } from "@kiji-kinetics/std";
import {
  defineMessages,
  languageFromLocale,
  type Language,
} from "@kiji-kinetics/std/language";
import { webSocketUrl } from "@kiji-kinetics/collaboration/portal/document-client";
import {
  ScaledBoard,
  localizeBoardContent,
} from "@kiji-kinetics/area-cafe/ui/features/menu-boards/board-view";

const STORAGE_KEY = "pantry.tv.v1";
const POLL_PAIRING_MS = 3_000;
const READ_EVERY_MS = 60_000;
const FIRST_PAGE_AFTER_MS = 60_000;

type Stored = Readonly<{
  token: string | null;
  pairing: MenuScreenPairing | null;
  saved: MenuScreenFeed | null;
}>;

type PairingFailure = "limit" | "network";

type PlayerState =
  | Readonly<{ kind: "starting" }>
  | Readonly<{
      kind: "pairing";
      pairing: MenuScreenPairing | null;
      failure: PairingFailure | null;
    }>
  | Readonly<{
      kind: "playing";
      feed: MenuScreenFeed | null;
      verified: boolean;
      pickup: MenuScreenPickup | null;
    }>;

const TV_MESSAGES = defineMessages({
  en: {
    starting: "Starting…",
    paired: "Paired",
    publishMenu:
      "This screen is paired. Publish its menu in Kiji Pantry, in Menu Designer.",
    eyebrow: "Kiji screen",
    tooManyScreens:
      "Too many screens on this network wait for a code. This screen tries again in a minute.",
    noNetwork: "No network. This screen tries again in a moment.",
    gettingCode: "Getting a code…",
    enterCode:
      "In Kiji Pantry, open Menu Designer › Screens, choose “Add a screen”, and enter this code:",
    pairingCode: (code: string) => `Pairing code ${code}`,
    codeLasts: "The code lasts ten minutes. This screen then gets a new one.",
  },
  ja: {
    starting: "起動中…",
    paired: "ペアリング済み",
    publishMenu:
      "この画面はペアリング済みです。Kiji Pantry のメニューデザイナーでメニューを公開してください。",
    eyebrow: "Kiji 画面",
    tooManyScreens:
      "このネットワークでコードを待っている画面が多すぎます。1分後にもう一度試します。",
    noNetwork: "ネットワークに接続できません。まもなくもう一度試します。",
    gettingCode: "コードを取得中…",
    enterCode:
      "Kiji Pantry でメニューデザイナー › 画面を開き、「画面を追加」を選んで、このコードを入力してください:",
    pairingCode: (code) => `ペアリングコード ${code}`,
    codeLasts:
      "コードの有効期間は10分です。そのあと、この画面に新しいコードが表示されます。",
  },
});

function deviceLanguage(): Language {
  return languageFromLocale(navigator.language);
}

export function TvPlayer(): React.ReactNode {
  const messages = TV_MESSAGES[deviceLanguage()];
  const [state, setState] = React.useState<PlayerState>({ kind: "starting" });
  React.useEffect(() => {
    document.documentElement.lang = deviceLanguage();
  }, []);
  React.useEffect(() => {
    const player = new Player(setState);
    player.start();
    return () => player.stop();
  }, []);
  switch (state.kind) {
    case "starting":
      return (
        <div className="tv-message">
          <p>{messages.starting}</p>
        </div>
      );
    case "pairing":
      return <PairingScreen pairing={state.pairing} failure={state.failure} />;
    case "playing": {
      const release = state.feed?.release ?? null;
      if (state.feed === null || release === null) {
        return (
          <div className="tv-message">
            <h1>{state.feed?.screen.name ?? messages.paired}</h1>
            <p>{messages.publishMenu}</p>
          </div>
        );
      }
      return (
        <PlayingBoard
          feed={state.feed}
          release={release}
          verified={state.verified}
          pickup={state.pickup}
        />
      );
    }
    default:
      return state satisfies never;
  }
}

type Visit = Readonly<{ number: number; pageId?: string; itemId?: string }>;

const FIRST_VISIT: Visit = { number: 0 };

function PlayingBoard(
  props: Readonly<{
    feed: MenuScreenFeed;
    release: MenuBoardRelease;
    verified: boolean;
    pickup: MenuScreenPickup | null;
  }>,
): React.ReactNode {
  const { feed, release } = props;
  const [visit, setVisit] = React.useState(FIRST_VISIT);
  React.useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const back = (): void =>
      setVisit(({ number }) => ({ number: number + 1 }));
    const touched = (): void => {
      clearTimeout(timer);
      timer = setTimeout(back, FIRST_PAGE_AFTER_MS);
    };
    window.addEventListener("pointerdown", touched, { passive: true });
    window.addEventListener("keydown", touched);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pointerdown", touched);
      window.removeEventListener("keydown", touched);
    };
  }, []);
  const { number, ...shown } = visit;
  return (
    <ScaledBoard
      key={number}
      content={localizeBoardContent(release, feed.screen.languages)}
      facts={{
        facts: feed.facts,
        verified:
          props.verified &&
          (feed.facts !== null || release.elements.some(isPickupCodes)),
        pickup: props.pickup,
      }}
      {...shown}
      onTap={(target) =>
        setVisit(({ itemId: _itemId, ...rest }) =>
          target.kind === "page"
            ? { ...rest, pageId: target.pageId }
            : { ...rest, itemId: target.itemId },
        )
      }
      fill
    />
  );
}

function PairingScreen(
  props: Readonly<{
    pairing: MenuScreenPairing | null;
    failure: PairingFailure | null;
  }>,
): React.ReactNode {
  const messages = TV_MESSAGES[deviceLanguage()];
  return (
    <div className="tv-message tv-pairing">
      <p className="tv-eyebrow">{messages.eyebrow}</p>
      {props.pairing === null ? (
        <p>
          {props.failure === "limit"
            ? messages.tooManyScreens
            : props.failure === "network"
              ? messages.noNetwork
              : messages.gettingCode}
        </p>
      ) : (
        <>
          <p>{messages.enterCode}</p>
          <p
            className="tv-code"
            aria-label={messages.pairingCode(
              props.pairing.code.split("").join(" "),
            )}
          >
            {props.pairing.code}
          </p>
          <p className="tv-detail">{messages.codeLasts}</p>
        </>
      )}
    </div>
  );
}

class Player {
  readonly #notify: (state: PlayerState) => void;
  #stored: Stored;
  #stopped = false;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #reader: ReturnType<typeof setInterval> | null = null;
  #socket: WebSocket | null = null;
  #ping: ReturnType<typeof setInterval> | null = null;
  #attempts = 0;
  #verified = true;
  #pickup: MenuScreenPickup | null = null;

  constructor(notify: (state: PlayerState) => void) {
    this.#notify = notify;
    this.#stored = readStored();
  }

  start(): void {
    window.addEventListener("online", this.#online);
    if (this.#stored.token === null) {
      void this.#pair();
    } else {
      this.#play();
    }
  }

  stop(): void {
    this.#stopped = true;
    window.removeEventListener("online", this.#online);
    this.#clearTimers();
    this.#closeSocket();
  }

  readonly #online = (): void => {
    if (this.#stored.token !== null) {
      void this.#read();
    }
  };

  async #pair(): Promise<void> {
    if (this.#stopped) {
      return;
    }
    const kept = this.#stored.pairing;
    let pairing =
      kept !== null && kept.expiresAt > Date.now() + 15_000 ? kept : null;
    if (pairing === null) {
      const response = await fetch("/v1/screens/pairings", {
        method: "POST",
      }).catch(() => null);
      pairing =
        response?.ok === true
          ? parseMenuScreenPairing(await response.json().catch(() => null))
          : null;
      if (pairing === null) {
        const failure = response?.status === 429 ? "limit" : "network";
        this.#notify({ kind: "pairing", pairing: null, failure });
        this.#later(
          this.#pair.bind(this),
          failure === "limit" ? 60_000 : 10_000,
        );
        return;
      }
      this.#save({ ...this.#stored, pairing });
    }
    this.#notify({ kind: "pairing", pairing, failure: null });
    const response = await fetch(`/v1/screens/pairings/${pairing.pairingId}`, {
      headers: { Authorization: `Bearer ${pairing.secret}` },
    }).catch(() => null);
    if (response?.status === 404) {
      this.#save({ ...this.#stored, pairing: null });
      this.#later(this.#pair.bind(this), 0);
      return;
    }
    const answer =
      response?.ok === true
        ? parseMenuScreenPairingState(await response.json().catch(() => null))
        : null;
    if (answer?.state === "paired") {
      this.#save({ token: answer.token, pairing: null, saved: null });
      this.#play();
      return;
    }
    this.#later(this.#pair.bind(this), POLL_PAIRING_MS);
  }

  #play(): void {
    this.#verified = this.#stored.saved === null;
    this.#notify({
      kind: "playing",
      feed: this.#stored.saved,
      verified: this.#verified,
      pickup: this.#pickup,
    });
    void this.#read();
    this.#connect();
    this.#reader = setInterval(() => void this.#read(), READ_EVERY_MS);
  }

  async #read(): Promise<void> {
    const token = this.#stored.token;
    if (this.#stopped || token === null) {
      return;
    }
    const response = await fetch("/v1/screens/feed", {
      headers: {
        Authorization: `Bearer ${token}`,
        [MENU_SCREEN_PAGES_HEADER]: "1",
      },
      cache: "no-store",
    }).catch(() => null);
    if (response?.status === 401) {
      return this.#unpaired();
    }
    const feed =
      response?.ok === true
        ? parseMenuScreenFeed(await response.json().catch(() => null))
        : null;
    if (feed === null) {
      this.#verified = false;
      this.#notify({
        kind: "playing",
        feed: this.#stored.saved,
        verified: false,
        pickup: this.#pickup,
      });
      return;
    }
    const facts = feed.facts ?? this.#stored.saved?.facts ?? null;
    const shown: MenuScreenFeed = { ...feed, facts };
    this.#verified = feed.facts !== null;
    this.#save({ ...this.#stored, saved: shown });
    if (feed.release?.elements.some(isPickupCodes) === true) {
      const pickup = await this.#readPickup(token);
      this.#verified = pickup !== null;
      if (pickup !== null) {
        this.#pickup = pickup;
      }
    }
    this.#notify({
      kind: "playing",
      feed: shown,
      verified: this.#verified,
      pickup: this.#pickup,
    });
  }

  async #readPickup(token: string): Promise<MenuScreenPickup | null> {
    const response = await fetch("/v1/screens/pickup", {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    }).catch(() => null);
    return response?.ok === true
      ? parseMenuScreenPickup(await response.json().catch(() => null))
      : null;
  }

  #connect(): void {
    const token = this.#stored.token;
    if (this.#stopped || token === null) {
      return;
    }
    let socket: WebSocket;
    try {
      socket = new WebSocket(webSocketUrl("/v1/screens/socket"), [
        MENU_SCREEN_SOCKET_PROTOCOL,
        token,
      ]);
    } catch {
      this.#reconnect();
      return;
    }
    this.#socket = socket;
    socket.addEventListener("open", () => {
      this.#attempts = 0;
      this.#ping = setInterval(() => {
        if (socket.readyState === WebSocket.OPEN) {
          socket.send(COLLABORATION_PING);
        }
      }, COLLABORATION_PING_INTERVAL_MS);
      void this.#read();
    });
    socket.addEventListener("message", (event) => {
      if (parseMenuScreenSignal(event.data)) {
        void this.#read();
      }
    });
    socket.addEventListener("close", (event) => {
      if (this.#socket !== socket) {
        return;
      }
      this.#closeSocket();
      if (event.code === 4403) {
        return this.#unpaired();
      }
      this.#reconnect();
    });
  }

  #reconnect(): void {
    if (this.#stopped) {
      return;
    }
    this.#attempts = Math.min(this.#attempts + 1, 5);
    this.#later(
      this.#connect.bind(this),
      backoffDelay(this.#attempts, 1_000, 30_000),
    );
    void this.#read();
  }

  #unpaired(): void {
    this.#clearTimers();
    this.#closeSocket();
    this.#save({ token: null, pairing: null, saved: null });
    void this.#pair();
  }

  #closeSocket(): void {
    if (this.#ping !== null) {
      clearInterval(this.#ping);
    }
    this.#ping = null;
    const socket = this.#socket;
    this.#socket = null;
    if (socket !== null && socket.readyState <= WebSocket.OPEN) {
      socket.close();
    }
  }

  #clearTimers(): void {
    if (this.#timer !== null) {
      clearTimeout(this.#timer);
    }
    if (this.#reader !== null) {
      clearInterval(this.#reader);
    }
    this.#timer = null;
    this.#reader = null;
  }

  #later(run: () => void, ms: number): void {
    if (this.#stopped) {
      return;
    }
    if (this.#timer !== null) {
      clearTimeout(this.#timer);
    }
    this.#timer = setTimeout(run, ms);
  }

  #save(stored: Stored): void {
    this.#stored = stored;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
    } catch {}
  }
}

function isPickupCodes(element: Readonly<{ kind: string }>): boolean {
  return element.kind === "pickup_codes";
}

function readStored(): Stored {
  try {
    const raw: unknown = JSON.parse(
      localStorage.getItem(STORAGE_KEY) ?? "null",
    );
    if (typeof raw !== "object" || raw === null) {
      return EMPTY;
    }
    const value = raw as Record<string, unknown>;
    const token =
      typeof value.token === "string" && value.token.startsWith("scr1.")
        ? value.token
        : null;
    return {
      token,
      pairing: token === null ? parseMenuScreenPairing(value.pairing) : null,
      saved: token === null ? null : parseMenuScreenFeed(value.saved),
    };
  } catch {
    return EMPTY;
  }
}

const EMPTY: Stored = { token: null, pairing: null, saved: null };
