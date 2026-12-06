import { defineMessages } from "@kiji-kinetics/std/language";
import type { CommerceApiScope } from "@kiji-kinetics/commerce-client";

/*
 * The text of the API keys page (Plan 101). A key's name and its secret stay
 * as they are.
 */

/** Scopes that no API key may hold; Commerce refuses them for a key. */
type KeyForbiddenScope = "payments:record" | "credentials:write";

export type GrantableScope = Exclude<CommerceApiScope, KeyForbiddenScope>;

export const API_KEY_MESSAGES = defineMessages({
  en: {
    /**
     * Every scope that an owner can give a key, in the order the form shows
     * them. A new Commerce scope fails the type check here until it has a label.
     */
    scopes: {
      "catalog:read": "Read products",
      "catalog:write": "Change products",
      "inventory:read": "Read stock",
      "inventory:write": "Change stock",
      "orders:read": "Read orders",
      "orders:write": "Change orders",
      "customers:read": "Read customers",
      "customers:write": "Change customers",
      "discounts:read": "Read discounts",
      "discounts:write": "Change discounts",
      "stored_value:read": "Read gift cards and store credit",
      "stored_value:write": "Change gift cards and store credit",
      "settings:read": "Read shop settings",
      "settings:write": "Change shop settings",
      "events:read": "Read the event feed",
      "webhooks:write": "Manage webhooks",
      "entity_plane:read": "Read shared records",
      "entity_plane:write": "Change shared records",
    } satisfies Record<GrantableScope, string>,
    scopeCount: (count: number) => `${count} scopes`,
    needNameAndScope: "Give the key a name and at least one scope.",
    scopesRefused:
      "Pantry cannot give a key one of these scopes. Choose fewer scopes.",
    notListed: "This key is no longer listed.",
    ownersOnly: "API keys are for owners and admins",
    newKey: "New key",
    loading: "Loading API keys…",
    tryAgain: "Try again",
    noKeys: "No API keys",
    listLabel: "API keys",
    createdOn: (date: string) => `Created ${date}`,
    revokedTag: "Revoked",
    newApiKey: "New API key",
    apiKey: "API key",
    creating: "Creating…",
    createKey: "Create key",
    name: "Name",
    namePlaceholder: "For example, Online shop",
    whatItCanDo: "What the key can do",
    copyNow: "Copy this key now. Kiji Pantry does not show it again.",
    gone: "Kiji Pantry created this key earlier and cannot show it again. If you did not copy it, revoke it and create a new key.",
    done: "Done",
    revokeMenu: "Revoke key…",
    revokeQuestion: "Revoke this key?",
    revokeConsequence: "Systems that use it stop at once.",
    revoking: "Revoking…",
    revokeKey: "Revoke key",
    revokedAt: "Revoked",
    createdAt: "Created",
    can: "Can",
  },
  ja: {
    scopes: {
      "catalog:read": "商品の閲覧",
      "catalog:write": "商品の変更",
      "inventory:read": "在庫の閲覧",
      "inventory:write": "在庫の変更",
      "orders:read": "注文の閲覧",
      "orders:write": "注文の変更",
      "customers:read": "お客様情報の閲覧",
      "customers:write": "お客様情報の変更",
      "discounts:read": "割引の閲覧",
      "discounts:write": "割引の変更",
      "stored_value:read": "ギフトカードとストアクレジットの閲覧",
      "stored_value:write": "ギフトカードとストアクレジットの変更",
      "settings:read": "ショップ設定の閲覧",
      "settings:write": "ショップ設定の変更",
      "events:read": "イベントフィードの閲覧",
      "webhooks:write": "Webhook の管理",
      "entity_plane:read": "共有レコードの閲覧",
      "entity_plane:write": "共有レコードの変更",
    },
    scopeCount: (count) => `${count}件のスコープ`,
    needNameAndScope: "キーの名前と、1つ以上のスコープを指定してください。",
    scopesRefused:
      "これらのスコープの一部はキーに付与できません。スコープを減らしてください。",
    notListed: "このキーは一覧にありません。",
    ownersOnly: "APIキーはオーナーと管理者だけが使えます",
    newKey: "新しいキー",
    loading: "APIキーを読み込み中…",
    tryAgain: "再試行",
    noKeys: "APIキーはありません",
    listLabel: "APIキー",
    createdOn: (date) => `${date}に作成`,
    revokedTag: "取り消し済み",
    newApiKey: "新しいAPIキー",
    apiKey: "APIキー",
    creating: "作成中…",
    createKey: "キーを作成",
    name: "名前",
    namePlaceholder: "例: オンラインショップ",
    whatItCanDo: "このキーでできること",
    copyNow:
      "今すぐこのキーをコピーしてください。Kiji Pantry では再表示できません。",
    gone: "このキーは以前に作成されたため、Kiji Pantry では再表示できません。コピーしていない場合は、このキーを取り消して新しいキーを作成してください。",
    done: "完了",
    revokeMenu: "キーを取り消す…",
    revokeQuestion: "このキーを取り消しますか？",
    revokeConsequence: "このキーを使うシステムはすぐに停止します。",
    revoking: "取り消し中…",
    revokeKey: "キーを取り消す",
    revokedAt: "取り消し日",
    createdAt: "作成日",
    can: "権限",
  },
});
