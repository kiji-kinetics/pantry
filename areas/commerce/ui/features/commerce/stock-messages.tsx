import type { Variant } from "@kiji-kinetics/type-utils";
import type React from "react";
import type { StockRow, StockStatus } from "@kiji-kinetics/commerce-contracts";
import type { InventoryProductionRequest } from "@kiji-kinetics/kitchen-control-api";
import { defineMessages } from "@kiji-kinetics/std/language";

/*
 * The text of Stock levels (Ingredients), Products and Production requests, and
 * of their stock dialogs: receive, count, adjust and request production
 * (Plan 101). The words that other commerce pages share are in
 * `commerce-messages.ts`. A fixed value from the stock read, such as a lot
 * status or a movement reason, gets its label here; a value that a catalogue
 * lacks shows as the server wrote it.
 */

type SupplyCategory = Variant<StockRow, "supply">["category"];
type Category = StockRow["category"];
type ReservationState = StockRow["reservations"][number]["state"];
type RequestStatus = InventoryProductionRequest["status"];

/** The words of a server value: "allocated_to_order" reads "allocated to order". */
function spaced(value: string): string {
  return value.replaceAll("_", " ");
}

function labelOf(labels: Readonly<Record<string, string>>, value: string) {
  return labels[value] ?? spaced(value);
}

const STATUS_EN: Readonly<Record<StockStatus, string>> = {
  uncounted: "Not counted",
  out: "Out of stock",
  low: "Low stock",
  healthy: "In stock",
  unconfigured: "In stock",
};

