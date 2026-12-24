import type { PortalPage } from "@kiji-kinetics/control-api";
import type { Language } from "@kiji-kinetics/std/language";
import { surfaceAreaTitle } from "@kiji-kinetics/control-api";
import {
  workspacePageDescriptor,
  type NavigationEntryId,
  type NavigationSectionId,
  type ResourceView,
  type WorkspaceNavigationEntry,
  type WorkspaceNavigationGroupName,
  type WorkspacePageDescriptor,
} from "./route";

/*
 * The names of the pages, the sidebar entries and their groups in each
 * language (Plan 101). English stays in `route.ts`, because the routes, the
 * agent's screen context and the public docs read it. This file gives the
 * Japanese for each key: a new page or entry without Japanese stops the build.
 * Brand names (Pantry, Gantry, Vault, Jev, Brain) stay as they are.
 */

type PageText = Readonly<{
  navigationLabel: string;
  title: string;
  description: string;
}>;

type JapanesePage = PageText &
  Readonly<{ detail?: Readonly<{ title: string; description: string }> }>;

const JAPANESE_PAGES: Readonly<Record<PortalPage, JapanesePage>> = {
  overview: {
    navigationLabel: "今日",
    title: "今日",
    description: "今日やることと、お店の調子を確認します。",
  },
  chat: {
    navigationLabel: "チャット",
    title: "チャット",
    description: "接続したAIと話し、必要なアプリを接続します。",
  },
  inbox: {
    navigationLabel: "受信トレイ",
    title: "受信トレイ",
    description: "接続したメールをワークスペースで読みます。",
  },
  checkout: {
    navigationLabel: "チェックアウト",
    title: "チェックアウト",
    description: "このストアでお客様が購入する方法を決めます。",
  },
  products: {
    navigationLabel: "商品",
    title: "商品",
    description:
      "オンラインで販売する商品を管理し、完成品の在庫状況を確認します。",
    detail: {
      title: "商品の詳細",
      description:
        "この商品の状態、在庫、販売チャネル、最近の変更を確認します。",
    },
  },
  menus: {
    navigationLabel: "メニューデザイナー",
    title: "メニューデザイナー",
    description: "店内で提供するメニューを作り、確認します。",
  },
  "order-queue": {
    navigationLabel: "注文キュー",
    title: "注文キュー",
    description: "未完了の注文を準備し、できあがりを記録してお渡しします。",
  },
  register: {
    navigationLabel: "レジ",
    title: "レジ",
    description:
      "公開中のメニューから店頭の注文を入力し、現金または決済端末で受け取ります。",
  },
  "shop-hours": {
    navigationLabel: "営業時間とシフト",
    title: "営業時間とシフト",
    description:
      "お店の営業時間と、祝日などの特別な日、だれが何時に勤務するかを設定します。",
  },
  terminals: {
    navigationLabel: "カウンターと決済",
    title: "カウンターと決済",
    description: "店頭の決済端末とカード決済を管理します。",
  },
  recipes: {
    navigationLabel: "レシピ",
    title: "レシピ",
    description: "レシピを見て、材料の分量と1バッチの出来高を決めます。",
  },
  costs: {
    navigationLabel: "原価と利益率",
    title: "原価と利益率",
    description:
      "毎日の製造バッチ、仕入れ価格、ロス、商品ごとの純利益率を計算します。",
  },
  inventory: {
    navigationLabel: "在庫",
    title: "在庫",
    description:
      "材料と備品のうち、在庫があるもの、少なくなっているもの、補充が必要なものを確認します。",
  },
  discounts: {
    navigationLabel: "割引",
    title: "割引",
    description: "お客様が入力するコードと、自動で適用される割引を管理します。",
  },
  payouts: {
    navigationLabel: "入金",
    title: "入金",
    description: "カード売上が銀行口座に入金される日を確認します。",
  },
  books: {
    navigationLabel: "帳簿",
    title: "帳簿",
    description:
      "お店の帳簿です。月ごとの残高試算表、仕訳、勘定科目ごとの元帳を確認します。",
  },
  payments: {
    navigationLabel: "決済",
    title: "決済",
    description:
      "カード決済と、決済が通らなかったお客様が後で支払ったかを確認します。",
  },
  orders: {
    navigationLabel: "注文",
    title: "注文",
    description: "お客様の注文の支払い、お渡し、問題を確認します。",
    detail: {
      title: "注文の詳細",
      description: "この注文の状態、支払い、お渡し、最近の変更を確認します。",
    },
  },
  suppliers: {
    navigationLabel: "仕入れ",
    title: "仕入れ",
    description: "仕入れ先と仕入れ品目、在庫が少ない品の発注作業を管理します。",
    detail: {
      title: "仕入れ先の詳細",
      description:
        "連絡先、取引条件、仕入れ品目、進行中の補充作業を確認します。",
    },
  },
  "production-requests": {
    navigationLabel: "製造依頼",
    title: "製造依頼",
    description:
      "商品の製造依頼を受けて予定を組み、確定した出来高を確認します。",
  },
  "workflow-simulator": {
    navigationLabel: "シミュレーター",
    title: "シミュレーター",
    description:
      "ベーカリーの1シフトを再生し、設備の待ち行列を調べ、オーブンが止まった場合と比べます。",
  },
  devices: {
    navigationLabel: "デバイス",
    title: "デバイス",
    description: "店内の各デバイスと、対応が必要なものを確認します。",
  },
  bakes: {
    navigationLabel: "焼成",
    title: "焼成",
    description:
      "焼く個数を確認し、焼成を記録します。日持ちしない商品ごとに店頭在庫の目安を決め、焼成の提案を判断します。",
  },
  agents: {
    navigationLabel: "エージェント",
    title: "エージェント",
    description:
      "カフェの仕事を任せます。エージェントが動く時間と、承認が必要な操作を選びます。",
  },
  integrations: {
    navigationLabel: "連携",
    title: "連携",
    description: "お店で使うアプリを接続します。",
  },
  vault: {
    navigationLabel: "Vault",
    title: "Vault",
    description:
      "エージェント用のログイン情報と連絡先です。保存したパスワードをエージェントが見ることはありません。",
  },
  jev: {
    navigationLabel: "Jev",
    title: "Jev",
    description:
      "TypeSafe Jev にデータを送ってよい Kiji Pantry の機能を選びます。",
  },
  billing: {
    navigationLabel: "請求",
    title: "請求",
    description:
      "Kiji AI の残高と利用、プラン、支払い、Jev の利用を確認します。",
  },
  brain: {
    navigationLabel: "Brain",
    title: "Brain",
    description: "エージェントが学んだことを確認し、使ってよいものを決めます。",
  },
  knowledge: {
    navigationLabel: "ナレッジ",
    title: "ナレッジ",
    description: "エージェントが学んだことを確認し、使ってよいものを決めます。",
  },
  activity: {
    navigationLabel: "アクティビティ",
    title: "アクティビティ",
    description: "エージェントがケースごとに何をしたかを順に確認します。",
  },
  tests: {
    navigationLabel: "テスト",
    title: "テスト",
    description: "エージェントが今も正しく答えるかを確認します。",
  },
  access: {
    navigationLabel: "アクセスとデータの流れ",
    title: "アクセスとデータの流れ",
    description: "接続したデータを使える人と、共有できる場所を選びます。",
  },
  settings: {
    navigationLabel: "ワークスペース設定",
    title: "ワークスペース設定",
    description: "メンバー、役割、ワークスペースへのアクセスを管理します。",
  },
};

