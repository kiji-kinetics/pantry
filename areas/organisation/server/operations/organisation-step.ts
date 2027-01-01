import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type {
  OperationFact,
  OperationRefusal,
  Words,
} from "@kiji-kinetics/operations/operation";

export const LABELS = {
  name: { en: "Name", ja: "名前" },
  state: { en: "State", ja: "状態" },
} as const satisfies Readonly<Record<string, Words>>;

export const STATE_WORDS = {
  configuring: { en: "Configuring", ja: "設定中" },
  activating: { en: "Activating", ja: "有効化中" },
  active: { en: "Active", ja: "有効" },
  archived: { en: "Archived", ja: "アーカイブ済み" },
  purging: { en: "Deleted", ja: "削除済み" },
  purged: { en: "Deleted", ja: "削除済み" },
} as const satisfies Readonly<Record<string, Words>>;

export const SHOP_STATE: OperationRefusal = {
  status: 409,
  words: {
    en: "The shop is archived, or its start is not finished. Nothing changed.",
    ja: "店舗がアーカイブ済み、または開始処理中です。変更していません。",
  },
};

export const nameFact = (name: string): OperationFact => ({
  label: LABELS.name,
  before: null,
  after: name,
  written: true,
});

export const ORGANISATION_STEP = {
  subject: () => ({ type: "organisation", id: null }),
  authority: {
    capability: CAPABILITY_KEYS.organisationManage,
    role: "admin",
    readRole: "viewer",
  },
  content: {
    scope: "organisation:settings",
    reaches: "organisation",
    readers: "every_member",
  },
  repeat: "value",
  readBack: "organisation_read",
} as const;
