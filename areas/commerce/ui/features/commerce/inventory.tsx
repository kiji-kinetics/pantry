import type { SurfaceRecord } from "@kiji-kinetics/control-api";
import {
  namedFilter,
  SurfacePlaceMark,
} from "@kiji-kinetics/ui/features/surface-observation";
import { Select } from "@kiji-kinetics/ui/select";
import {
  calculateBakeryCostsAndMargins,
  parseCostsOverview,
  type CalculatedProductMargin,
} from "@kiji-kinetics/kitchen-control-api";
import {
  parseInventory,
  type ArchivedProduct,
  type InventoryData,
  type StockStatus,
  type StockRow,
  type StockLot,
} from "@kiji-kinetics/commerce-contracts";
import React from "react";
import { Link } from "react-router";
import { readCommerceCosts, readInventory } from "./requests";
import { Package, Search } from "lucide-react";
import {
  CrmIdentity,
  CrmTable,
  CrmTag,
  Button,
  DetailLinks,
  SideDrawer,
  ViewSwitch,
  type CrmColumn,
  type DetailLink,
  type CrmRowAction,
} from "@kiji-kinetics/ui/index";
import { assertNever } from "@kiji-kinetics/std";
import {
  formatAbsoluteTime,
  formatMoneyMinor,
} from "@kiji-kinetics/ui/formatting";
import "./inventory.css";
import { FilterCount } from "./filter-bar";
import {
  needsReorder,
  REORDER_FILTER,
  STOCK_FILTER,
} from "@kiji-kinetics/area-commerce-contract/ui/features/commerce/stock-status";
import { InventoryProductionForm } from "./inventory-production";
import { InventoryReconciliationForm } from "./inventory-reconciliation";
import { InventoryReceiptForm } from "./inventory-receipt";
import { InventoryPurchases } from "./inventory-purchases";
import { StockTimeline } from "./stock-timeline";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { portalLanguage, portalLocale } from "@kiji-kinetics/ui/language-state";
import { COMMERCE_MESSAGES } from "./commerce-messages";
import { STOCK_MESSAGES, type StockText } from "./stock-messages";

import {
  ProductActionDialog,
  type ProductAction,
  type ProductRecord,
} from "./product-actions";

function stockViews(text: StockText) {
  return [
    { view: "list", name: text.views.list },
    { view: "timeline", name: text.views.timeline },
  ] as const;
}
function stockCategories(text: StockText) {
  return [
    { value: "", label: text.categories.all },
    { value: "ingredient", label: text.categories.ingredient },
    { value: "packaging", label: text.categories.packaging },
    { value: "operating_supply", label: text.categories.operating_supply },
  ];
}
/** The open stock row, by the id that the commerce tools use. */
function stockRecord(row: StockRow): SurfaceRecord {
  return row.kind === "product"
    ? { kind: "product", id: row.product.productId, label: row.name }
    : { kind: "inventory_item", id: row.inventoryItemId, label: row.name };
}
function stockText(): StockText {
  return STOCK_MESSAGES[portalLanguage()];
}
/** A quantity of the stock read, with its unit in the person's language. */
function stockAmount(text: string): string {
  return COMMERCE_MESSAGES[portalLanguage()].stockQuantity(text);
}
import type { CommerceMutationTransport } from "@kiji-kinetics/area-commerce-contract/ui/features/commerce/entity-plane/api";

type LoadState =
  | { kind: "loading" }
  | { kind: "failed" }
  | {
      kind: "ready";
      data: InventoryData;
      marginsByProductId: ReadonlyMap<string, CalculatedProductMargin>;
    };
/** The filters above each list, first the one that shows every row. */
const FILTERS = {
  products: ["all", REORDER_FILTER, "uncounted", "archived"],
  supplies: ["all", REORDER_FILTER, "uncounted", "expiring"],
} as const;
type Filter = (typeof FILTERS)["products" | "supplies"][number];
type Props = Readonly<{
  userId: string;
  organisationId: string;
  suppliersHref: string;
  productionHref: string;
  productsHref: string;
  costsHref?: string;
  ordersHref: string;
  view: "supplies" | "products";
  canReceive: boolean;
  canManage: boolean;
  mutate: CommerceMutationTransport;
}>;
type State = {
  load: LoadState;
  search: string;
  location: string;
  category: string;
  filter: Filter;
  selected: string | null;
  display: "list" | "timeline";
  /** The form that the drawer shows in place of the item. */
  operation: Readonly<{ kind: StockOperation; positionId: string }> | null;
  productAction: Readonly<{
    action: ProductAction;
    product: ProductRecord;
  }> | null;
};
type StockOperation = "receipt" | "count" | "adjustment" | "production";
/** A form asks before it loses changes, so the drawer closes it by its own way. */
type StockForm = Readonly<{ close: () => void }>;
type InventoryTableRow =
  | Readonly<{ kind: "tracked"; stock: StockRow; product?: never }>
  | Readonly<{
      kind: "untracked";
      product: InventoryData["untrackedProducts"][number];
      stock?: never;
    }>
  | Readonly<{ kind: "archived"; product: ArchivedProduct; stock?: never }>;