/** The second pages of a record: the packing slip of an order. */
const JAPANESE_RESOURCE_VIEWS: Readonly<
  Record<ResourceView, Readonly<{ title: string; description: string }>>
> = {
  packing_slip: {
    title: "納品書",
    description:
      "この注文の箱に入れる内容と、ギフトのメッセージカードを印刷します。",
  },
};

const JAPANESE_ENTRIES: Readonly<Record<NavigationEntryId, string>> = {
  today: "今日",
  orders: "注文",
  register: "レジ",
  hours: "営業時間とシフト",
  bakes: "焼成",
  menus: "メニューデザイナー",
  products: "商品",
  ingredients: "材料",
  books: "帳簿",
  simulator: "シミュレーター",
  devices: "デバイス",
  inbox: "受信トレイ",
  agents: "エージェント",
  settings: "設定",
};

const JAPANESE_AREAS: Readonly<Record<WorkspaceNavigationGroupName, string>> = {
  Workspace: "ワークスペース",
  commerce: "コマース",
  cafe: "カフェ",
  kitchen: "キッチン",
  Agents: "エージェント",
  Settings: "設定",
};

const JAPANESE_SECTIONS: Readonly<Record<NavigationSectionId, string>> = {
  today: "今日",
  pantry: "Pantry",
  gantry: "Gantry",
  workspace: "ワークスペース",
};

/** The tab label, the title and the description of a page. */
export function workspacePageText(
  page: PortalPage,
  language: Language,
): PageText {
  if (language === "ja") return JAPANESE_PAGES[page];
  const descriptor = workspacePageDescriptor(page);
  return {
    navigationLabel: descriptor.navigationLabel,
    title: descriptor.title,
    description: descriptor.description,
  };
}

/**
 * The head of a page: its title, and its description unless the page shows
 * its title alone. A page that shows one record has the record's head, and a
 * second page of a record, such as a packing slip, has its own.
 */
export function workspacePageHeader(
  descriptor: WorkspacePageDescriptor,
  resourceId: string | null,
  language: Language,
  view: ResourceView | null = null,
): { readonly title: string; readonly description: string | null } {
  const text = workspacePageText(descriptor.page, language);
  if (resourceId === null || descriptor.resource.kind === "none")
    return {
      title: text.title,
      description: descriptor.titleOnly === true ? null : text.description,
    };
  const viewText =
    view === null
      ? undefined
      : language === "ja"
        ? JAPANESE_RESOURCE_VIEWS[view]
        : descriptor.resource.views?.[view];
  if (viewText !== undefined)
    return { title: viewText.title, description: viewText.description };
  const detail =
    language === "ja" ? JAPANESE_PAGES[descriptor.page].detail : undefined;
  return (
    detail ?? {
      title: descriptor.resource.title,
      description: descriptor.resource.description,
    }
  );
}

export function workspacePageDocumentTitle(
  descriptor: WorkspacePageDescriptor,
  workspaceName: string,
  resourceId: string | null,
  language: Language,
  view: ResourceView | null = null,
): string {
  return `${workspacePageHeader(descriptor, resourceId, language, view).title} · ${workspaceName} · Kiji Pantry`;
}

export function workspaceEntryLabel(
  entry: WorkspaceNavigationEntry,
  language: Language,
): string {
  return language === "ja" ? JAPANESE_ENTRIES[entry.id] : entry.label;
}

export function workspaceSectionLabel(
  section: Readonly<{ id: NavigationSectionId; label: string }>,
  language: Language,
): string {
  return language === "ja" ? JAPANESE_SECTIONS[section.id] : section.label;
}

/** The name of a surface area, such as Kitchen: where a chat took place. */
export function workspaceAreaLabel(
  area: WorkspaceNavigationGroupName,
  language: Language,
): string {
  return language === "ja" ? JAPANESE_AREAS[area] : surfaceAreaTitle(area);
}
