import { defineMessages, type Language } from "@kiji-kinetics/std/language";

export type AgentStarterTemplate = {
  readonly templateId: string;
  readonly name: string;
  readonly tagline: string;
  readonly agent: {
    readonly displayName: string;
    readonly role: string;
    readonly purpose: string;
    readonly instructions: string;
  };
  readonly requestedCapabilities: readonly string[];
  readonly skill: {
    readonly title: string;
    readonly markdownBody: string;
  } | null;
};

/*
 * The starter templates of a new agent, in the person's language. A template
 * fills the form; what the person creates from it is the agent's own text.
 */
const TEMPLATES = defineMessages({
  en: [
    {
      templateId: "restock",
      name: "Restock agent",
      tagline: "Watches inventory and prepares restock work for review.",
      agent: {
        displayName: "Restock agent",
        role: "Inventory assistant",
        purpose: "Keep shelf stock ahead of demand.",
        instructions: [
          "You watch stock levels for this workspace and prepare restock work.",
          "",
          "- Review low stock signals as they arrive.",
          "- Compare on-hand counts with recent sales before proposing anything.",
          "- Prepare a restock proposal for review; never assume a change is applied without approval.",
          "- Flag anything perishable or seasonal separately so the owner can decide quickly.",
        ].join("\n"),
      },
      requestedCapabilities: ["commerce.entity_plane.context"],
      skill: {
        title: "Restock checklist",
        markdownBody: [
          "1. Confirm the current on-hand count for the item.",
          "2. Check recent sales volume for the last two weeks.",
          "3. Propose order quantities that cover one week of expected sales.",
          "4. Use a shorter cover window for perishable items.",
          "5. Note any supplier constraints in the proposal.",
        ].join("\n"),
      },
    },
    {
      templateId: "catalog-publisher",
      name: "Catalog publisher",
      tagline: "Prepares product listings and requests publication.",
      agent: {
        displayName: "Catalog publisher",
        role: "Listing assistant",
        purpose: "Prepare product listings for publication.",
        instructions: [
          "You prepare product listings for this workspace and request publication.",
          "",
          "- Review draft listings for complete names, descriptions, and prices.",
          "- Request publication only for listings that pass the quality checklist.",
          "- Publication requests always wait for owner approval.",
        ].join("\n"),
      },
      requestedCapabilities: [
        "commerce.entity_plane.context",
        "commerce.action.propose",
      ],
      skill: {
        title: "Listing quality checklist",
        markdownBody: [
          "1. The product name is specific and free of internal codes.",
          "2. The description states what the customer receives.",
          "3. The price is present and matches the current price list.",
          "4. Allergens and dietary notes are included for food items.",
        ].join("\n"),
      },
    },
  ] as readonly AgentStarterTemplate[],
  ja: [
    {
      templateId: "restock",
      name: "補充エージェント",
      tagline: "在庫を見守り、補充の作業を確認用に準備します。",
      agent: {
        displayName: "補充エージェント",
        role: "在庫アシスタント",
        purpose: "需要より先に、店頭の在庫を確保します。",
        instructions: [
          "このワークスペースの在庫数を見守り、補充の作業を準備します。",
          "",
          "- 在庫が少ないというシグナルが届いたら、すぐに確認します。",
          "- 提案する前に、手元の在庫数と最近の売上を比べます。",
          "- 補充の提案を確認用に準備します。承認なしに変更が適用されたとは考えません。",
          "- 日持ちしない品や季節の品は別に示し、オーナーがすぐに判断できるようにします。",
        ].join("\n"),
      },
      requestedCapabilities: ["commerce.entity_plane.context"],
      skill: {
        title: "補充のチェックリスト",
        markdownBody: [
          "1. その品目の現在の在庫数を確認します。",
          "2. 直近2週間の販売数を確認します。",
          "3. 予想される1週間分の販売をまかなう発注数を提案します。",
          "4. 日持ちしない品は、より短い期間で計算します。",
          "5. 仕入れ先の制約があれば、提案に書き添えます。",
        ].join("\n"),
      },
    },
    {
      templateId: "catalog-publisher",
      name: "商品掲載エージェント",
      tagline: "商品の掲載を準備し、公開を依頼します。",
      agent: {
        displayName: "商品掲載エージェント",
        role: "掲載アシスタント",
        purpose: "商品の掲載を公開できるように準備します。",
        instructions: [
          "このワークスペースの商品の掲載を準備し、公開を依頼します。",
          "",
          "- 下書きの掲載に、名前、説明、価格がそろっているかを確認します。",
          "- 品質チェックリストを満たす掲載だけ、公開を依頼します。",
          "- 公開の依頼は、必ずオーナーの承認を待ちます。",
        ].join("\n"),
      },
      requestedCapabilities: [
        "commerce.entity_plane.context",
        "commerce.action.propose",
      ],
      skill: {
        title: "掲載の品質チェックリスト",
        markdownBody: [
          "1. 商品名が具体的で、社内コードを含みません。",
          "2. 説明に、お客様が受け取るものが書かれています。",
          "3. 価格があり、現在の価格表と一致しています。",
          "4. 食品には、アレルゲンと食事に関する注意が書かれています。",
        ].join("\n"),
      },
    },
  ],
});

export function agentStarterTemplates(
  language: Language,
): readonly AgentStarterTemplate[] {
  return TEMPLATES[language];
}

export function starterTemplateById(
  templateId: string | null,
  language: Language,
): AgentStarterTemplate | null {
  if (templateId === null) return null;
  return (
    TEMPLATES[language].find(
      (template) => template.templateId === templateId,
    ) ?? null
  );
}
