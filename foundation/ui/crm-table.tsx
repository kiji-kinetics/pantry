import React from "react";
import { DirectionProvider } from "@base-ui/react/direction-provider";
import { ScrollArea } from "@base-ui/react/scroll-area";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  MoreHorizontal,
  Pin,
  PinOff,
} from "lucide-react";
import { defineMessages } from "@kiji-kinetics/std/language";
import { ActionMenu, type ActionMenuItem } from "./action-menu";
import { EmptyState } from "./empty-state";
import { useMessages } from "./language";
import { portalLocale } from "./language-state";
import "./crm-table.css";

const MESSAGES = defineMessages({
  en: {
    pin: (column: string) => `Pin ${column}`,
    unpin: (column: string) => `Unpin ${column}`,
    resize: (column: string) => `Resize ${column}`,
    select: (row: string) => `Select ${row}`,
    selectAll: "Select all visible rows",
    actionsFor: (row: string) => `Actions for ${row}`,
    actions: "Actions",
    table: (label: string) => `${label} table`,
    calculate: (column: string) => `Calculate ${column}`,
    addCalculation: "+ Calculate",
    calculation: {
      none: "None",
      count: "Count values",
      unique: "Count unique",
      sum: "Sum",
      average: "Average",
    },
    count: (count: number) => `Count ${count}`,
    unique: (count: number) => `Unique ${count}`,
    sum: (value: string) => `Sum ${value}`,
    average: (value: string) => `Avg ${value}`,
    noRecords: "No records found",
    changeFilters: "Try changing your filters.",
    inView: (count: number) =>
      `${count} ${count === 1 ? "record" : "records"} in view`,
    selectedInView: (count: number) => ` · ${count} selected in view`,
  },
  ja: {
    pin: (column) => `${column}を固定`,
    unpin: (column) => `${column}の固定を解除`,
    resize: (column) => `${column}の幅を変更`,
    select: (row) => `${row}を選択`,
    selectAll: "表示中の行をすべて選択",
    actionsFor: (row) => `${row}の操作`,
    actions: "操作",
    table: (label) => `${label}の表`,
    calculate: (column) => `${column}を集計`,
    addCalculation: "+ 集計",
    calculation: {
      none: "なし",
      count: "値の件数",
      unique: "一意の値の件数",
      sum: "合計",
      average: "平均",
    },
    count: (count) => `件数 ${count}`,
    unique: (count) => `一意 ${count}`,
    sum: (value) => `合計 ${value}`,
    average: (value) => `平均 ${value}`,
    noRecords: "記録が見つかりません",
    changeFilters: "絞り込みの条件を変えてください。",
    inView: (count) => `${count}件を表示中`,
    selectedInView: (count) => ` · ${count}件を選択中`,
  },
});

type CrmTableMessages = (typeof MESSAGES)["en"];

type CrmCalculation = "none" | "count" | "unique" | "sum" | "average";
type CrmCellProps = {
  readonly className?: string;
  readonly style?: React.CSSProperties;
  /**
   * The name of the cell on each screen, such as the id of its record and
   * its column: the presence parts of a sheet find a cell by it (Plan 111).
   */
  readonly sheetKey?: string;
};

type ColumnBase<Row> = {
  readonly id: string;
  readonly label: string;
  readonly width?: number;
  readonly minWidth?: number;
  readonly align?: "start" | "end";
  readonly headerClassName?: string;
  /** A short key after the label, for cells that show two things. */
  readonly headerNote?: React.ReactNode;
  readonly cellProps?: (row: Row, index: number) => CrmCellProps | undefined;
  readonly render: (row: Row, index: number) => React.ReactNode;
};
export type CrmColumn<Row> = ColumnBase<Row> &
  (
    | { readonly kind: "text"; readonly value: (row: Row) => string | null }
    | {
        readonly kind: "number";
        readonly value: (row: Row) => number | null;
        readonly format?: (value: number) => string;
      }
    | { readonly kind: "display"; readonly value?: never }
  );
