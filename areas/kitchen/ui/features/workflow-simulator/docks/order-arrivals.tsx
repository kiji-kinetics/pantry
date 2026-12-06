import React from "react";
import { Select } from "@kiji-kinetics/ui/select";
import { SideDrawer } from "@kiji-kinetics/ui/index";
import { clock } from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-queries";
import { vitrineStockAt } from "@kiji-kinetics/production-simulation/recipes/bakery/vitrine-stock";
import {
  type CafeBeverageRecipeId,
  type VitrineOrderChannel,
} from "@kiji-kinetics/production-simulation/recipes/bakery/vitrine-types";
import { downloadBakeryFile } from "../../shared/file-download";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import {
  DETAILS_MESSAGES,
  beverageItems,
  channelItems,
  channelName,
} from "./details-messages";
import {
  addCustomVitrineOrder,
  exportCustomVitrineOrdersJson,
  importCustomVitrineOrdersJson,
  nudgeVitrineOrderArrivalMinutes,
  removeCustomVitrineOrder,
  resetCustomVitrineOrders,
  setVitrineOrderArrivalMinutes,
  setVitrineOrderItems,
  shiftAllVitrineOrderArrivals,
} from "../vitrine-demand-store";

const MESSAGES = defineMessages({
  en: {
    earlier: (id: string) => `Earlier arrival for ${id}`,
    later: (id: string) => `Later arrival for ${id}`,
    minusFive: "−5m",
    plusFive: "+5m",
    arrival: (id: string) => `Input arrival minute for ${id}`,
    boxes: (id: string) => `Input ballotin boxes for ${id}`,
    loose: (id: string) => `Input loose pieces for ${id}`,
    channel: (id: string) => `Input channel for ${id}`,
    beverage: (id: string) => `Input beverage recipe for ${id}`,
    remove: (id: string) => `Input remove ${id}`,
    controls: "Order arrival controls",
    addTitle: "Add a custom customer order arrival to this shift",
    add: "+ Add order",
    earlierAllTitle: "Move all customer order arrivals 5 minutes earlier",
    earlierAll: "Shift -5m",
    laterAllTitle: "Move all customer order arrivals 5 minutes later",
    laterAll: "Shift +5m",
    resetTitle: "Restore default customer order arrival times for this preset",
    reset: "Reset arrivals",
    exportTitle: "Export custom customer order schedule to JSON",
    export: "Export JSON",
    exported: (orders: number, preset: string) =>
      `Exported ${orders} orders (${preset}) to JSON.`,
    importTitle: "Import custom customer order schedule from JSON",
    import: "Import JSON",
    downloadLabel: "Download customer order schedule JSON",
    downloadTitle: "Download customer order schedule as a .json file",
    download: "Download .json",
    downloaded: (file: string, orders: number) =>
      `Downloaded ${file} (${orders} orders).`,
    uploadButton: "Upload customer order schedule JSON button",
    uploadTitle: "Upload customer order schedule from a .json file",
    upload: "Upload .json",
    uploadInput: "Upload customer order schedule JSON",
    uploaded: (file: string, orders: number, custom: number, preset: string) =>
      `Uploaded ${file}: ${orders} orders (${custom} custom) for ${preset}.`,
    panel: "Customer order schedule JSON panel",
    schedule: "Customer order schedule JSON",
    imported: (orders: number, custom: number, preset: string) =>
      `Imported ${orders} orders (${custom} custom) for ${preset}.`,
    apply: "Apply JSON",
    close: "Close JSON",
  },
  ja: {
    earlier: (id) => `${id}の来店を早める`,
    later: (id) => `${id}の来店を遅らせる`,
    minusFive: "−5分",
    plusFive: "+5分",
    arrival: (id) => `${id}の来店時刻（分）`,
    boxes: (id) => `${id}のバロタンの箱数`,
    loose: (id) => `${id}のバラの個数`,
    channel: (id) => `${id}の注文経路`,
    beverage: (id) => `${id}のドリンク`,
    remove: (id) => `${id}を削除`,
    controls: "注文の到着の操作",
    addTitle: "このシフトに注文の到着を追加します",
    add: "+ 注文を追加",
    earlierAllTitle: "すべての注文の到着を5分早めます",
    earlierAll: "全体を−5分",
    laterAllTitle: "すべての注文の到着を5分遅らせます",
    laterAll: "全体を+5分",
    resetTitle: "このプリセットの初期の到着時刻に戻します",
    reset: "到着時刻をリセット",
    exportTitle: "注文の予定をJSONに書き出します",
    export: "JSONに書き出す",
    exported: (orders, preset) =>
      `注文${orders}件（${preset}）をJSONに書き出しました。`,
    importTitle: "注文の予定をJSONから読み込みます",
    import: "JSONを読み込む",
    downloadLabel: "注文の予定をJSONでダウンロード",
    downloadTitle: "注文の予定を.jsonファイルでダウンロードします",
    download: ".jsonをダウンロード",
    downloaded: (file, orders) =>
      `${file}をダウンロードしました（注文${orders}件）。`,
    uploadButton: "注文の予定のJSONをアップロードするボタン",
    uploadTitle: "注文の予定を.jsonファイルからアップロードします",
    upload: ".jsonをアップロード",
    uploadInput: "注文の予定のJSONをアップロード",
    uploaded: (file, orders, custom, preset) =>
      `${file}をアップロードしました: ${preset}の注文${orders}件（追加${custom}件）。`,
    panel: "注文の予定のJSONパネル",
    schedule: "注文の予定のJSON",
    imported: (orders, custom, preset) =>
      `${preset}の注文${orders}件（追加${custom}件）を読み込みました。`,
    apply: "JSONを適用",
    close: "JSONを閉じる",
  },
});