type StockQuantity = "onHand" | "allocated" | "available";

function belongsToView(view: Props["view"], row: StockRow): boolean {
  return view === "products" ? row.kind !== "supply" : row.kind === "supply";
}
function renderStockLot(text: StockText, lot: StockLot) {
  return (
    <li key={lot.id}>
      <strong>{stockAmount(lot.remaining)}</strong>
      <span>{text.lotCode(lot.code)}</span>
      <small>
        {/* A lot that a person can use needs no word for it. */}
        {lot.status === "available" ? null : `${text.lotStatus(lot.status)} · `}
        {lot.expiresAt === null
          ? text.expiryNotTracked
          : text.expires(stockDate(lot.expiresAt))}
      </small>
    </li>
  );
}
/** "3 Jan 2027" in the Portal's language. */
function stockDate(value: string): string {
  return new Date(value).toLocaleDateString(portalLocale(), {
    dateStyle: "medium",
  });
}
function matchesUntracked(
  search: string,
  product: InventoryData["untrackedProducts"][number],
): boolean {
  return product.name.toLowerCase().includes(search.toLowerCase());
}
function availabilityUnknown(
  product: InventoryData["untrackedProducts"][number],
): boolean {
  return !product.madeToOrder;
}
function trackedTableRow(stock: StockRow): InventoryTableRow {
  return { kind: "tracked", stock };
}
function untrackedTableRow(
  product: InventoryData["untrackedProducts"][number],
): InventoryTableRow {
  return { kind: "untracked", product };
}
function archivedTableRow(product: ArchivedProduct): InventoryTableRow {
  return { kind: "archived", product };
}
function matchesArchived(search: string, product: ArchivedProduct): boolean {
  return product.title.toLowerCase().includes(search.toLowerCase());
}
function inventoryRowId(row: InventoryTableRow): string {
  switch (row.kind) {
    case "tracked":
      return `stock-${row.stock.id}`;
    case "untracked":
      return `catalogue-${row.product.variantId}`;
    case "archived":
      return `archived-${row.product.productId}`;
    default:
      return assertNever(row);
  }
}
function inventoryRowName(row: InventoryTableRow): string {
  switch (row.kind) {
    case "tracked":
      return row.stock.name;
    case "untracked":
      return row.product.name;
    case "archived":
      return row.product.title;
    default:
      return assertNever(row);
  }
}
/** The product behind a row; a supply or an unlinked item has none. */
function productRecord(row: InventoryTableRow): ProductRecord | null {
  if (row.kind === "archived")
    return {
      productId: row.product.productId,
      title: row.product.title,
      revision: row.product.revision,
      status: "archived",
      deleteBlock: row.product.deleteBlock,
      sale: null,
    };
  const link = row.kind === "tracked" ? row.stock.product : row.product;
  if (link === null) return null;
  return {
    productId: link.productId,
    title: link.productTitle,
    revision: link.productRevision,
    status: "active",
    deleteBlock: link.deleteBlock,
    sale: {
      description: link.description,
      variantId: link.variantId,
      variantTitle: link.variantTitle,
      variantRevision: link.variantRevision,
      offerId: link.offerId,
      offerRevision: link.offerRevision,
      price: link.price,
    },
  };
}
function canEditProduct(row: InventoryTableRow): boolean {
  return productRecord(row)?.sale != null;
}
function isProductRow(row: InventoryTableRow): boolean {
  return productRecord(row) !== null;
}
function isArchivedRow(row: InventoryTableRow): boolean {
  return row.kind === "archived";
}
function inventoryRowLocation(row: InventoryTableRow): string | null {
  return row.kind === "tracked" ? row.stock.location : null;
}
function renderInventoryLocation(row: InventoryTableRow): React.ReactNode {
  return inventoryRowLocation(row) ?? "—";
}
function renderInventoryQuantity(
  quantity: StockQuantity,
  row: InventoryTableRow,
): React.ReactNode {
  const value = row.kind === "tracked" ? row.stock[quantity] : null;
  return value === null ? "—" : stockAmount(value);
}
function inventoryStatusLabel(row: InventoryTableRow): string {
  const text = stockText();
  if (row.kind === "archived") return text.archived;
  return row.kind === "tracked"
    ? row.stock.kind === "unlinked_product"
      ? text.productLinkMissing
      : text.status[row.stock.status]
    : row.product.madeToOrder
      ? text.madeToOrder
      : text.trackingNotConfigured;
}
function renderInventoryRowIcon(row: InventoryTableRow): React.ReactNode {
  const image =
    row.kind === "tracked" ? row.stock.product?.image : row.product.image;
  return image === undefined || image === null ? (
    <Package size={16} />
  ) : (
    <img src={image.url} alt="" loading="lazy" />
  );
}
function renderInventoryPrice(row: InventoryTableRow): React.ReactNode {
  if (row.kind === "archived") return "—";
  const price =
    row.kind === "tracked" ? row.stock.product?.price : row.product.price;
  return price === undefined
    ? "—"
    : formatMoneyMinor(price.amountMinor, price.currency);
}
function renderInventoryStatus(row: InventoryTableRow): React.ReactNode {
  const tone =
    row.kind === "tracked" ? stockStatusTone(row.stock.status) : "neutral";
  return <CrmTag tone={tone}>{inventoryStatusLabel(row)}</CrmTag>;
}
function stockStatusTone(
  status: StockStatus,
): "neutral" | "positive" | "warning" | "negative" {
  switch (status) {
    case "healthy":
      return "positive";
    case "low":
      return "warning";
    case "out":
      return "negative";
    case "uncounted":
    case "unconfigured":
      return "neutral";
    default:
      return assertNever(status);
  }
}
function renderInventoryProductName(
  base: string,
  productId: string,
  identity: React.ReactNode,
): React.ReactNode {
  return (
    <Link to={`${base}/${encodeURIComponent(productId)}`}>{identity}</Link>
  );
}
function inventoryQuantityColumn(
  id: StockQuantity,
  label: string,
): CrmColumn<InventoryTableRow> {
  return {
    id,
    label,
    width: 124,
    align: "end",
    kind: "display",
    render: renderInventoryQuantity.bind(null, id),
  };
}
function needsCount(row: StockRow): boolean {
  return row.status === "uncounted";
}
function locationItems(text: StockText, rows: readonly StockRow[]) {
  const locations = new Map<string, string>();
  for (const row of rows)
    if (row.locationId !== null) locations.set(row.locationId, row.location);
  const items = [{ value: "", label: text.page.allLocations }];
  for (const [id, name] of locations) items.push({ value: id, label: name });
  return items;
}
function stockSelectItem(item: Readonly<{ value: string; label: string }>) {
  return (
    <Select.Item key={item.value} value={item.value}>
      {item.label}
    </Select.Item>
  );
}
function matches(state: State, row: StockRow): boolean {
  return (
    state.filter !== "archived" &&
    (state.location === "" || row.locationId === state.location) &&
    (state.filter === "all" ||
      (state.filter === "reorder"
        ? needsReorder(row)
        : state.filter === "expiring"
          ? expiringSoon(row)
          : needsCount(row))) &&
    (state.category === "" || row.category === state.category) &&
    `${row.name} ${row.category}`
      .toLowerCase()
      .includes(state.search.toLowerCase())
  );
}