type CrmSelection = {
  readonly selectedIds: ReadonlySet<string>;
  readonly onChange: (ids: ReadonlySet<string>) => void;
};
/**
 * A fixed row under the records, after the calculations: a total that is not a
 * sum, such as the margin of each column. Sorting does not move it.
 */
export type CrmSummaryRow = {
  readonly id: string;
  readonly cell: (columnId: string) => React.ReactNode;
  readonly cellProps?: (columnId: string) => CrmCellProps | undefined;
};
export type CrmRowAction<Row> = {
  readonly id: string;
  readonly label: string;
  readonly tone?: "neutral" | "danger";
  /** Leaves the action out of this row's menu; a row with none has no menu. */
  readonly available?: (row: Row) => boolean;
  readonly onSelect: (row: Row) => void;
};
export type CrmTableProps<Row> = {
  readonly label: string;
  readonly className?: string;
  readonly rows: readonly Row[];
  readonly columns: readonly CrmColumn<Row>[];
  readonly rowId: (row: Row) => string;
  readonly rowLabel: (row: Row) => string;
  readonly isRowActive?: (row: Row) => boolean;
  /** The row's `data-surface-target`, where an agent's label shows. */
  readonly rowSurfaceTarget?: (row: Row) => string;
  readonly onRowClick?: (row: Row) => void;
  /** Optional full-width detail panel rendered immediately beneath a row. */
  readonly renderExpandedRow?: (row: Row, index: number) => React.ReactNode;
  readonly selection?: CrmSelection;
  readonly actions?: readonly CrmRowAction<Row>[];
  readonly initialPinned?: readonly string[];
  readonly initialCalculations?: Readonly<Record<string, CrmCalculation>>;
  readonly summaryRows?: readonly CrmSummaryRow[];
  /** Leaves the calculation row out, for a table whose summary rows total it. */
  readonly hideCalculations?: boolean;
  readonly emptyTitle?: string;
  readonly emptyDescription?: string;
};
type Sort =
  | { readonly kind: "none" }
  | {
      readonly kind: "column";
      readonly id: string;
      readonly direction: "ascending" | "descending";
    };
type Calculation = CrmCalculation;
type Resize =
  | { readonly kind: "idle" }
  | {
      readonly kind: "dragging";
      readonly id: string;
      readonly startX: number;
      readonly width: number;
      readonly direction: number;
    };
type State = {
  readonly direction: "ltr" | "rtl";
  readonly sort: Sort;
  readonly pinned: readonly string[];
  readonly widths: ReadonlyMap<string, number>;
  readonly calculations: ReadonlyMap<string, Calculation>;
};
const selectionColumnWidth = 32;

/** A table of records that a person can sort, pin, resize and total. */
export function CrmTable<Row>(props: CrmTableProps<Row>): React.ReactNode {
  return <CrmTableView<Row> {...props} messages={useMessages(MESSAGES)} />;
}

type CrmTableViewProps<Row> = CrmTableProps<Row> & {
  readonly messages: CrmTableMessages;
};

class CrmTableView<Row> extends React.Component<
  CrmTableViewProps<Row>,
  State,
  ReadonlyMap<string, number> | null
