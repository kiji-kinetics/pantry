import {
  parseHandBakeInput,
  type BakeHandRecordView,
  type HandBakeInput,
} from "@kiji-kinetics/kitchen-control-api";
import { oneLevel } from "./kitchen-preview-data";

/*
 * The Bakes page of a shop with no robots, for the Kitchen preview:
 * `?page=bakes&scenario=hand`. It answers as the Platform does, and it can
 * hold an answer, lose one, or refuse a write as sold:
 *   window.bakePreview.mode =
 *     "answer" | "hold" | "lose" | "offline" | "down" | "sold"
 *   window.bakePreview.release()   gives each held answer
 *   window.bakePreview.age(ms)     makes each record older
 *   window.bakePreview.other(name, pieces)   another person corrects a bake
 *   window.bakePreview.writes      each write that the page sent
 * `lose` keeps the write and gives no answer; `offline` keeps nothing; `down`
 * answers no read and no write. A correction or an undo with an old revision
 * is refused, as the Platform does.
 * `?role=viewer` reads the page as a viewer.
 */
type PreviewWrite = Readonly<{ recordId: string; input: HandBakeInput }>;

type BakePreview = {
  mode: "answer" | "hold" | "lose" | "offline" | "down" | "sold";
  readonly writes: PreviewWrite[];
  release: () => void;
  age: (milliseconds: number) => void;
  other: (productName: string, goodPieces: number) => void;
};

declare global {
  interface Window {
    bakePreview?: BakePreview;
  }
}

type Product = Readonly<{
  id: string;
  name: string;
  level: number;
  counter: number | null;
}>;

const TRAY = 12;
const PRODUCTS: readonly Product[] = [
  {
    id: "item_brown_butter",
    name: "Brown butter financier",
    level: 48,
    counter: 6,
  },
  { id: "item_oolong", name: "Oolong financier", level: 24, counter: 4 },
  { id: "item_sesame", name: "Sesame financier", level: 24, counter: 14 },
  { id: "item_pineapple", name: "Pineapple financier", level: 24, counter: 30 },
];

const records = new Map<string, BakeHandRecordView>();
let held: (() => void)[] = [];
let older = 0;

const preview: BakePreview = {
  mode: "answer",
  writes: [],
  release: () => {
    const waiting = held;
    held = [];
    for (const answer of waiting) answer();
  },
  age: (milliseconds) => {
    older += milliseconds;
  },
  other: (productName, goodPieces) => {
    const record = [...records.values()].find(
      (item) => item.productName === productName && item.state === "recorded",
    );
    if (record === undefined) throw new Error("No such preview record.");
    write(record.recordId, {
      action: "correct",
      revision: record.revision,
      goodPieces,
    });
  },
};

export function installBakePreview(): void {
  document.cookie = `pantry_csrf=preview; path=${window.location.pathname}; SameSite=Strict`;
  window.bakePreview = preview;
}

/** The answer to a read or a write of the Bakes page, or null for another. */
export async function bakePreviewAnswer(
  path: string,
  body: unknown,
): Promise<Readonly<{ body: unknown; status: number }> | null> {
  const down = preview.mode === "down";
  if (/\/bakes$/u.test(path)) {
    if (down) throw new TypeError("Failed to fetch");
    return { body: board(), status: 200 };
  }
  const recordId = /\/bakes\/hand-records\/([^/]+)$/u.exec(path)?.[1];
  const input = parseHandBakeInput(body);
  if (recordId === undefined || input === null) return null;
  preview.writes.push({ recordId, input });
  if (down || preview.mode === "offline")
    throw new TypeError("Failed to fetch");
  // The refusals are the sentences of the Platform (`BAKE_TEXTS`), so that
  // 日本語 shows their Japanese.
  const known = records.get(recordId);
  if (preview.mode === "sold") {
    const product =
      known?.productName ??
      PRODUCTS.find(
        (item) =>
          input.action === "record" && item.id === input.inventoryItemId,
      )?.name ??
      "";
    const refusal = `Commerce refused the stock change: some of these ${product} pieces are sold.`;
    return {
      status: 409,
      body: {
        ok: false,
        error: "bake_stock_refused",
        message:
          known === undefined
            ? `${refusal} The bake was not recorded.`
            : `${refusal} The bake keeps its count of ${known.goodPieces}.`,
      },
    };
  }
  const record = write(recordId, input);
  if (record === null)
    return {
      status: 409,
      body: {
        ok: false,
        error: "bake_hand_record_stale",
        message: `Someone changed this bake after you read it. It had ${records.get(recordId)?.goodPieces ?? 0} good pieces when Pantry looked. Nothing changed.`,
      },
    };
  if (preview.mode === "lose") throw new TypeError("Failed to fetch");
  if (preview.mode === "hold")
    await new Promise<void>((resolve) => held.push(resolve));
  return { status: 200, body: { ok: true, changed: true, record } };
}

/**
 * The Platform's record of a write, or null for an old revision. The same
 * write again changes nothing.
 */
function write(
  recordId: string,
  input: HandBakeInput,
): BakeHandRecordView | null {
  const known = records.get(recordId);
  const at = Date.now();
  let next: BakeHandRecordView;
  if (input.action === "record")
    next = known ?? {
      recordId,
      inventoryItemId: input.inventoryItemId,
      productName:
        PRODUCTS.find((product) => product.id === input.inventoryItemId)
          ?.name ?? "",
      state: "recorded",
      plannedPieces: input.plannedPieces,
      goodPieces: input.goodPieces,
      targetPieces: input.goodPieces,
      revision: 1,
      recordedBy: "user_preview",
      recordedRole: "operator",
      recordedAt: at,
      changedBy: "user_preview",
      changedAt: at,
      stockReceiptId: "receipt_preview",
      undone: null,
    };
  else if (known === undefined) throw new Error("No such preview record.");
  else if (known.revision !== input.revision) return null;
  else
    next = {
      ...known,
      ...(input.action === "undo"
        ? { state: "undone", undone: { by: "user_preview", at } }
        : {}),
      goodPieces: input.action === "undo" ? 0 : input.goodPieces,
      targetPieces: input.action === "undo" ? 0 : input.goodPieces,
      revision: known.revision + 1,
      changedAt: at,
    };
  records.set(recordId, next);
  return next;
}

function board(): unknown {
  const viewer =
    new URLSearchParams(window.location.search).get("role") === "viewer";
  const now = Date.now() + older;
  const counterOf = (product: Product): number | null =>
    product.counter === null
      ? null
      : [...records.values()]
          .filter((record) => record.inventoryItemId === product.id)
          .reduce((sum, record) => sum + record.goodPieces, product.counter);
  return {
    ok: true,
    readAt: now,
    levels: PRODUCTS.map((product) => {
      const counter = counterOf(product);
      return {
        inventoryItemId: product.id,
        productName: product.name,
        ...oneLevel(product.level),
        piecesPerGroup: TRAY,
        workflowId: null,
        kitchenLocation: null,
        revision: 1,
        setBy: "user_preview",
        setAt: now,
        counterPieces: counter,
        toBakePieces:
          counter === null
            ? null
            : Math.ceil(Math.max(0, product.level - counter) / TRAY) * TRAY,
        recipe: null,
      };
    }),
    handRecords: [...records.values()],
    proposals: [],
    runs: [],
    products: PRODUCTS.map((product) => ({
      inventoryItemId: product.id,
      name: product.name,
      counterPieces: counterOf(product),
    })),
    workflows: [],
    kitchenLocations: [],
    authority: [],
    access: { mayEditLevels: !viewer, mayDecide: !viewer },
  };
}