/**
 * The customer orders of the shift, in a side drawer that the Inputs tab
 * opens: move, add or remove an order, change its items, channel and drink,
 * and export or import the schedule as JSON.
 */
export function OrderArrivalsDrawer(
  props: Readonly<{
    open: boolean;
    close(): void;
    vitrine: ReturnType<typeof vitrineStockAt>;
  }>,
): React.ReactNode {
  const { vitrine } = props;
  const text = useMessages(MESSAGES);
  const details = useMessages(DETAILS_MESSAGES);
  const channels = channelItems();
  const beverages = beverageItems();
  return (
    <SideDrawer
      open={props.open}
      title={details.orderArrivals}
      close={props.close}
      className="workflow-order-drawer"
    >
      <div className="side-drawer-body">
        <OrderScheduleControls vitrine={vitrine} />
        <dl className="workflow-plan61a-dl">
          {vitrine.orders.map((ord) => (
            <React.Fragment key={ord.id}>
              <dt title={ord.label}>
                {ord.id} ·{" "}
                {channelName({ id: ord.channel, label: ord.channelLabel })}
              </dt>
              <dd>
                <span>{clock(ord.orderedAt)}</span>{" "}
                <button
                  type="button"
                  aria-label={text.earlier(ord.id)}
                  onClick={() => nudgeVitrineOrderArrivalMinutes(ord.id, -5)}
                >
                  {text.minusFive}
                </button>{" "}
                <input
                  type="number"
                  aria-label={text.arrival(ord.id)}
                  min={1}
                  max={180}
                  step={1}
                  value={ord.orderedAtMinutes}
                  style={{ width: "3.6rem" }}
                  onChange={(e) => {
                    const val = Number(e.currentTarget.value);
                    if (Number.isFinite(val) && val >= 1) {
                      setVitrineOrderArrivalMinutes(ord.id, val);
                    }
                  }}
                />
                <small>{details.minutes}</small>{" "}
                <button
                  type="button"
                  aria-label={text.later(ord.id)}
                  onClick={() => nudgeVitrineOrderArrivalMinutes(ord.id, 5)}
                >
                  {text.plusFive}
                </button>{" "}
                <input
                  type="number"
                  aria-label={text.boxes(ord.id)}
                  min={0}
                  max={8}
                  step={1}
                  value={ord.ballotinBoxes}
                  style={{ width: "3rem" }}
                  onChange={(e) => {
                    const val = Number(e.currentTarget.value);
                    if (Number.isFinite(val) && val >= 0) {
                      setVitrineOrderItems(ord.id, { ballotinBoxes: val });
                    }
                  }}
                />
                <small>{details.box}</small>{" "}
                <input
                  type="number"
                  aria-label={text.loose(ord.id)}
                  min={0}
                  max={24}
                  step={1}
                  value={ord.loosePieces}
                  style={{ width: "3.2rem" }}
                  onChange={(e) => {
                    const val = Number(e.currentTarget.value);
                    if (Number.isFinite(val) && val >= 0) {
                      setVitrineOrderItems(ord.id, { loosePieces: val });
                    }
                  }}
                />
                <small>{details.pieces}</small>{" "}
                <Select.Root
                  items={channels}
                  value={ord.channel}
                  onValueChange={(value) => {
                    if (value === null) return;
                    setVitrineOrderItems(ord.id, {
                      channel: value as VitrineOrderChannel,
                    });
                  }}
                >
                  <Select.Trigger
                    aria-label={text.channel(ord.id)}
                    style={{ maxWidth: "7.8rem" }}
                  >
                    <Select.Value />
                  </Select.Trigger>
                  <Select.Popup>
                    {channels.map((ch) => (
                      <Select.Item key={ch.value} value={ch.value}>
                        {ch.label}
                      </Select.Item>
                    ))}
                  </Select.Popup>
                </Select.Root>{" "}
                <Select.Root
                  items={beverages}
                  value={ord.beverageRecipe}
                  onValueChange={(value) => {
                    if (value === null) return;
                    setVitrineOrderItems(ord.id, {
                      beverageRecipe: value as CafeBeverageRecipeId,
                    });
                  }}
                >
                  <Select.Trigger
                    aria-label={text.beverage(ord.id)}
                    style={{ maxWidth: "9.5rem" }}
                  >
                    <Select.Value />
                  </Select.Trigger>
                  <Select.Popup>
                    {beverages.map((bev) => (
                      <Select.Item key={bev.value} value={bev.value}>
                        {bev.label}
                      </Select.Item>
                    ))}
                  </Select.Popup>
                </Select.Root>
                {ord.isCustomOrder && (
                  <>
                    {" "}
                    <button
                      type="button"
                      aria-label={text.remove(ord.id)}
                      onClick={() => removeCustomVitrineOrder(ord.id)}
                    >
                      {details.remove}
                    </button>
                  </>
                )}
              </dd>
            </React.Fragment>
          ))}
        </dl>
      </div>
    </SideDrawer>
  );
}