export class InventoryPage extends React.Component<Props, State> {
  state: State = {
    load: { kind: "loading" },
    search: "",
    location: "",
    category: "",
    filter: initialStockFilter(this.props.view),
    selected: null,
    display: "list",
    operation: null,
    productAction: null,
  };
  private controller: AbortController | null = null;
  private readonly drawer = React.createRef<HTMLDialogElement>();
  private form: StockForm | null = null;
  private readonly holdForm = (form: StockForm | null): void => {
    this.form = form;
  };
  componentDidMount() {
    void this.load();
  }
  componentDidUpdate(previous: Props) {
    if (previous.organisationId !== this.props.organisationId) {
      this.setState({ load: { kind: "loading" } });
      void this.load();
    }
    if (
      previous.organisationId !== this.props.organisationId ||
      previous.view !== this.props.view
    ) {
      this.setState({
        search: "",
        location: "",
        category: "",
        filter: "all",
        selected: null,
        display: "list",
        operation: null,
        productAction: null,
      });
    }
  }
  componentWillUnmount() {
    this.controller?.abort();
  }
  async load() {
    this.controller?.abort();
    const controller = new AbortController();
    this.controller = controller;
    try {
      const [inventory, costs] = await Promise.all([
        readInventory(this.props.organisationId),
        this.props.view === "products"
          ? readCommerceCosts(this.props.organisationId).catch(() => null)
          : Promise.resolve(null),
      ]);
      const data = parseInventory(inventory);
      const marginsByProductId = new Map<string, CalculatedProductMargin>();
      if (costs !== null) {
        try {
          const overview = parseCostsOverview(costs);
          const calculated = calculateBakeryCostsAndMargins({ overview });
          for (const item of calculated.products) {
            marginsByProductId.set(item.productId, item);
          }
        } catch {
          // Product margins remain optional if cost terms are unavailable.
        }
      }
      if (!controller.signal.aborted)
        this.setState({
          load: { kind: "ready", data, marginsByProductId },
          selected:
            this.state.selected ??
            initialStockSelection(data.rows, this.props.view),
        });
    } catch {
      if (!controller.signal.aborted)
        this.setState({ load: { kind: "failed" } });
    }
  }
  changeSearch(event: React.ChangeEvent<HTMLInputElement>) {
    this.setState({ search: event.target.value });
  }
  changeLocation(location: string | null) {
    if (location !== null) this.setState({ location });
  }
  changeCategory(category: string | null) {
    if (category !== null) this.setState({ category });
  }
  changeDisplay(display: State["display"]) {
    this.setState({ display });
  }
  changeFilter(filter: Filter) {
    this.setState({ filter });
  }
  select(id: string | null) {
    this.setState({ selected: id });
  }
  canOperate(row: StockRow): boolean {
    return this.props.canReceive && row.positionId !== null;
  }
  renderStockActions(row: StockRow): React.ReactNode {
    if (row.positionId === null) return null;
    const operations: readonly StockOperation[] =
      this.props.view === "products"
        ? ["count", "adjustment", "production"]
        : ["count", "receipt"];
    return operations.map(
      this.renderStockAction.bind(this, row, row.positionId),
    );
  }
  private renderStockAction(
    row: StockRow,
    positionId: string,
    kind: StockOperation,
  ): React.ReactNode {
    return (
      <Button
        key={kind}
        variant={kind === "receipt" ? "primary" : "secondary"}
        data-operation={kind}
        onClick={this.openOperation.bind(this, kind, positionId)}
      >
        {operationTitle(kind, row)}
      </Button>
    );
  }
  openOperation(kind: StockOperation, positionId: string) {
    this.setState({ operation: { kind, positionId } }, () => {
      // The button that had the focus is gone: read the new title, from the top.
      this.drawer.current?.scrollTo({ top: 0 });
      this.drawer.current?.focus({ preventScroll: true });
    });
  }
  closeOperation() {
    const closed = this.state.operation?.kind;
    this.setState({ operation: null }, () => {
      this.drawer.current
        ?.querySelector<HTMLElement>(`[data-operation="${closed}"]`)
        ?.focus();
    });
  }
  /** One step back: a form goes back to its item, and the item to the list. */
  closeDrawer() {
    if (this.form === null) this.select(null);
    else this.form.close();
  }
  private renderOperation(
    operation: NonNullable<State["operation"]>,
    selected: StockRow,
  ): React.ReactNode {
    const key = `${this.props.organisationId}:${operation.kind}:${operation.positionId}`;
    const shared = {
      ref: this.holdForm,
      userId: this.props.userId,
      organisationId: this.props.organisationId,
      positionId: operation.positionId,
      mutate: this.props.mutate,
      close: this.closeOperation.bind(this),
    };
    switch (operation.kind) {
      case "production":
        return (
          <InventoryProductionForm
            key={key}
            {...shared}
            canManage={this.props.canManage}
            requestsHref={`${this.props.productionHref}?inventoryItem=${encodeURIComponent(selected.inventoryItemId)}`}
            linked={this.received.bind(this)}
          />
        );
      case "receipt":
        return (
          <InventoryReceiptForm
            key={key}
            {...shared}
            received={this.received.bind(this)}
          />
        );
      case "count":
      case "adjustment":
        return (
          <InventoryReconciliationForm
            key={key}
            {...shared}
            kind={operation.kind}
            changed={this.received.bind(this)}
          />
        );
    }
  }
  openProductAction(action: ProductAction, row: InventoryTableRow) {
    const product = productRecord(row);
    if (product !== null) this.setState({ productAction: { action, product } });
  }
  switchProductAction(action: ProductAction) {
    if (this.state.productAction !== null)
      this.setState({
        productAction: { action, product: this.state.productAction.product },
      });
  }
  closeProductAction() {
    this.setState({ productAction: null });
  }
  productRowActions(): readonly CrmRowAction<InventoryTableRow>[] {
    const labels = stockText().rowActions;
    return [
      {
        id: "edit",
        label: labels.edit,
        available: canEditProduct,
        onSelect: this.openProductAction.bind(this, "edit"),
      },
      {
        id: "archive",
        label: labels.archive,
        available: canEditProduct,
        onSelect: this.openProductAction.bind(this, "archive"),
      },
      {
        id: "restore",
        label: labels.restore,
        available: isArchivedRow,
        onSelect: this.openProductAction.bind(this, "restore"),
      },
      {
        id: "delete",
        label: labels.delete,
        tone: "danger",
        available: isProductRow,
        onSelect: this.openProductAction.bind(this, "delete"),
      },
    ];
  }
  received() {
    void this.load();
  }
  isRowActive(row: InventoryTableRow): boolean {
    return row.kind === "tracked" && this.state.selected === row.stock.id;
  }
  renderProductMargin(row: InventoryTableRow): React.ReactNode {
    if (this.state.load.kind !== "ready" || row.kind === "archived") return "—";
    const productId =
      row.kind === "tracked"
        ? (row.stock.product?.productId ?? null)
        : row.product.productId;
    if (productId === null) return "—";
    const margin = this.state.load.marginsByProductId.get(productId);
    if (margin === undefined || margin.missingCostItemIds.length > 0)
      return "—";
    const tone =
      margin.netMarginPct < 25
        ? "negative"
        : margin.netMarginPct < 50
          ? "warning"
          : "positive";
    const badge = (
      <CrmTag tone={tone}>
        {formatMoneyMinor(margin.netContributionUnitMinor, margin.currency)} ·{" "}
        {margin.netMarginPct.toFixed(0)}%
      </CrmTag>
    );
    return this.props.costsHref !== undefined ? (
      <Link to={this.props.costsHref}>{badge}</Link>
    ) : (
      badge
    );
  }
  /** The pages that show the selected stock row from another side. */
  private drawerLinks(selected: StockRow): readonly DetailLink[] {
    const text = stockText().drawer;
    const item = encodeURIComponent(selected.inventoryItemId);
    const products = this.props.view === "products";
    const links: DetailLink[] = [];
    if (selected.kind === "product")
      links.push({
        label: text.openProduct,
        to: `${this.props.productsHref}/${encodeURIComponent(selected.product.productId)}`,
      });
    if (products)
      links.push({
        label: text.openProductionRequests,
        to: `${this.props.productionHref}?inventoryItem=${item}`,
      });
    links.push({
      label: text.openPurchasing,
      to: `${this.props.suppliersHref}?inventoryItem=${item}&location=${encodeURIComponent(selected.locationId ?? "")}`,
    });
    // The price of an ingredient is in Costs & margins, on the Ingredients stage.
    if (!products && this.props.costsHref !== undefined)
      links.push({
        label: text.openCosts,
        to: `${this.props.costsHref}?inventoryItem=${item}`,
      });
    return links;
  }
  renderName(row: InventoryTableRow): React.ReactNode {
    const identity = (
      <CrmIdentity
        label={inventoryRowName(row)}
        icon={renderInventoryRowIcon(row)}
      />
    );
    if (row.kind !== "tracked")
      return renderInventoryProductName(
        this.props.productsHref,
        row.product.productId,
        identity,
      );
    return (
      <button
        type="button"
        aria-pressed={this.isRowActive(row)}
        onClick={this.select.bind(this, row.stock.id)}
      >
        {identity}
      </button>
    );
  }
  columns(): readonly CrmColumn<InventoryTableRow>[] {
    const products = this.props.view === "products";
    const labels = stockText().columns;
    return [
      {
        id: "name",
        label: products ? labels.product : labels.item,
        width: 260,
        kind: "text",
        value: inventoryRowName,
        render: this.renderName.bind(this),
      },
      ...(products
        ? [
            {
              id: "price",
              label: labels.price,
              width: 96,
              align: "end",
              kind: "display",
              render: renderInventoryPrice,
            } satisfies CrmColumn<InventoryTableRow>,
            {
              id: "margin",
              label: labels.unitMargin,
              width: 148,
              align: "end",
              kind: "display",
              render: this.renderProductMargin.bind(this),
            } satisfies CrmColumn<InventoryTableRow>,
          ]
        : []),
      inventoryQuantityColumn("onHand", labels.onHand),
      inventoryQuantityColumn(
        "allocated",
        products ? labels.reserved : labels.allocated,
      ),
      inventoryQuantityColumn("available", labels.available),
      {
        id: "status",
        label: labels.status,
        width: 180,
        kind: "text",
        value: inventoryStatusLabel,
        render: renderInventoryStatus,
      },
      // A phone shows the first columns: the amounts matter before the place.
      {
        id: "location",
        label: labels.location,
        width: 160,
        kind: "text",
        value: inventoryRowLocation,
        render: renderInventoryLocation,
      },
    ];
  }
  render() {
    const load = this.state.load;
    const language = portalLanguage();
    const text = STOCK_MESSAGES[language];
    const page = text.page;
    if (load.kind === "loading") return <p role="status">{page.loading}</p>;
    if (load.kind === "failed")
      return (
        <section className="stock-empty" role="alert">
          <h2>{page.failedTitle}</h2>
          <p>{page.failedDetail}</p>
          <button onClick={this.load.bind(this)}>
            {COMMON_MESSAGES[language].tryAgain}
          </button>
        </section>
      );
    const products = this.props.view === "products";
    const rows = load.data.rows.filter(
      belongsToView.bind(null, this.props.view),
    );
    const visible = rows.filter(matches.bind(null, this.state));
    const locations = locationItems(text, rows);
    const categories = stockCategories(text);
    const timeline = !products && this.state.display === "timeline";
    const hasRecords =
      rows.length > 0 || (products && load.data.untrackedProducts.length > 0);
    const untracked =
      products &&
      this.state.location === "" &&
      (this.state.filter === "all" || this.state.filter === "uncounted")
        ? load.data.untrackedProducts
            .filter(matchesUntracked.bind(null, this.state.search))
            .filter(
              this.state.filter === "uncounted" ? availabilityUnknown : Boolean,
            )
        : [];
    const archived =
      products && this.state.filter === "archived"
        ? load.data.archivedProducts.filter(
            matchesArchived.bind(null, this.state.search),
          )
        : [];
    let selected: StockRow | null = null;
    for (const row of rows) if (row.id === this.state.selected) selected = row;
    const { operation } = this.state;
    // Both views show each count once, on its filter, and no count cards.
    const counts = {
      all: products
        ? rows.length + load.data.untrackedProducts.length
        : undefined,
      reorder: rows.filter(needsReorder).length,
      uncounted:
        rows.filter(needsCount).length +
        (products
          ? load.data.untrackedProducts.filter(availabilityUnknown).length
          : 0),
      expiring: rows.filter(expiringSoon).length,
      archived: products ? load.data.archivedProducts.length : undefined,
    };
    return (
      <div className="stock-page">
        <SurfacePlaceMark<"products" | "inventory">
          page={products ? "products" : "inventory"}
          tab={
            products
              ? null
              : {
                  open: this.state.display,
                  show: this.changeDisplay.bind(this),
                }
          }
          search={{
            words: this.state.search,
            write: (search) => this.setState({ search }),
          }}
          filter={namedFilter<Filter>(
            FILTERS[this.props.view],
            "all",
            this.state.filter,
            this.changeFilter.bind(this),
          )}
          record={selected === null ? null : stockRecord(selected)}
        />
        <section
          className="stock-list"
          aria-label={products ? page.products : page.stockLevels}
        >
          <div className="stock-tools">
            <label className="stock-search">
              <Search size={18} />
              <input
                aria-label={
                  products ? page.searchProducts : page.searchInventory
                }
                placeholder={
                  products
                    ? page.searchProductsPlaceholder
                    : page.searchSuppliesPlaceholder
                }
                value={this.state.search}
                onChange={this.changeSearch.bind(this)}
              />
            </label>
            <Select.Root
              items={locations}
              value={this.state.location}
              onValueChange={this.changeLocation.bind(this)}
            >
              <Select.Trigger aria-label={page.filterByLocation}>
                <Select.Value />
              </Select.Trigger>
              <Select.Popup>{locations.map(stockSelectItem)}</Select.Popup>
            </Select.Root>
            {!products && (
              <Select.Root
                items={categories}
                value={this.state.category}
                onValueChange={this.changeCategory.bind(this)}
              >
                <Select.Trigger aria-label={page.filterByCategory}>
                  <Select.Value />
                </Select.Trigger>
                <Select.Popup>{categories.map(stockSelectItem)}</Select.Popup>
              </Select.Root>
            )}
            {!products && (
              <ViewSwitch
                className="stock-display"
                label={page.showStockAs}
                value={this.state.display}
                views={stockViews(text)}
                onChange={this.changeDisplay.bind(this)}
              />
            )}
          </div>
          {timeline ? null : (
            <div className="commerce-filter-bar" aria-label={page.stockFilters}>
              <button
                aria-pressed={this.state.filter === "all"}
                onClick={this.changeFilter.bind(this, "all")}
              >
                {products ? page.allProducts : page.allStock}
                <FilterCount value={counts.all} />
              </button>
              <button
                aria-pressed={this.state.filter === "reorder"}
                onClick={this.changeFilter.bind(this, "reorder")}
              >
                {products ? page.shortages : page.needsReplenishment}
                <FilterCount value={counts.reorder} />
              </button>
              <button
                aria-pressed={this.state.filter === "uncounted"}
                onClick={this.changeFilter.bind(this, "uncounted")}
              >
                {products ? page.availabilityUnknown : text.status.uncounted}
                <FilterCount value={counts.uncounted} />
              </button>
              {products && (
                <button
                  aria-pressed={this.state.filter === "archived"}
                  onClick={this.changeFilter.bind(this, "archived")}
                >
                  {text.archived}
                  <FilterCount value={counts.archived} />
                </button>
              )}
              {!products && (
                <button
                  aria-pressed={this.state.filter === "expiring"}
                  onClick={this.changeFilter.bind(this, "expiring")}
                >
                  {page.expiringSoon}
                  <FilterCount value={counts.expiring} />
                </button>
              )}
            </div>
          )}
          {timeline ? (
            <StockTimeline
              organisationId={this.props.organisationId}
              rows={rows.filter(
                matches.bind(null, { ...this.state, filter: "all" }),
              )}
              onOpen={this.select.bind(this)}
            />
          ) : (
            <CrmTable
              key={this.props.view}
              label={products ? page.productsTable : page.stockLevels}
              rows={[
                ...visible.map(trackedTableRow),
                ...untracked.map(untrackedTableRow),
                ...archived.map(archivedTableRow),
              ]}
              columns={this.columns()}
              {...(products && this.props.canManage
                ? { actions: this.productRowActions() }
                : {})}
              rowId={inventoryRowId}
              rowLabel={inventoryRowName}
              isRowActive={this.isRowActive.bind(this)}
              initialPinned={["name"]}
              emptyTitle={
                this.state.filter === "archived"
                  ? page.noArchived
                  : hasRecords
                    ? page.noMatching
                    : page.noInventory
              }
              emptyDescription={
                this.state.filter === "archived"
                  ? page.noArchivedDetail
                  : hasRecords
                    ? page.noMatchingDetail
                    : page.noInventoryDetail
              }
            />
          )}
        </section>
        <SideDrawer
          open={selected !== null}
          title={
            selected === null
              ? ""
              : operation === null
                ? selected.name
                : operationTitle(operation.kind, selected)
          }
          dialogRef={this.drawer}
          close={this.closeDrawer.bind(this)}
          {...(selected === null ||
          operation !== null ||
          !this.canOperate(selected)
            ? {}
            : { footer: this.renderStockActions(selected) })}
        >
          {selected === null ? null : operation !== null ? (
            this.renderOperation(operation, selected)
          ) : (
            <div className="side-drawer-body stock-detail">
              {selected.product?.image ? (
                <img
                  className="stock-detail-photo"
                  src={selected.product.image.url}
                  alt={selected.product.image.altText}
                />
              ) : null}
              <div className="stock-detail-summary">
                <p>
                  {selected.location} · {text.category(selected.category)}
                </p>
                {selected.product?.description ? (
                  <p>{selected.product.description}</p>
                ) : null}
                <CrmTag tone={stockStatusTone(selected.status)}>
                  {text.status[selected.status]}
                </CrmTag>
              </div>
              <div className="stock-detail-balance">
                <small>
                  {products
                    ? text.drawer.availableToSell
                    : text.drawer.availableToUse}
                </small>
                <strong>
                  {selected.available === null
                    ? text.drawer.notCountedYet
                    : stockAmount(selected.available)}
                </strong>
              </div>
              <dl>
                {selected.kind === "product" && (
                  <div>
                    <dt>{text.columns.price}</dt>
                    <dd>
                      {formatMoneyMinor(
                        selected.product.price.amountMinor,
                        selected.product.price.currency,
                      )}
                    </dd>
                  </div>
                )}
                <div>
                  <dt>{text.columns.onHand}</dt>
                  <dd>
                    {drawerAmount(selected.onHand, text.drawer.notReported)}
                  </dd>
                </div>
                <div>
                  <dt>
                    {products ? text.columns.reserved : text.columns.allocated}
                  </dt>
                  <dd>
                    {drawerAmount(selected.allocated, text.drawer.notReported)}
                  </dd>
                </div>
                <div>
                  <dt>{text.drawer.reorderPoint}</dt>
                  <dd>
                    {drawerAmount(
                      selected.reorderPoint,
                      text.drawer.notConfigured,
                    )}
                  </dd>
                </div>
                <div>
                  <dt>{text.drawer.targetStock}</dt>
                  <dd>
                    {drawerAmount(selected.target, text.drawer.notConfigured)}
                  </dd>
                </div>
              </dl>
              {selected.kind === "unlinked_product" && (
                <p>{text.drawer.linkMissing}</p>
              )}
              <section>
                <h3>{text.drawer.lotsAndExpiry}</h3>
                {selected.lots.length === 0 ? (
                  <p>{text.drawer.noLots}</p>
                ) : (
                  <ul className="stock-linked-records">
                    {selected.lots.map(renderStockLot.bind(null, text))}
                  </ul>
                )}
              </section>
              <section>
                <h3>{text.drawer.recentMovements}</h3>
                {selected.movements.length === 0 ? (
                  <p>{text.drawer.noMovements}</p>
                ) : (
                  <ul className="stock-linked-records">
                    {selected.movements.map(
                      renderStockMovement.bind(null, text),
                    )}
                  </ul>
                )}
              </section>
              {products && (
                <section>
                  <h3>{text.drawer.reservations}</h3>
                  {selected.reservations.length === 0 ? (
                    <p>{text.drawer.noReservations}</p>
                  ) : (
                    <ul className="stock-linked-records">
                      {selected.reservations.map(
                        renderReservation.bind(
                          null,
                          text,
                          this.props.ordersHref,
                        ),
                      )}
                    </ul>
                  )}
                </section>
              )}
              {!products && selected.positionId !== null && (
                <section>
                  <InventoryPurchases
                    key={`${selected.positionId}:${selected.available}`}
                    organisationId={this.props.organisationId}
                    positionId={selected.positionId}
                    purchasingHref={this.props.suppliersHref}
                  />
                </section>
              )}
              <DetailLinks links={this.drawerLinks(selected)} />
              {products ? (
                <p className="stock-footnote">{text.drawer.footnote}</p>
              ) : null}
            </div>
          )}
        </SideDrawer>
        {this.state.productAction !== null && (
          <ProductActionDialog
            key={`${this.state.productAction.product.productId}:${this.state.productAction.product.revision}`}
            organisationId={this.props.organisationId}
            product={this.state.productAction.product}
            action={this.state.productAction.action}
            mutate={this.props.mutate}
            close={this.closeProductAction.bind(this)}
            changed={this.received.bind(this)}
            switchAction={this.switchProductAction.bind(this)}
          />
        )}
      </div>
    );
  }
}

