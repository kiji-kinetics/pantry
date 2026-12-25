import type { UserId } from "@kiji-kinetics/control-api";
import { roleName } from "@kiji-kinetics/control-api/texts/role-names";
import {
  cardPage,
  type CardPage,
} from "@kiji-kinetics/control/worker/card-page/card-page";
import { escapeHtml } from "@kiji-kinetics/std";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";
import type { ControlRole } from "@kiji-kinetics/tenancy/data/control-plane";

/** Why a sign-in of an outside app ends on a page of Pantry. */
export type ConnectRefusal =
  | "not_a_member"
  | "not_allowed"
  | "unknown_app"
  | "invalid_request"
  | "unavailable";

const MESSAGES = defineMessages({
  en: {
    connect: "Connect an app",
    title: (app: string, shop: string) => `Connect ${app} to ${shop}?`,
    intro: (app: string) =>
      `${app} can then read the records of the shop when you ask it a question. It can change nothing.`,
    role: "Your role",
    roleNote: (role: string) => `${role}. The app sees what this role sees.`,
    reads: "What it can read",
    readsNote: (reads: readonly string[]) => `${reads.join(", ")}.`,
    never: "What it never gets",
    neverNote:
      "Customer data, mail, chats, payroll and the Vault. What it reads goes to your account at the maker of the app, under the terms of that account.",
    returns: "Where you go next",
    thisComputer: "This computer",
    returnsNote: (place: string, app: string) =>
      `${place}. Continue only if you started this in ${app} yourself.`,
    allow: "Connect",
    decline: "Don’t connect",
    end: "You can end the connection on the Settings page.",
    stopped: "Not connected",
    back: "Back to Pantry",
    nothing: "Nothing is connected.",
    refusals: {
      not_a_member: {
        title: "You are not in this shop",
        detail:
          "Check the address in the app. If you use more than one Google account, sign in to Pantry with the account of this shop.",
      },
      not_allowed: {
        title: "This shop does not allow outside apps",
        detail:
          "An owner or admin can allow them in Settings, under Connected apps. Then connect the app again.",
      },
      unknown_app: {
        title: "Pantry does not know this app",
        detail:
          "You can connect Claude, ChatGPT, Codex and Antigravity to Pantry.",
      },
      invalid_request: {
        title: "This page is too old",
        detail: "Go back to the app and connect it again.",
      },
      unavailable: {
        title: "The connection did not work",
        detail: "Go back to the app and connect it again in a few minutes.",
      },
    } satisfies Record<
      ConnectRefusal,
      Readonly<{ title: string; detail: string }>
    >,
  },
  ja: {
    connect: "アプリを接続",
    title: (app, shop) => `${app}を${shop}に接続しますか？`,
    intro: (app) =>
      `接続すると、質問したときに${app}がショップの記録を読めます。変更はできません。`,
    role: "あなたの役割",
    roleNote: (role) =>
      `${role}。アプリに見えるのは、この役割で見えるものだけです。`,
    reads: "読めるもの",
    readsNote: (reads) => `${reads.join("、")}。`,
    never: "渡さないもの",
    neverNote:
      "お客様の情報、メール、チャット、給与、Vault。読んだ内容は、アプリの提供元にあるあなたのアカウントに渡り、そのアカウントの規約が適用されます。",
    returns: "次に開く場所",
    thisComputer: "このコンピューター",
    returnsNote: (place, app) =>
      `${place}。自分で${app}から始めた場合だけ続けてください。`,
    allow: "接続する",
    decline: "接続しない",
    end: "接続は「設定」ページで解除できます。",
    stopped: "接続していません",
    back: "Pantryに戻る",
    nothing: "何も接続されていません。",
    refusals: {
      not_a_member: {
        title: "このショップのメンバーではありません",
        detail:
          "アプリに入れたアドレスを確認してください。Googleアカウントが複数ある場合は、このショップのアカウントでPantryにサインインしてください。",
      },
      not_allowed: {
        title: "このショップは外部アプリを許可していません",
        detail:
          "オーナーか管理者が「設定」の「接続済みアプリ」で許可できます。そのあと、もう一度アプリを接続してください。",
      },
      unknown_app: {
        title: "Pantryが対応していないアプリです",
        detail:
          "Pantryに接続できるのは、Claude、ChatGPT、Codex、Antigravityです。",
      },
      invalid_request: {
        title: "このページは期限が切れています",
        detail: "アプリに戻って、もう一度接続してください。",
      },
      unavailable: {
        title: "接続できませんでした",
        detail: "数分後にアプリに戻って、もう一度接続してください。",
      },
    },
  },
});

const REFUSAL_STATUS: Readonly<Record<ConnectRefusal, number>> = {
  not_a_member: 404,
  not_allowed: 403,
  unknown_app: 400,
  invalid_request: 400,
  unavailable: 503,
};

/** The page that asks the person. Its form goes back to the same address. */
export function consentPage(
  consent: Readonly<{
    language: Language;
    app: string;
    shop: string;
    /** Who the page asks. The answer counts only from the same person. */
    member: Readonly<{ userId: UserId; role: ControlRole }>;
    /** The names of what this role can read from the app. */
    reads: readonly string[];
    /** Where the browser goes after the answer. */
    redirect: Readonly<{ host: string; uri: string; isLoopback: boolean }>;
    handle: string;
    headers: Headers;
  }>,
): Response {
  const { language, app, shop, member, redirect } = consent;
  const messages = MESSAGES[language];
  const fact = (name: string, text: string): string =>
    `<div><dt>${escapeHtml(name)}</dt><dd>${escapeHtml(text)}</dd></div>`;
  return cardPage({
    language,
    tab: escapeHtml(messages.connect),
    tone: "neutral",
    title: escapeHtml(messages.title(app, shop)),
    detail: `<p class="card-copy">${escapeHtml(messages.intro(app))}</p>
        <dl class="card-facts">
          ${fact(messages.role, messages.roleNote(roleName(member.role, language)))}
          ${fact(messages.reads, messages.readsNote(consent.reads))}
          ${fact(messages.never, messages.neverNote)}
          ${fact(
            messages.returns,
            messages.returnsNote(
              redirect.isLoopback ? messages.thisComputer : redirect.host,
              app,
            ),
          )}
        </dl>`,
    action: `<form class="card-choices" method="post">
          <input type="hidden" name="handle" value="${escapeHtml(consent.handle)}">
          <input type="hidden" name="person" value="${escapeHtml(member.userId)}">
          <button class="card-action" name="choice" value="allow">${escapeHtml(messages.allow)}</button>
          <button class="card-action" data-quiet name="choice" value="decline">${escapeHtml(messages.decline)}</button>
        </form>`,
    footnote: escapeHtml(messages.end),
    // A browser checks the policy also at the redirect after the answer.
    formTargets: ["'self'", new URL(redirect.uri).origin],
    headers: consent.headers,
  });
}

export function connectRefusalPage(
  refusal: ConnectRefusal,
  language: Language,
  headers?: Headers,
): Response {
  const messages = MESSAGES[language];
  const { title, detail } = messages.refusals[refusal];
  const page: CardPage = {
    language,
    tab: escapeHtml(messages.stopped),
    tone: "warn",
    title: escapeHtml(title),
    detail: `<p class="card-copy">${escapeHtml(detail)}</p>`,
    action: `<a class="card-action" href="/portal">${escapeHtml(messages.back)}</a>`,
    footnote: escapeHtml(messages.nothing),
    status: REFUSAL_STATUS[refusal],
  };
  return cardPage(headers === undefined ? page : { ...page, headers });
}