/**
 * The buttons that move, add and reset the customer orders and export or
 * import their schedule as JSON, with the JSON panel. The order drawer and
 * the vitrine details of the inspector share them.
 */
export function OrderScheduleControls(
  props: Readonly<{
    vitrine: ReturnType<typeof vitrineStockAt>;
    /** More buttons after Reset arrivals. */
    afterReset?: React.ReactNode;
    /** More buttons at the end of the row. */
    end?: React.ReactNode;
  }>,
): React.ReactNode {
  const { vitrine } = props;
  const text = useMessages(MESSAGES);
  const [jsonPanelOpen, setJsonPanelOpen] = React.useState(false);
  const [jsonDraft, setJsonDraft] = React.useState("");
  const [jsonNotice, setJsonNotice] = React.useState<string | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const jsonId = React.useId();
  return (
    <>
      <div className="workflow-presets" aria-label={text.controls}>
        <button
          type="button"
          title={text.addTitle}
          onClick={() => addCustomVitrineOrder()}
        >
          {text.add}
        </button>
        <button
          type="button"
          title={text.earlierAllTitle}
          onClick={() => shiftAllVitrineOrderArrivals(-5)}
        >
          {text.earlierAll}
        </button>
        <button
          type="button"
          title={text.laterAllTitle}
          onClick={() => shiftAllVitrineOrderArrivals(5)}
        >
          {text.laterAll}
        </button>
        <button
          type="button"
          disabled={!vitrine.hasCustomArrivals}
          title={text.resetTitle}
          onClick={() => resetCustomVitrineOrders()}
        >
          {text.reset}
        </button>
        {props.afterReset}
        <button
          type="button"
          title={text.exportTitle}
          onClick={() => {
            const exported = exportCustomVitrineOrdersJson(vitrine.rushPreset);
            setJsonDraft(exported);
            setJsonPanelOpen(true);
            setJsonNotice(
              text.exported(vitrine.orders.length, vitrine.rushPreset),
            );
          }}
        >
          {text.export}
        </button>
        <button
          type="button"
          aria-expanded={jsonPanelOpen}
          title={text.importTitle}
          onClick={() => {
            if (!jsonPanelOpen && jsonDraft.trim().length === 0) {
              setJsonDraft(exportCustomVitrineOrdersJson(vitrine.rushPreset));
            }
            setJsonPanelOpen(!jsonPanelOpen);
            setJsonNotice(null);
          }}
        >
          {text.import}
        </button>
        <button
          type="button"
          aria-label={text.downloadLabel}
          title={text.downloadTitle}
          onClick={() => {
            const exported = exportCustomVitrineOrdersJson(vitrine.rushPreset);
            setJsonDraft(exported);
            downloadBakeryFile(
              `vitrine-orders-${vitrine.rushPreset}.json`,
              exported,
            );
            setJsonNotice(
              text.downloaded(
                `vitrine-orders-${vitrine.rushPreset}.json`,
                vitrine.orders.length,
              ),
            );
          }}
        >
          {text.download}
        </button>
        <button
          type="button"
          aria-label={text.uploadButton}
          title={text.uploadTitle}
          onClick={() => fileInputRef.current?.click()}
        >
          {text.upload}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          aria-label={text.uploadInput}
          hidden
          onChange={async (e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = "";
            if (!file) return;
            const json = await file.text();
            setJsonDraft(json);
            setJsonPanelOpen(true);
            const res = importCustomVitrineOrdersJson(json);
            if (res.ok) {
              setJsonDraft(exportCustomVitrineOrdersJson(res.preset));
              setJsonNotice(
                text.uploaded(
                  file.name,
                  res.orderCount,
                  res.customCount,
                  res.preset,
                ),
              );
            } else {
              setJsonNotice(res.error);
            }
          }}
        />
        {props.end}
      </div>
      {jsonPanelOpen && (
        <div className="workflow-plan61a-summary" aria-label={text.panel}>
          <label htmlFor={jsonId}>{text.schedule}</label>
          <textarea
            id={jsonId}
            rows={6}
            value={jsonDraft}
            style={{
              width: "100%",
              fontFamily: "var(--font-mono, monospace)",
              fontSize: "11px",
              marginTop: "0.35rem",
            }}
            onChange={(e) => setJsonDraft(e.currentTarget.value)}
          />
          <div className="workflow-presets" style={{ marginTop: "0.35rem" }}>
            <button
              type="button"
              onClick={() => {
                const res = importCustomVitrineOrdersJson(jsonDraft);
                if (res.ok) {
                  setJsonDraft(exportCustomVitrineOrdersJson(res.preset));
                  setJsonNotice(
                    text.imported(res.orderCount, res.customCount, res.preset),
                  );
                } else {
                  setJsonNotice(res.error);
                }
              }}
            >
              {text.apply}
            </button>
            <button
              type="button"
              onClick={() => {
                setJsonPanelOpen(false);
                setJsonNotice(null);
              }}
            >
              {text.close}
            </button>
          </div>
          {jsonNotice !== null && (
            <p role="status" style={{ marginTop: "0.35rem" }}>
              {jsonNotice}
            </p>
          )}
        </div>
      )}
    </>
  );
}