/** The name of a stock form, on its button and as the title of the drawer. */
function operationTitle(kind: StockOperation, row: StockRow): string {
  const text = stockText();
  switch (kind) {
    case "receipt":
      return text.receiveSupplies;
    case "count":
      return text.countStock;
    case "adjustment":
      return text.adjustStock;
    case "production":
      return row.recipeCount === 0 ? text.linkRecipe : text.requestProduction;
  }
}

function expiringSoon(row: StockRow): boolean {
  for (const lot of row.lots) {
    if (lot.expiresAt === null || lot.status !== "available") continue;
    const expiry = Date.parse(lot.expiresAt);
    if (expiry >= Date.now() && expiry <= Date.now() + 7 * 86400000)
      return true;
  }
  return false;
}
/** The filter that the address names, as a row of Today does; else every row. */
function initialStockFilter(view: Props["view"]): Filter {
  const named = new URLSearchParams(window.location.search).get(STOCK_FILTER);
  return FILTERS[view].find((filter) => filter === named) ?? "all";
}
function initialStockSelection(
  rows: readonly StockRow[],
  view: Props["view"],
): string | null {
  const parameters = new URLSearchParams(window.location.search);
  const item = parameters.get("inventoryItem");
  const location = parameters.get("location");
  for (const row of rows)
    if (
      row.inventoryItemId === item &&
      belongsToView(view, row) &&
      (location === null || row.locationId === location)
    )
      return row.id;
  return null;
}
/** A quantity of the drawer, or what the drawer says when it has none. */
function drawerAmount(value: string | null, missing: string): string {
  return value === null ? missing : stockAmount(value);
}
function renderStockMovement(
  text: StockText,
  movement: StockRow["movements"][number],
) {
  return (
    <li key={movement.id}>
      <strong>
        {movement.direction === "increase" ? "+" : "−"}
        {stockAmount(movement.quantity)}
      </strong>
      <span>{text.movementReason(movement.reason)}</span>
      <small>{formatAbsoluteTime(Date.parse(movement.occurredAt))}</small>
    </li>
  );
}
function renderReservation(
  text: StockText,
  ordersHref: string,
  reservation: StockRow["reservations"][number],
) {
  return (
    <li key={reservation.id}>
      <strong>{stockAmount(reservation.quantity)}</strong>
      <span>{text.reservationState(reservation.state)}</span>
      {reservation.orderId !== null && (
        <Link to={`${ordersHref}/${encodeURIComponent(reservation.orderId)}`}>
          {text.drawer.openOrder}
        </Link>
      )}
    </li>
  );
}