> {
  state: State = {
    direction: "ltr",
    sort: { kind: "none" },
    pinned: this.props.initialPinned ?? [],
    widths: new Map(),
    calculations: new Map(
      Object.entries(this.props.initialCalculations ?? {}) as [
        string,
        Calculation,
      ][],
    ),
  };
  private resize: Resize = { kind: "idle" };
  private scroll = React.createRef<HTMLDivElement>();
  private viewportObserver: ResizeObserver | null = null;

  componentDidMount(): void {
    this.updateScrollLayers();
    this.viewportObserver = new ResizeObserver(
      this.updateScrollLayers.bind(this),
    );
    if (this.scroll.current) this.viewportObserver.observe(this.scroll.current);
  }
  componentWillUnmount(): void {
    this.viewportObserver?.disconnect();
  }
  getSnapshotBeforeUpdate(
    previous: CrmTableViewProps<Row>,
    state: State,
  ): ReadonlyMap<string, number> | null {
    if (previous.rows === this.props.rows && state.sort === this.state.sort)
      return null;
    const body = this.scroll.current?.querySelector("tbody");
    if (!body) return null;
    const positions = new Map<string, number>();
    const origin = body.getBoundingClientRect().top;
    for (const row of body.rows) {
      const id = row.dataset.rowId;
      if (id !== undefined)
        positions.set(
          id,
          (row.cells[0]?.getBoundingClientRect().top ??
            row.getBoundingClientRect().top) - origin,
        );
    }
    return positions;
  }
  componentDidUpdate(
    _previous: CrmTableViewProps<Row>,
    _state: State,
    positions: ReadonlyMap<string, number> | null,
  ): void {
    this.updateScrollLayers();
    const root = this.scroll.current;
    const body = root?.querySelector("tbody");
    if (!root || !body || positions === null) return;
    const reduced =
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      root.closest('[data-agent-preview-motion="reduced"]');
    const factor = root.closest('[data-agent-preview-motion="slow"]') ? 10 : 1;
    const origin = body.getBoundingClientRect().top;
    for (const row of body.rows) {
      const before = positions.get(row.dataset.rowId ?? "");
      const delta =
        before === undefined
          ? 0
          : before - (row.getBoundingClientRect().top - origin);
      for (const cell of row.cells) {
        for (const animation of cell.getAnimations()) animation.cancel();
        if (reduced || Math.abs(delta) < 0.5) continue;
        // Move cells, preserving sticky-column stacking above the scrolling cells.
        cell.animate(
          [
            { transform: `translateY(${Math.max(-8, Math.min(8, delta))}px)` },
            {
              transform: `translateY(${-Math.sign(delta) * 0.5}px)`,
              offset: 0.82,
            },
            { transform: "translateY(0)" },
          ],
          { duration: 160 * factor, easing: "cubic-bezier(0.2, 0, 0, 1)" },
        );
      }
    }
  }
  // The table's viewport observer runs in every frame while the page around
  // it resizes, such as when the chat opens beside it. All reads come before
  // the writes, and only a changed value is written, so a frame does not lay
  // the page out a second time or restyle the table for nothing.
  private updateScrollLayers(): void {
    const root = this.scroll.current;
    const viewport = root?.parentElement;
    if (!root || !viewport) return;
    const scrolledInline = String(Math.abs(root.scrollLeft) > 1);
    const edge = root.querySelector('thead [data-pinned-edge="true"]');
    const bounds = root.getBoundingClientRect();
    const frozen = edge?.getBoundingClientRect();
    const rtl = getComputedStyle(root).direction === "rtl";
    const height = `${root.clientHeight}px`;
    const direction = rtl ? "rtl" : "ltr";
    const width = frozen
      ? rtl
        ? bounds.right - frozen.left
        : frozen.right - bounds.left
      : 0;
    if (direction !== this.state.direction) this.setState({ direction });
    writeDataset(viewport, "scrolledInline", scrolledInline);
    writeProperty(viewport, "--crm-frozen-edge", `${width}px`);
    writeProperty(viewport, "--crm-viewport-height", height);
    writeDataset(viewport, "hasFrozen", String(width > 0));
  }
  private lastPinnedId(): string | null {
    let last: string | null = null;
    for (const column of this.props.columns)
      if (this.state.pinned.includes(column.id)) last = column.id;
    return last;
  }

  private minWidth(column: CrmColumn<Row>): number {
    return column.minWidth !== undefined && Number.isFinite(column.minWidth)
      ? Math.max(40, Math.min(600, column.minWidth))
      : 100;
  }
  private width(column: CrmColumn<Row>): number {
    const min = this.minWidth(column);
    return (
      this.state.widths.get(column.id) ?? clampWidth(column.width ?? 180, min)
    );
  }
  private columns(): readonly CrmColumn<Row>[] {
    const pinned: CrmColumn<Row>[] = [];
    const rest: CrmColumn<Row>[] = [];
    for (const column of this.props.columns) {
      (this.state.pinned.includes(column.id) ? pinned : rest).push(column);
    }
    return [...pinned, ...rest];
  }
  private cellStyle(column: CrmColumn<Row>): React.CSSProperties {
    if (!this.state.pinned.includes(column.id)) return {};
    let offset = this.props.selection ? selectionColumnWidth : 0;
    for (const candidate of this.columns()) {
      if (candidate.id === column.id) break;
      offset += this.width(candidate);
    }
    return { position: "sticky", insetInlineStart: offset };
  }
  private pin(column: CrmColumn<Row>): void {
    const pinned = new Set(this.state.pinned);
    if (pinned.has(column.id)) pinned.delete(column.id);
    else pinned.add(column.id);
    this.setState({ pinned: [...pinned] });
  }
  private sort(column: CrmColumn<Row>): void {
    if (column.kind === "display") return;
    const current = this.state.sort;
    if (current.kind === "column" && current.id === column.id) {
      this.setState({
        sort:
          current.direction === "ascending"
            ? { kind: "column", id: column.id, direction: "descending" }
            : { kind: "none" },
      });
    } else
      this.setState({
        sort: { kind: "column", id: column.id, direction: "ascending" },
      });
  }
  private sortedRows(): readonly Row[] {
    const sort = this.state.sort;
    if (sort.kind === "none") return this.props.rows;
    for (const column of this.props.columns) {
      if (column.id === sort.id && column.kind !== "display") {
        return [...this.props.rows].sort(
          (compareRows<Row>).bind(null, column, sort.direction),
        );
      }
    }
    return this.props.rows;
  }
  private selectRow(row: Row): void {
    const selection = this.props.selection;
    if (!selection) return;
    const ids = new Set(selection.selectedIds);
    const id = this.props.rowId(row);
    if (ids.has(id)) ids.delete(id);
    else ids.add(id);
    selection.onChange(ids);
  }
  private selectedCount(): number {
    let count = 0;
    for (const row of this.props.rows)
      if (this.props.selection?.selectedIds.has(this.props.rowId(row)))
        count += 1;
    return count;
  }
  private selectAll(): void {
    const selection = this.props.selection;
    if (!selection) return;
    const ids = new Set(selection.selectedIds);
    const all = this.selectedCount() === this.props.rows.length;
    for (const row of this.props.rows) {
      const id = this.props.rowId(row);
      if (all) ids.delete(id);
      else ids.add(id);
    }
    selection.onChange(ids);
  }
  private setWidth(column: CrmColumn<Row>, width: number): void {
    const widths = new Map(this.state.widths);
    widths.set(column.id, clampWidth(width, this.minWidth(column)));
    this.setState({ widths });
  }
  private startResize(
    column: CrmColumn<Row>,
    event: React.PointerEvent<HTMLSpanElement>,
  ): void {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    this.resize = {
      kind: "dragging",
      id: column.id,
      startX: event.clientX,
      width: this.width(column),
      direction:
        getComputedStyle(event.currentTarget).direction === "rtl" ? -1 : 1,
    };
  }
  private moveResize(
    column: CrmColumn<Row>,
    event: React.PointerEvent<HTMLSpanElement>,
  ): void {
    if (this.resize.kind !== "dragging" || this.resize.id !== column.id) return;
    this.setWidth(
      column,
      this.resize.width +
        (event.clientX - this.resize.startX) * this.resize.direction,
    );
  }
  private endResize(): void {
    this.resize = { kind: "idle" };
  }
  private resizeKey(
    column: CrmColumn<Row>,
    event: React.KeyboardEvent<HTMLSpanElement>,
  ): void {
    const direction =
      getComputedStyle(event.currentTarget).direction === "rtl" ? -1 : 1;
    let width = this.width(column);
    switch (event.key) {
      case "ArrowRight":
        width += 16 * direction;
        break;
      case "ArrowLeft":
        width -= 16 * direction;
        break;
      case "Home":
        width = this.minWidth(column);
        break;
      case "End":
        width = 600;
        break;
      default:
        return;
    }
    event.preventDefault();
    this.setWidth(column, width);
  }
  private calculate(column: CrmColumn<Row>, value: Calculation): void {
    const calculations = new Map(this.state.calculations);
    calculations.set(column.id, value);
    this.setState({ calculations });
  }
  private renderHeader(column: CrmColumn<Row>): React.ReactNode {
    const sort = this.state.sort;
    const direction =
      sort.kind === "column" && sort.id === column.id ? sort.direction : "none";
    const pinned = this.state.pinned.includes(column.id);
    const min = this.minWidth(column);
    return (
      <th
        key={column.id}
        scope="col"
        className={column.headerClassName}
        aria-sort={column.kind === "display" ? undefined : direction}
        data-pinned={pinned}
        data-pinned-edge={this.lastPinnedId() === column.id}
        data-numeric={column.kind === "number" || column.align === "end"}
        style={this.cellStyle(column)}
      >
        <div className="crm-column-heading">
          {column.kind === "display" ? (
            <span>{column.label}</span>
          ) : (
            <button
              type="button"
              className="crm-sort"
              onClick={this.sort.bind(this, column)}
            >
              <span>{column.label}</span>
              <span
                className="crm-icon-stack"
                data-icon={direction}
                aria-hidden="true"
              >
                <ArrowUpDown size={13} data-visible={direction === "none"} />
                <ArrowUp size={13} data-visible={direction === "ascending"} />
                <ArrowDown
                  size={13}
                  data-visible={direction === "descending"}
                />
              </span>
            </button>
          )}
          {column.headerNote === undefined ? null : (
            <span className="crm-column-note">{column.headerNote}</span>
          )}
          <button
            className="crm-pin"
            type="button"
            aria-label={
              pinned
                ? this.props.messages.unpin(column.label)
                : this.props.messages.pin(column.label)
            }
            aria-pressed={pinned}
            onClick={this.pin.bind(this, column)}
          >
            <span className="crm-icon-stack" aria-hidden="true">
              <PinOff size={13} data-visible={pinned} />
              <Pin size={13} data-visible={!pinned} />
            </span>
          </button>
        </div>
        <span
          className="crm-resizer"
          role="separator"
          tabIndex={0}
          aria-orientation="vertical"
          aria-label={this.props.messages.resize(column.label)}
          aria-valuemin={min}
          aria-valuemax={600}
          aria-valuenow={this.width(column)}
          onPointerDown={this.startResize.bind(this, column)}
          onPointerMove={this.moveResize.bind(this, column)}
          onPointerUp={this.endResize.bind(this)}
          onPointerCancel={this.endResize.bind(this)}
          onLostPointerCapture={this.endResize.bind(this)}
          onKeyDown={this.resizeKey.bind(this, column)}
        />
      </th>
    );
  }
  private renderCell(
    row: Row,
    index: number,
    column: CrmColumn<Row>,
  ): React.ReactNode {
    return this.bodyCell(
      column,
      column.cellProps?.(row, index),
      column.render(row, index),
    );
  }
  /** One cell of a row or of a summary row, with its pin and its extras. */
  private bodyCell(
    column: CrmColumn<Row>,
    extra: CrmCellProps | undefined,
    content: React.ReactNode,
  ): React.ReactNode {
    const baseStyle = this.cellStyle(column);
    const style =
      extra?.style === undefined ? baseStyle : { ...baseStyle, ...extra.style };
    return (
      <td
        key={column.id}
        className={extra?.className}
        data-sheet-key={extra?.sheetKey}
        data-pinned={this.state.pinned.includes(column.id)}
        data-pinned-edge={this.lastPinnedId() === column.id}
        data-numeric={column.kind === "number" || column.align === "end"}
        style={style}
      >
        {content}
      </td>
    );
  }
  private rowActionItem(row: Row, action: CrmRowAction<Row>): ActionMenuItem {
    return {
      id: action.id,
      label: action.label,
      ...(action.tone === undefined ? {} : { tone: action.tone }),
      onSelect: action.onSelect.bind(null, row),
    };
  }
  private calculationItem(
    column: CrmColumn<Row>,
    kind: Calculation,
  ): ActionMenuItem {
    return {
      id: kind,
      label: this.props.messages.calculation[kind],
      onSelect: this.calculate.bind(this, column, kind),
    };
  }
  private renderRow(row: Row, index: number): React.ReactNode {
    const id = this.props.rowId(row);
    const label = this.props.rowLabel(row);
    const messages = this.props.messages;
    const columns = this.columns();
    const hasActions = Boolean(
      this.props.actions && this.props.actions.length > 0,
    );
    const rowActions =
      this.props.actions?.filter((action) => action.available?.(row) ?? true) ??
      [];
    const expanded = this.props.renderExpandedRow?.(row, index);
    const hasExpanded =
      expanded !== undefined && expanded !== null && expanded !== false;
    const mainRow = (
      <tr
        key={hasExpanded ? undefined : id}
        data-row-id={id}
        data-surface-target={this.props.rowSurfaceTarget?.(row)}
        data-selected={this.props.selection?.selectedIds.has(id) ?? false}
        data-active={this.props.isRowActive?.(row) ?? false}
        data-expanded={hasExpanded || undefined}
        onClick={
          this.props.onRowClick ? () => this.props.onRowClick?.(row) : undefined
        }
      >
        {this.props.selection && (
          <td
            className="crm-selection"
            data-pinned-edge={this.lastPinnedId() === null}
          >
            <SelectionCheckbox
              label={messages.select(label)}
              mixed={false}
              disabled={false}
              checked={this.props.selection.selectedIds.has(id)}
              onChange={this.selectRow.bind(this, row)}
            />
          </td>
        )}
        {columns.map(this.renderCell.bind(this, row, index))}
        {hasActions && (
          <td className="crm-actions">
            {rowActions.length === 0 ? null : (
              <ActionMenu
                label={messages.actionsFor(label)}
                align="end"
                trigger={
                  <button type="button" aria-label={messages.actionsFor(label)}>
                    <MoreHorizontal size={18} />
                  </button>
                }
                sections={[
                  {
                    id: "actions",
                    items: rowActions.map(this.rowActionItem.bind(this, row)),
                  },
                ]}
              />
            )}
          </td>
        )}
      </tr>
    );
    if (!hasExpanded) return mainRow;
    const colSpan =
      columns.length + (this.props.selection ? 1 : 0) + (hasActions ? 1 : 0);
    return (
      <React.Fragment key={id}>
        {mainRow}
        <tr className="crm-expanded-row" data-expanded-for={id}>
          <td colSpan={colSpan} className="crm-expanded-cell">
            {expanded}
          </td>
        </tr>
      </React.Fragment>
    );
  }
  private renderCalculation(column: CrmColumn<Row>): React.ReactNode {
    if (column.kind === "display")
      return (
        <td
          key={column.id}
          data-pinned={this.state.pinned.includes(column.id)}
          data-pinned-edge={this.lastPinnedId() === column.id}
          style={this.cellStyle(column)}
        />
      );
    const calculation = this.state.calculations.get(column.id) ?? "none";
    const messages = this.props.messages;
    return (
      <td
        key={column.id}
        data-pinned={this.state.pinned.includes(column.id)}
        data-pinned-edge={this.lastPinnedId() === column.id}
        data-numeric={column.kind === "number" || column.align === "end"}
        style={this.cellStyle(column)}
      >
        <ActionMenu
          label={messages.calculate(column.label)}
          trigger={
            <button
              type="button"
              className="crm-calculation"
              data-active={calculation !== "none"}
              aria-label={messages.calculate(column.label)}
            >
              {calculateValue(messages, this.props.rows, column, calculation)}
            </button>
          }
          sections={[
            {
              id: "calculations",
              items: [
                this.calculationItem(column, "none"),
                this.calculationItem(column, "count"),
                this.calculationItem(column, "unique"),
                ...(column.kind === "number"
                  ? [
                      this.calculationItem(column, "sum"),
                      this.calculationItem(column, "average"),
                    ]
                  : []),
              ],
            },
          ]}
        />
      </td>
    );
  }
  private renderSummaryCell(
    row: CrmSummaryRow,
    column: CrmColumn<Row>,
  ): React.ReactNode {
    return this.bodyCell(
      column,
      row.cellProps?.(column.id),
      row.cell(column.id),
    );
  }
  private renderColumn(column: CrmColumn<Row>): React.ReactNode {
    return <col key={column.id} style={{ width: this.width(column) }} />;
  }
  render(): React.ReactNode {
    const columns = this.columns();
    const actions = Boolean(this.props.actions?.length);
    let width =
      (this.props.selection ? selectionColumnWidth : 0) + (actions ? 48 : 0);
    for (const column of columns) width += this.width(column);
    const count = this.selectedCount();
    const messages = this.props.messages;
    return (
      <section
        className={
          this.props.className
            ? `crm-table ${this.props.className}`
            : "crm-table"
        }
        aria-label={this.props.label}
      >
        <DirectionProvider direction={this.state.direction}>
          <ScrollArea.Root className="crm-viewport">
            <ScrollArea.Viewport
              className="crm-scroll"
              ref={this.scroll}
              onScroll={this.updateScrollLayers.bind(this)}
              tabIndex={0}
              role="region"
              aria-label={messages.table(this.props.label)}
            >
              <ScrollArea.Content>
                <table style={{ width }}>
                  <caption className="crm-sr-only">{this.props.label}</caption>
                  <colgroup>
                    {this.props.selection && (
                      <col style={{ width: selectionColumnWidth }} />
                    )}
                    {columns.map(this.renderColumn.bind(this))}
                    {actions && <col style={{ width: 48 }} />}
                  </colgroup>
                  <thead>
                    <tr>
                      {this.props.selection && (
                        <th
                          className="crm-selection"
                          scope="col"
                          data-pinned-edge={this.lastPinnedId() === null}
                        >
                          <SelectionCheckbox
                            checked={
                              count > 0 && count === this.props.rows.length
                            }
                            mixed={count > 0 && count < this.props.rows.length}
                            disabled={this.props.rows.length === 0}
                            onChange={this.selectAll.bind(this)}
                            label={messages.selectAll}
                          />
                        </th>
                      )}
                      {columns.map(this.renderHeader.bind(this))}
                      {actions && (
                        <th scope="col" className="crm-actions">
                          <span className="crm-sr-only">
                            {messages.actions}
                          </span>
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {this.sortedRows().map(this.renderRow.bind(this))}
                  </tbody>
                  {this.props.rows.length > 0 &&
                    (this.props.hideCalculations !== true ||
                      (this.props.summaryRows?.length ?? 0) > 0) && (
                      <tfoot>
                        {this.props.hideCalculations !== true && (
                          <tr>
                            {this.props.selection && (
                              <td
                                className="crm-selection"
                                data-pinned-edge={this.lastPinnedId() === null}
                              />
                            )}
                            {columns.map(this.renderCalculation.bind(this))}
                            {actions && <td className="crm-actions" />}
                          </tr>
                        )}
                        {this.props.summaryRows?.map((row) => (
                          <tr key={row.id} className="crm-summary-row">
                            {this.props.selection && (
                              <td
                                className="crm-selection"
                                data-pinned-edge={this.lastPinnedId() === null}
                              />
                            )}
                            {columns.map((column) =>
                              this.renderSummaryCell(row, column),
                            )}
                            {actions && <td className="crm-actions" />}
                          </tr>
                        ))}
                      </tfoot>
                    )}
                </table>
              </ScrollArea.Content>
            </ScrollArea.Viewport>
            <span className="crm-frozen-shadow" aria-hidden="true" />
            <ScrollArea.Scrollbar
              className="crm-scrollbar"
              orientation="vertical"
            >
              <ScrollArea.Thumb className="crm-scroll-thumb" />
            </ScrollArea.Scrollbar>
            <ScrollArea.Scrollbar
              className="crm-scrollbar"
              orientation="horizontal"
            >
              <ScrollArea.Thumb className="crm-scroll-thumb" />
            </ScrollArea.Scrollbar>
            <ScrollArea.Corner />
          </ScrollArea.Root>
        </DirectionProvider>
        {this.props.rows.length === 0 && (
          <EmptyState
            title={this.props.emptyTitle ?? messages.noRecords}
            description={this.props.emptyDescription ?? messages.changeFilters}
          />
        )}
        <div
          className={
            // The empty state already says that no record is in view.
            this.props.rows.length === 0
              ? "crm-table-status crm-sr-only"
              : "crm-table-status"
          }
          role="status"
        >
          {messages.inView(this.props.rows.length)}
          {count > 0 ? messages.selectedInView(count) : ""}
        </div>
      </section>
    );
  }
}

function clampWidth(value: number, minWidth = 100): number {
  return Number.isFinite(value)
    ? Math.max(minWidth, Math.min(600, value))
    : 180;
}

/** A write of the same value still restyles the element; skip it. */
function writeDataset(element: HTMLElement, key: string, value: string): void {
  if (element.dataset[key] !== value) element.dataset[key] = value;
}

function writeProperty(
  element: HTMLElement,
  name: string,
  value: string,
): void {
  if (element.style.getPropertyValue(name) !== value)
    element.style.setProperty(name, value);
}
function compareRows<Row>(
  column: Exclude<CrmColumn<Row>, { kind: "display" }>,
  direction: "ascending" | "descending",
  a: Row,
  b: Row,
): number {
  const left = column.value(a);
  const right = column.value(b);
  if (left === null) return right === null ? 0 : 1;
  if (right === null) return -1;
  const result =
    typeof left === "number" && typeof right === "number"
      ? left - right
      : String(left).localeCompare(String(right), undefined, { numeric: true });
  return direction === "ascending" ? result : -result;
}
function calculateValue<Row>(
  messages: CrmTableMessages,
  rows: readonly Row[],
  column: Exclude<CrmColumn<Row>, { kind: "display" }>,
  calculation: Calculation,
): string {
  if (calculation === "none") return messages.addCalculation;
  const unique = new Set<string | number>();
  let sum = 0;
  let count = 0;
  for (const row of rows) {
    const value = column.value(row);
    if (
      value === null ||
      (typeof value === "number" && !Number.isFinite(value))
    )
      continue;
    unique.add(value);
    count += 1;
    if (typeof value === "number") sum += value;
  }
  switch (calculation) {
    case "count":
      return messages.count(count);
    case "unique":
      return messages.unique(unique.size);
    case "sum":
    case "average": {
      if (count === 0) return "—";
      const value = calculation === "average" ? sum / count : sum;
      const formatted =
        column.kind === "number" && column.format
          ? column.format(value)
          : value.toLocaleString(portalLocale(), { maximumFractionDigits: 2 });
      return calculation === "sum"
        ? messages.sum(formatted)
        : messages.average(formatted);
    }
  }
}
class SelectionCheckbox extends React.Component<{
  checked: boolean;
  mixed: boolean;
  disabled: boolean;
  label: string;
  onChange: () => void;
}> {
  private input = React.createRef<HTMLInputElement>();
  componentDidMount(): void {
    this.updateMixed();
  }
  componentDidUpdate(): void {
    this.updateMixed();
  }
  private updateMixed(): void {
    if (this.input.current) this.input.current.indeterminate = this.props.mixed;
  }
  render(): React.ReactNode {
    return (
      <label className="crm-check">
        <input
          ref={this.input}
          type="checkbox"
          checked={this.props.checked}
          disabled={this.props.disabled}
          aria-label={this.props.label}
          onChange={this.props.onChange}
        />
      </label>
    );
  }
}