export const STOCK_MESSAGES = defineMessages({
  en: {
    views: { list: "List", timeline: "Timeline" },
    categories: {
      all: "All categories",
      ingredient: "Ingredients",
      packaging: "Packaging",
      operating_supply: "Operating supplies",
    } satisfies Readonly<Record<SupplyCategory | "all", string>>,
    /** The category of one row, in the drawer: "operating supply". */
    category: (category: Category): string => spaced(category),
    status: STATUS_EN,
    /** The status of a lot as the stock read writes it: "available". */
    lotCode: (code: string): string => `Lot ${code}`,
    lotStatus: (status: string): string =>
      labelOf(
        {
          available: "Ready to use",
          depleted: "Used up",
          quarantined: "On hold",
          expired: "Expired",
        },
        status,
      ),
    movementReason: (reason: string): string =>
      labelOf(
        {
          stock_count: "Stock count",
          correction: "Correction",
          receipt: "Delivery",
          production: "Production",
          waste: "Waste",
          damage: "Damage",
          sale: "Sale",
          preparation: "Preparation",
        },
        reason,
      ),
    reservationState: (state: ReservationState): string => spaced(state),
    archived: "Archived",
    productLinkMissing: "Product link missing",
    madeToOrder: "Made to order",
    trackingNotConfigured: "Stock tracking not configured",
    expiryNotTracked: "Expiry not tracked",
    expires: (date: string) => `Expires ${date}`,
    countStock: "Count stock",
    adjustStock: "Adjust stock",
    linkRecipe: "Link a recipe",
    requestProduction: "Request production",
    receiveSupplies: "Receive supplies",
    rowActions: {
      edit: "Edit",
      archive: "Archive",
      restore: "Restore",
      delete: "Delete",
    },
    columns: {
      product: "Product",
      item: "Item",
      price: "Price",
      unitMargin: "Unit margin",
      location: "Location",
      onHand: "On hand",
      reserved: "Reserved",
      allocated: "Allocated",
      available: "Available",
      status: "Status",
    },
    page: {
      loading: "Loading stock balances…",
      failedTitle: "Inventory couldn’t be loaded",
      failedDetail: "Your commerce connection may be unavailable.",
      products: "Products",
      stockLevels: "Stock levels",
      searchProducts: "Search products",
      searchInventory: "Search inventory",
      searchProductsPlaceholder: "Search products…",
      searchSuppliesPlaceholder: "Search ingredients and supplies…",
      filterByLocation: "Filter by location",
      filterByCategory: "Filter by category",
      allLocations: "All locations",
      showStockAs: "Show stock as",
      stockFilters: "Stock filters",
      allProducts: "All products",
      allStock: "All stock",
      shortages: "Shortages",
      needsReplenishment: "Needs replenishment",
      availabilityUnknown: "Availability unknown",
      expiringSoon: "Expiring within 7 days",
      productsTable: "Products & availability",
      noArchived: "No archived products",
      noMatching: "No matching stock",
      noInventory: "No inventory recorded",
      noArchivedDetail:
        "A product that you archive appears here until you restore it.",
      noMatchingDetail: "Try another search, location, or stock filter.",
      noInventoryDetail:
        "Inventory from your connected commerce system will appear here.",
    },
    drawer: {
      availableToSell: "Available to sell",
      availableToUse: "Available to use",
      notCountedYet: "Not counted yet",
      notReported: "Not reported",
      reorderPoint: "Reorder point",
      targetStock: "Target stock",
      notConfigured: "Not configured",
      linkMissing:
        "Product link missing. Link this item in the product's stock configuration.",
      lotsAndExpiry: "Lots & expiry",
      noLots: "No lots recorded for this location.",
      recentMovements: "Recent movements",
      noMovements: "No movements recorded.",
      reservations: "Reservations",
      noReservations: "No active reservations.",
      openOrder: "Open order",
      openProduct: "Open product details",
      openProductionRequests: "Open production requests",
      openPurchasing: "Open purchasing",
      openCosts: "Open price and costs",
      footnote:
        "Stock changes are recorded in your connected inventory system. Those balances appear here.",
    },
    purchases: {
      title: "Incoming purchases",
      loading: "Loading purchasing…",
      unavailable: "Purchasing data is unavailable.",
      openSetup: "Open purchasing setup",
      none: "No open purchase requests for this item and location.",
      receivedOf: (received: string, required: string) =>
        `${received} received of ${required} requested`,
      end: ".",
    },
    timeline: {
      sections: {
        expired: "Expired",
        late: "Late deliveries",
        expires: "Expires",
        arrives: "Arrives",
      },
      letters: { expires: "E", arrives: "A" },
      lotLeft: (expired: boolean, remaining: string) =>
        `${expired ? "Expired" : "Expires"} · ${remaining} left`,
      openItem: "Open item",
      wasDue: "Was due",
      dueToArrive: "Due to arrive",
      expireCount: (count: React.ReactNode, total: number): React.ReactNode => (
        <>
          {count} {total === 1 ? "expires" : "expire"}
        </>
      ),
      arriveCount: (count: React.ReactNode, total: number): React.ReactNode => (
        <>
          {count} {total === 1 ? "arrives" : "arrive"}
        </>
      ),
      lateCount: (count: React.ReactNode): React.ReactNode => <>{count} late</>,
      earlierCount: (count: React.ReactNode): React.ReactNode => (
        <>{count} overdue from earlier</>
      ),
      undatedCount: (count: React.ReactNode): React.ReactNode => (
        <>{count} with no delivery date</>
      ),
      truncated:
        "There are more open purchases than one view shows, so some deliveries are not on this timeline.",
      emptyTitle: (period: string) => `Nothing expires or arrives ${period}`,
      emptyDetail:
        "A lot with an expiry date and a purchase with a delivery date show here.",
      label: "Lots that expire and purchases that arrive",
      needsPerson: "Needs a person",
      loading: "Loading the deliveries",
      failed: "The deliveries could not be read.",
      purchasingUnavailable:
        "Purchasing data is unavailable, so this timeline shows only lots.",
    },
    dialog: {
      unsaved:
        "You have unsaved changes. Keep editing or discard the changes below.",
      loadingStock: "Loading current stock…",
      currentStock: "Current stock",
      refreshStock: "Refresh stock and review",
      refreshingStock: "Refreshing stock…",
    },
    receipt: {
      notRecorded: "The delivery could not be recorded.",
      /** No answer came, or an answer that says nothing about the delivery. */
      unknownOutcome:
        "No answer came, so the delivery is not confirmed. Press Record delivery again. Pantry records it one time only.",
      lotCodeUsed:
        "Another delivery already has this lot code. Leave the field empty, or add a letter to the code.",
      recorded: "Delivery recorded. Stock has been updated.",
      quantityReceived: "Quantity received",
      slipNumber: "Delivery slip number (optional)",
      footnote:
        "* Required. Check the amount: record only what arrived. With a slip number, Pantry refuses the same delivery a second time.",
      recordDelivery: "Record delivery",
      /** Without a code, the lot takes the number that the field shows. */
      lotCode: "Lot code (optional)",
      expiry: (required: boolean) =>
        `Expiry date${required ? " *" : " (optional)"}`,
      enterExpiry: "Enter the lot expiry.",
      purchasesUnavailable:
        "Purchase requests could not be loaded. This delivery will be recorded without a purchase link.",
      purchaseRequest: "Purchase request",
      unlinked: "No purchase request",
      /** A supplier, and the amount that has not arrived yet. */
      purchase: (supplier: string, left: string) =>
        `${supplier} · ${left} to come`,
      refreshPurchases:
        "Refresh purchase requests before receiving this delivery.",
    },
    reconciliation: {
      onHandMissing:
        "On-hand stock has not been reported. Configure an accounted stock position before recording a count.",
      previousUnknown:
        "A previous stock update has an unknown outcome. Check it before making another change.",
      unknownOutcome:
        "The stock update has an unknown outcome. Check the update to recover its result.",
      notConfirmed: "The stock update could not be confirmed.",
      notSettled:
        "The stock update could not be settled. Check it before making another change.",
      updated: "Stock updated.",
      lot: "Lot *",
      change: "Change *",
      observedQuantity: "Amount you counted",
      quantityToChange: "Quantity to change",
      reason: "Reason *",
      explanation: "Explanation *",
      countNote: "Note (optional)",
      /** What the record says of a count with no note. */
      countExplanation: "Stock count",
      footnote:
        "* Required. A count below the reserved amount is refused: resolve that shortage first.",
      checkUpdate: "Check stock update",
      recordCount: "Record count",
      saveAdjustment: "Save adjustment",
      directions: { decrease: "Remove stock", increase: "Add stock" },
      reasons: { correction: "Correction", waste: "Waste", damage: "Damage" },
      explain: "Explain the stock change.",
      selectReason: "Select the stock adjustment reason.",
      selectLot: "Select a recorded lot.",
      enterQuantity: "Enter a quantity to review the change.",
      current: "Current",
      changeAmount: "Change",
      afterSaving: "After saving",
      enterSupported: "Enter a supported quantity to review the change.",
      failed: "Stock could not be changed. Refresh the balance and try again.",
      notRestored:
        "The pending stock update could not be restored. Keep this tab open and contact support.",
      invalid:
        "The pending stock update is invalid. Keep this tab open and contact support.",
      mismatch: "The pending stock update does not match this operation.",
      notStored:
        "This browser could not save the stock update for recovery. Enable tab storage before submitting.",
    },
    production: {
      awaiting:
        "A production request is awaiting confirmation. Check its result before creating another request.",
      unsaved: "You have unsaved changes. Keep editing or discard them below.",
      linkRecipeFirst: "Link a recipe that produces this stock item.",
      setUpFirst: "Set up production requests before submitting.",
      checking: "Checking the production request…",
      receiptMismatch: "The production receipt does not match this request.",
      loading: "Loading recipes and ingredient availability…",
      savedInTab:
        "The submitted request is saved in this tab. Checking it reuses the same request and quantity.",
      checkingShort: "Checking…",
      checkResult: "Check request result",
      requested:
        "Production requested. Stock will increase when a confirmed batch is recorded.",
      openKitchenRequests: "Open Kitchen requests",
      productionItem: "Production item",
      finishedProduct: "Finished product",
      recipeYield: "Recipe yield",
      enableRequests: "Enable production requests",
      setUpOnce: "Set up once for this workspace.",
      adminCanEnable:
        "An administrator can enable requests for this workspace.",
      setUpRequests: "Set up requests",
      notLoadedRefresh:
        "Production requests could not be loaded. Refresh before submitting.",
      chooseStocked:
        "Choose a stocked recipe to create a linked recipe for this item. Its recorded ingredients and batch yield are retained.",
      noCompatible:
        "No compatible stocked recipes are available. Create a recipe in Kitchen → Recipes.",
      recipeToLink: "Recipe to link",
      recipe: "Recipe *",
      quantityToProduce: "Quantity to produce",
      neededBy: "Needed by *",
      ingredientsCaption: "Ingredients for this request",
      ingredient: "Ingredient",
      needed: "Needed",
      footnote:
        "* Required. This creates demand for Kitchen. Stock increases after a confirmed batch; shortages must be resolved before baking.",
      refreshAndReview: "Refresh and review",
      linkRecipe: "Link recipe",
      createRequest: "Create request",
      unknown: "Unknown",
      short: "Short",
      checkStock: "Check stock",
      recipeRevision: (name: string, revision: number) =>
        `${name} · revision ${revision}`,
      made: (quantity: string) => `${quantity} made`,
      failed: "Production could not be updated.",
      chooseDate: "Choose the date the batch is needed.",
      notRestored:
        "The pending production update could not be restored. Keep this tab open and contact support.",
      mismatch: "The pending production update does not match this item.",
      notStored:
        "This browser could not save the production update for recovery. Enable tab storage before submitting.",
      receiptUnavailable: "The production receipt is unavailable.",
    },
    requests: {
      unavailable: "Production requests are unavailable.",
      changedWhileLoading: "Requests changed while loading.",
      requestChanged:
        "This request changed. Refresh requests before continuing.",
      notReloaded: "The updated request could not be loaded.",
      acceptedThen: (message: string) => `The update was accepted. ${message}`,
      needed: (date: string) => `Needed ${date}`,
      stockOf: (name: string) => `Stock of ${name}`,
      stock: "Stock",
      accept: "Accept request",
      markScheduled: "Mark scheduled",
      loading: "Loading production requests…",
      plans: "Production plans",
      planFor: (name: string) => `Plan for ${name}`,
      thisLocation: "this location",
      notSetUp: "Production requests have not been set up.",
      setUp: "Set up production requests",
      notLoaded: "Production requests could not be loaded.",
      needCorrection: "Some stored requests need correction:",
      empty: "No production requests",
      emptyDetail: "A request to make a product shows here.",
      changed: "Requests changed. Refresh requests to continue loading.",
      refresh: "Refresh requests",
      retryRefresh: "Retry refresh",
      retryMore: "Retry loading more",
      loadingMore: "Loading requests…",
      loadMore: "Load more requests",
      refreshing: "Refreshing requests…",
      checkUpdate: "Check update result",
      reloadAccepted: "Reload accepted request",
      status: {
        requested: "Needs acceptance",
        accepted: "Accepted",
        scheduled: "Scheduled",
      } satisfies Readonly<Record<RequestStatus, string>>,
    },
  },
  ja: {
    views: { list: "一覧", timeline: "タイムライン" },
    categories: {
      all: "すべてのカテゴリー",
      ingredient: "材料",
      packaging: "包材",
      operating_supply: "消耗品",
    },
    category: (category) =>
      labelOf(
        {
          ingredient: "材料",
          packaging: "包材",
          operating_supply: "消耗品",
          finished_good: "完成品",
        },
        category,
      ),
    status: {
      uncounted: "未計数",
      out: "品切れ",
      low: "残りわずか",
      healthy: "在庫あり",
      unconfigured: "在庫あり",
    },
    lotCode: (code) => `ロット ${code}`,
    lotStatus: (status) =>
      labelOf(
        {
          available: "利用可能",
          depleted: "使い切り",
          quarantined: "保留中",
          expired: "期限切れ",
        },
        status,
      ),
    movementReason: (reason) =>
      labelOf(
        {
          stock_count: "棚卸し",
          correction: "修正",
          receipt: "入荷",
          production: "製造",
          waste: "廃棄",
          damage: "破損",
          sale: "販売",
          preparation: "仕込み",
        },
        reason,
      ),
    reservationState: (state) =>
      labelOf({ held: "確保中", allocated_to_order: "注文に引当済み" }, state),
    archived: "アーカイブ済み",
    productLinkMissing: "商品のリンクなし",
    madeToOrder: "受注生産",
    trackingNotConfigured: "在庫管理が未設定",
    expiryNotTracked: "期限の記録なし",
    expires: (date) => `期限 ${date}`,
    countStock: "在庫を数える",
    adjustStock: "在庫を調整",
    linkRecipe: "レシピをリンク",
    requestProduction: "製造を依頼",
    receiveSupplies: "入荷を記録",
    rowActions: {
      edit: "編集",
      archive: "アーカイブ",
      restore: "復元",
      delete: "削除",
    },
    columns: {
      product: "商品",
      item: "品目",
      price: "価格",
      unitMargin: "1個あたりの利益",
      location: "場所",
      onHand: "現在庫",
      reserved: "取り置き",
      allocated: "引当済み",
      available: "利用可能",
      status: "状態",
    },
    page: {
      loading: "在庫数を読み込み中…",
      failedTitle: "在庫を読み込めませんでした",
      failedDetail: "販売システムとの接続を利用できない可能性があります。",
      products: "商品",
      stockLevels: "在庫数",
      searchProducts: "商品を検索",
      searchInventory: "在庫を検索",
      searchProductsPlaceholder: "商品を検索…",
      searchSuppliesPlaceholder: "材料と備品を検索…",
      filterByLocation: "場所で絞り込む",
      filterByCategory: "カテゴリーで絞り込む",
      allLocations: "すべての場所",
      showStockAs: "在庫の表示",
      stockFilters: "在庫の絞り込み",
      allProducts: "すべての商品",
      allStock: "すべての在庫",
      shortages: "不足",
      needsReplenishment: "補充が必要",
      availabilityUnknown: "在庫数が不明",
      expiringSoon: "7日以内に期限切れ",
      productsTable: "商品と在庫状況",
      noArchived: "アーカイブ済みの商品はありません",
      noMatching: "一致する在庫はありません",
      noInventory: "在庫の記録はありません",
      noArchivedDetail:
        "アーカイブした商品は、復元するまでここに表示されます。",
      noMatchingDetail: "検索語、場所、在庫の絞り込みを変えてお試しください。",
      noInventoryDetail: "接続した販売システムの在庫がここに表示されます。",
    },
    drawer: {
      availableToSell: "販売可能",
      availableToUse: "使用可能",
      notCountedYet: "まだ数えていません",
      notReported: "未報告",
      reorderPoint: "発注点",
      targetStock: "目標在庫",
      notConfigured: "未設定",
      linkMissing:
        "商品のリンクがありません。商品の在庫設定で、この品目をリンクしてください。",
      lotsAndExpiry: "ロットと期限",
      noLots: "この場所のロットの記録はありません。",
      recentMovements: "最近の入出庫",
      noMovements: "入出庫の記録はありません。",
      reservations: "取り置き",
      noReservations: "有効な取り置きはありません。",
      openOrder: "注文を開く",
      openProduct: "商品の詳細を開く",
      openProductionRequests: "製造依頼を開く",
      openPurchasing: "仕入れを開く",
      openCosts: "価格と原価を開く",
      footnote:
        "在庫の変動は、接続した在庫システムに記録されます。その在庫数がここに表示されます。",
    },
    purchases: {
      title: "入荷予定の仕入れ",
      loading: "仕入れを読み込み中…",
      unavailable: "仕入れのデータを利用できません。",
      openSetup: "仕入れの設定を開く",
      none: "この品目と場所の未完了の発注依頼はありません。",
      receivedOf: (received, required) =>
        `依頼 ${required} のうち ${received} 入荷済み`,
      end: "。",
    },
    timeline: {
      sections: {
        expired: "期限切れ",
        late: "遅れている入荷",
        expires: "期限",
        arrives: "入荷",
      },
      letters: { expires: "期", arrives: "入" },
      lotLeft: (expired, remaining) =>
        `${expired ? "期限切れ" : "期限"} · 残り ${remaining}`,
      openItem: "品目を開く",
      wasDue: "入荷予定日を過ぎています",
      dueToArrive: "入荷予定",
      expireCount: (count) => <>期限 {count}件</>,
      arriveCount: (count) => <>入荷 {count}件</>,
      lateCount: (count) => <>遅れ {count}件</>,
      earlierCount: (count) => <>以前からの遅れ {count}件</>,
      undatedCount: (count) => <>入荷日が未定 {count}件</>,
      truncated:
        "未完了の仕入れが1画面に表示できる数を超えているため、一部の入荷はこのタイムラインに表示されません。",
      emptyTitle: (period) =>
        `${period}は、期限を迎えるロットも入荷もありません`,
      emptyDetail:
        "期限のあるロットと、入荷日のある仕入れがここに表示されます。",
      label: "期限を迎えるロットと入荷する仕入れ",
      needsPerson: "対応が必要",
      loading: "入荷予定を読み込み中",
      failed: "入荷予定を読み込めませんでした。",
      purchasingUnavailable:
        "仕入れのデータを利用できないため、このタイムラインにはロットだけを表示しています。",
    },
    dialog: {
      unsaved:
        "保存していない変更があります。編集を続けるか、下のボタンで変更を破棄してください。",
      loadingStock: "現在の在庫を読み込み中…",
      currentStock: "現在の在庫",
      refreshStock: "在庫を更新して確認",
      refreshingStock: "在庫を更新中…",
    },
    receipt: {
      notRecorded: "入荷を記録できませんでした。",
      unknownOutcome:
        "応答がないため、入荷の記録を確認できません。もう一度「入荷を記録」を押してください。二重に記録されることはありません。",
      lotCodeUsed:
        "このロット番号は別の入荷で使われています。空欄にするか、番号に文字を加えてください。",
      recorded: "入荷を記録し、在庫を更新しました。",
      quantityReceived: "入荷数",
      slipNumber: "納品書の番号（任意）",
      footnote:
        "* 必須。数量を確かめ、届いた分だけを記録してください。納品書の番号を入力すると、同じ入荷の二重記録を防げます。",
      recordDelivery: "入荷を記録",
      lotCode: "ロット番号（任意）",
      expiry: (required) => `期限${required ? " *" : "（任意）"}`,
      enterExpiry: "ロットの期限を入力してください。",
      purchasesUnavailable:
        "発注依頼を読み込めませんでした。この入荷は発注依頼にリンクせずに記録します。",
      purchaseRequest: "発注依頼",
      unlinked: "発注依頼なし",
      purchase: (supplier, left) => `${supplier} · 未入荷 ${left}`,
      refreshPurchases: "この入荷を記録する前に、発注依頼を更新してください。",
    },
    reconciliation: {
      onHandMissing:
        "現在庫が報告されていません。数を記録する前に、在庫を管理する場所を設定してください。",
      previousUnknown:
        "前回の在庫の更新は結果が不明です。次の変更の前に確認してください。",
      unknownOutcome:
        "在庫の更新は結果が不明です。更新を確認して、結果を取得してください。",
      notConfirmed: "在庫の更新を確定できませんでした。",
      notSettled:
        "在庫の更新が完了しませんでした。次の変更の前に確認してください。",
      updated: "在庫を更新しました。",
      lot: "ロット *",
      change: "増減 *",
      observedQuantity: "実際に数えた数量",
      quantityToChange: "増減する数量",
      reason: "理由 *",
      explanation: "説明 *",
      countNote: "メモ（任意）",
      countExplanation: "棚卸し",
      footnote:
        "* 必須。取り置きの数を下回る数は記録できません。先に不足を解消してください。",
      checkUpdate: "在庫の更新を確認",
      recordCount: "数を記録",
      saveAdjustment: "調整を保存",
      directions: { decrease: "在庫を減らす", increase: "在庫を増やす" },
      reasons: { correction: "修正", waste: "廃棄", damage: "破損" },
      explain: "在庫を変更する理由を説明してください。",
      selectReason: "在庫を調整する理由を選んでください。",
      selectLot: "記録済みのロットを選んでください。",
      enterQuantity: "数量を入力すると、変更を確認できます。",
      current: "現在",
      changeAmount: "増減",
      afterSaving: "保存後",
      enterSupported: "使える形式で数量を入力すると、変更を確認できます。",
      failed:
        "在庫を変更できませんでした。在庫数を更新して、もう一度お試しください。",
      notRestored:
        "保留中の在庫の更新を復元できませんでした。このタブを開いたまま、サポートにお問い合わせください。",
      invalid:
        "保留中の在庫の更新が無効です。このタブを開いたまま、サポートにお問い合わせください。",
      mismatch: "保留中の在庫の更新が、この操作と一致しません。",
      notStored:
        "このブラウザーでは、復元用に在庫の更新を保存できませんでした。送信する前に、タブのストレージを有効にしてください。",
    },
    production: {
      awaiting:
        "製造依頼の確定を待っています。別の依頼を作る前に、結果を確認してください。",
      unsaved:
        "保存していない変更があります。編集を続けるか、下のボタンで破棄してください。",
      linkRecipeFirst: "この在庫品目を作るレシピをリンクしてください。",
      setUpFirst: "送信する前に、製造依頼を設定してください。",
      checking: "製造依頼を確認中…",
      receiptMismatch: "製造の受付結果が、この依頼と一致しません。",
      loading: "レシピと材料の在庫を読み込み中…",
      savedInTab:
        "送信した依頼はこのタブに保存されています。確認すると、同じ依頼と数量をもう一度使います。",
      checkingShort: "確認中…",
      checkResult: "依頼の結果を確認",
      requested:
        "製造を依頼しました。確定したバッチが記録されると、在庫が増えます。",
      openKitchenRequests: "Kitchen の依頼を開く",
      productionItem: "製造する品目",
      finishedProduct: "完成品",
      recipeYield: "レシピの出来高",
      enableRequests: "製造依頼を有効にする",
      setUpOnce: "このワークスペースで一度だけ設定します。",
      adminCanEnable: "管理者が、このワークスペースの依頼を有効にできます。",
      setUpRequests: "依頼を設定",
      notLoadedRefresh:
        "製造依頼を読み込めませんでした。送信する前に更新してください。",
      chooseStocked:
        "在庫を使うレシピを選ぶと、この品目にリンクしたレシピを作ります。記録した材料とバッチの出来高はそのまま残ります。",
      noCompatible:
        "使える在庫レシピがありません。Kitchen → レシピ でレシピを作ってください。",
      recipeToLink: "リンクするレシピ",
      recipe: "レシピ *",
      quantityToProduce: "製造する数量",
      neededBy: "必要な日 *",
      ingredientsCaption: "この依頼の材料",
      ingredient: "材料",
      needed: "必要量",
      footnote:
        "* 必須。Kitchen への製造の需要を作ります。在庫は、バッチが確定した後に増えます。不足は焼成の前に解消してください。",
      refreshAndReview: "更新して確認",
      linkRecipe: "レシピをリンク",
      createRequest: "依頼を作成",
      unknown: "不明",
      short: "不足",
      checkStock: "在庫を確認",
      recipeRevision: (name, revision) => `${name} · リビジョン ${revision}`,
      made: (quantity) => `${quantity}製造済み`,
      failed: "製造を更新できませんでした。",
      chooseDate: "バッチが必要な日を選んでください。",
      notRestored:
        "保留中の製造の更新を復元できませんでした。このタブを開いたまま、サポートにお問い合わせください。",
      mismatch: "保留中の製造の更新が、この品目と一致しません。",
      notStored:
        "このブラウザーでは、復元用に製造の更新を保存できませんでした。送信する前に、タブのストレージを有効にしてください。",
      receiptUnavailable: "製造の受付結果を確認できません。",
    },
    requests: {
      unavailable: "製造依頼を利用できません。",
      changedWhileLoading: "読み込み中に依頼が変更されました。",
      requestChanged:
        "この依頼は変更されました。続ける前に依頼を更新してください。",
      notReloaded: "更新した依頼を読み込めませんでした。",
      acceptedThen: (message) => `更新は受け付けられました。${message}`,
      needed: (date) => `${date}までに必要`,
      stockOf: (name) => `${name}の在庫`,
      stock: "在庫",
      accept: "依頼を受け付ける",
      markScheduled: "計画済みにする",
      loading: "製造依頼を読み込み中…",
      plans: "製造計画",
      planFor: (name) => `${name}の計画`,
      thisLocation: "この場所",
      notSetUp: "製造依頼はまだ設定されていません。",
      setUp: "製造依頼を設定",
      notLoaded: "製造依頼を読み込めませんでした。",
      needCorrection: "保存済みの依頼の一部に修正が必要です：",
      empty: "製造依頼はありません",
      emptyDetail: "商品を作る依頼がここに表示されます。",
      changed:
        "依頼が変更されました。続けて読み込むには、依頼を更新してください。",
      refresh: "依頼を更新",
      retryRefresh: "更新を再試行",
      retryMore: "続きの読み込みを再試行",
      loadingMore: "依頼を読み込み中…",
      loadMore: "さらに依頼を読み込む",
      refreshing: "依頼を更新中…",
      checkUpdate: "更新の結果を確認",
      reloadAccepted: "受け付けた依頼を再読み込み",
      status: {
        requested: "受付待ち",
        accepted: "受付済み",
        scheduled: "計画済み",
      },
    },
  },
});

export type StockText = (typeof STOCK_MESSAGES)["en"];
