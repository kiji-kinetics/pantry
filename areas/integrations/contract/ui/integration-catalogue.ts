import type { OnboardingProvider } from "@kiji-kinetics/contracts";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";
import type { ProviderTileName } from "@kiji-kinetics/ui/page-components";

export type Provider = Extract<
  OnboardingProvider,
  | "airtable"
  | "dropbox"
  | "gmail"
  | "google_drive"
  | "notion"
  | "slack"
  | "stripe"
  | "square"
  | "shopify"
  | "whatsapp"
>;

type ProviderPresentation = {
  readonly label: string;
  readonly searchAliases: readonly string[];
  readonly tile: ProviderTileName;
};

type ProviderText = Readonly<{
  /** What the app does for the shop, on its card. */
  description: string;
  /** What stopped working while the connection is broken. */
  disconnectedConsequence: string;
}>;

/**
 * The text of each provider, in each language. A contract reads no Portal
 * state, so the caller passes the language.
 */
const PROVIDER_TEXT = defineMessages<
  Readonly<Record<Provider, ProviderText>> & { unknownConsequence: string }
>({
  en: {
    airtable: {
      description: "Let agents read and update your tables.",
      disconnectedConsequence:
        "Agents can no longer read or update this Airtable connection.",
    },
    dropbox: {
      description: "Share folders and files with your agents.",
      disconnectedConsequence:
        "Agents can no longer use the Dropbox folders and files you shared.",
    },
    gmail: {
      description: "Let an agent read a mailbox and answer new mail.",
      disconnectedConsequence:
        "Kiji Pantry has stopped reading new mail and preparing replies.",
    },
    google_drive: {
      description: "Let agents use the files you pick.",
      disconnectedConsequence:
        "Agents can no longer use the Google Drive files you picked.",
    },
    notion: {
      description: "Let agents search your Notion pages.",
      disconnectedConsequence:
        "Kiji Pantry can no longer search this source for operational context.",
    },
    shopify: {
      description: "Bring in products, stock and orders from your store.",
      disconnectedConsequence:
        "Products, inventory, and customer orders have stopped updating.",
    },
    slack: {
      description: "Get alerts and talk to your agents in Slack.",
      disconnectedConsequence:
        "Kiji Pantry cannot post inventory alerts, action requests, or completion updates until it is reconnected.",
    },
    square: {
      description: "Take in-person payments with Square Terminal.",
      disconnectedConsequence:
        "Square Terminal payments are unavailable until the account is reconnected.",
    },
    stripe: {
      description: "Take card payments online.",
      disconnectedConsequence: "Payments and refunds have stopped updating.",
    },
    whatsapp: {
      description: "Answer customer messages on your business number.",
      disconnectedConsequence:
        "Kiji Pantry has stopped receiving customer messages and preparing replies.",
    },
    unknownConsequence:
      "Kiji Pantry has stopped exchanging data with this connection.",
  },
  ja: {
    airtable: {
      description: "エージェントがテーブルを読み、更新できるようにします。",
      disconnectedConsequence:
        "エージェントはこの Airtable の接続を読むことも更新することもできません。",
    },
    dropbox: {
      description: "フォルダとファイルをエージェントと共有します。",
      disconnectedConsequence:
        "エージェントは共有した Dropbox のフォルダとファイルを使えません。",
    },
    gmail: {
      description:
        "エージェントがメールボックスを読み、新しいメールに返信します。",
      disconnectedConsequence:
        "Kiji Pantry は新しいメールの読み込みと返信の準備を停止しました。",
    },
    google_drive: {
      description: "選んだファイルをエージェントが使えるようにします。",
      disconnectedConsequence:
        "エージェントは選んだ Google Drive のファイルを使えません。",
    },
    notion: {
      description: "エージェントが Notion のページを検索できるようにします。",
      disconnectedConsequence:
        "Kiji Pantry はこの情報源から業務の情報を検索できません。",
    },
    shopify: {
      description: "ストアの商品、在庫、注文を取り込みます。",
      disconnectedConsequence:
        "商品、在庫、お客様の注文の更新が止まっています。",
    },
    slack: {
      description: "Slack で通知を受け取り、エージェントと話します。",
      disconnectedConsequence:
        "再接続するまで、Kiji Pantry は在庫の通知、対応の依頼、完了の報告を投稿できません。",
    },
    square: {
      description: "Square Terminal で店頭の決済を受け付けます。",
      disconnectedConsequence:
        "アカウントを再接続するまで、Square Terminal の決済は使えません。",
    },
    stripe: {
      description: "オンラインでカード決済を受け付けます。",
      disconnectedConsequence: "決済と返金の更新が止まっています。",
    },
    whatsapp: {
      description: "ビジネス用の番号でお客様のメッセージに返信します。",
      disconnectedConsequence:
        "Kiji Pantry はお客様のメッセージの受信と返信の準備を停止しました。",
    },
    unknownConsequence:
      "Kiji Pantry はこの接続とのデータのやり取りを停止しました。",
  },
});

export const PROVIDER_PRESENTATION = {
  airtable: {
    label: "Airtable",
    searchAliases: ["records", "tables", "database"],
    tile: "airtable",
  },
  dropbox: {
    label: "Dropbox",
    searchAliases: ["files", "folders", "documents", "storage"],
    tile: "dropbox",
  },
  gmail: {
    label: "Gmail",
    searchAliases: ["email", "mail", "mailbox", "support", "google"],
    tile: "gmail",
  },
  google_drive: {
    label: "Google Drive",
    searchAliases: ["drive", "google", "files", "documents", "storage"],
    tile: "google_drive",
  },
  notion: {
    label: "Notion",
    searchAliases: ["wiki", "documents", "docs", "knowledge"],
    tile: "notion",
  },
  shopify: {
    label: "Shopify",
    searchAliases: ["store", "commerce", "products", "inventory", "orders"],
    tile: "shopify",
  },
  slack: {
    label: "Slack",
    searchAliases: ["messages", "communication", "alerts", "approvals"],
    tile: "slack",
  },
  square: {
    label: "Square",
    searchAliases: ["terminal", "payments", "refunds", "point of sale", "pos"],
    tile: "square",
  },
  stripe: {
    label: "Stripe",
    searchAliases: ["payments", "refunds", "billing"],
    tile: "stripe",
  },
  whatsapp: {
    label: "WhatsApp",
    searchAliases: ["messages", "messaging", "support", "phone", "meta"],
    tile: "whatsapp",
  },
} as const satisfies Record<Provider, ProviderPresentation>;

export function providerPresentation(
  provider: string,
): ProviderPresentation | null {
  return isProvider(provider) ? PROVIDER_PRESENTATION[provider] : null;
}

export function providerLabel(provider: string): string {
  return providerPresentation(provider)?.label ?? "Connected provider";
}

export function providerTile(provider: string): ProviderTileName {
  return providerPresentation(provider)?.tile ?? "generic";
}

export function providerSearchAliases(provider: string): readonly string[] {
  return providerPresentation(provider)?.searchAliases ?? [];
}

export function providerDescription(
  provider: Provider,
  language: Language,
): string {
  return PROVIDER_TEXT[language][provider].description;
}

export function providerDisconnectedConsequence(
  provider: string,
  language: Language,
): string {
  const text = PROVIDER_TEXT[language];
  return isProvider(provider)
    ? text[provider].disconnectedConsequence
    : text.unknownConsequence;
}

function isProvider(value: string): value is Provider {
  return Object.hasOwn(PROVIDER_PRESENTATION, value);
}
