import React from "react";
import {
  BOOKS_DEFERRED_CLASSES,
  booksAssetOptions,
  booksAssetUseYear,
  type BooksAssetOption,
  type BooksAssetRequest,
  type BooksAssetRow,
  type BooksAssetRule,
  type BooksAssetsView,
} from "@kiji-kinetics/area-books-contract/ui/assets";
import { JP_ASSET_CLASSES } from "@kiji-kinetics/area-books-contract/ui/tax-depreciation-jp";
import { JP_TAX_CHOICES_2026 } from "@kiji-kinetics/area-books-contract/ui/tax-rules-jp-2026";
import { ledgerBusinessYear } from "@kiji-kinetics/ledger-contracts";
import { ChoiceCards } from "@kiji-kinetics/ui/choice-cards";
import {
  Button,
  calendarDay,
  DateField,
  Select,
  SheetGrid,
  useLatestRead,
  useMutation,
} from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import { PageSkeleton } from "@kiji-kinetics/ui/page-components";

import { BOOKS_MESSAGES } from "./books-messages";
import {
  accountLabel,
  dateWords,
  failureText,
  money,
  monthWords,
  type SetUpBooks,
} from "./books-format";
import { accountName, wholeYen } from "./entry-draft";
import {
  addBooksAsset,
  postYearWriteOff,
  readBooksAssets,
  retireBooksAsset,
} from "./requests";
import { amountColumn, sheetColumn } from "./sheet-columns";

/*
 * The Assets sheet of the Books workbook (Plan 113 phase 2): the fixed
 * assets of the business year of the month, each with its write-off in that
 * year; the purchases on an asset account that no asset names yet; and the
 * form of a new asset. The form lists each write-off rule that the law
 * allows for the asset, the largest write-off of the first year first, from
 * the function that the server checks the request with. The demo shows the
 * rules with no control that writes.
 */

const ADD = "add";
const RETIRE = "retire";
const WRITE_OFF = "writeOff";

/** The width of an amount of the assets grid, which has nine columns. */
const AMOUNT_WIDTH = 116;

type Purchase = BooksAssetsView["purchases"][number];

/** The classes of the life table, and founding and opening costs. */
const CLASSES = [...JP_ASSET_CLASSES, ...BOOKS_DEFERRED_CLASSES];

/** The write-off rules with their names, from the choice of the rule table. */
const RULE_NAMES =
  JP_TAX_CHOICES_2026.find((each) => each.key === "assets.write_off")
    ?.options ?? [];

function classNameOf(code: string | null): string {
  const found = CLASSES.find((each) => each.code === code);
  return found === undefined ? (code ?? "") : accountName(found);
}

type AssetForm = Readonly<{
  name: string;
  classCode: string;
  acquiredOn: string;
  /** Null while the first day of use is the day that the shop got the asset. */
  inUseOn: string | null;
  cost: string;
  /** Null while the first rule of the list is the choice. */
  rule: BooksAssetRule | null;
  /** The purchase that the form came from, or null. */
  purchase: Purchase | null;
}>;

function emptyForm(today: string): AssetForm {
  return {
    name: "",
    classCode: "",
    acquiredOn: today,
    inUseOn: null,
    cost: "",
    rule: null,
    purchase: null,
  };
}

/**
 * The rules of the asset in the form, the largest write-off of the first
 * year first, or null while a field that they need is missing or wrong.
 */
function optionsOf(
  form: AssetForm,
  view: SetUpBooks,
  assets: BooksAssetsView,
): Readonly<{
  cost: number;
  inUseOn: string;
  list: BooksAssetOption[];
}> | null {
  const cost = wholeYen(form.cost);
  const inUseOn = form.inUseOn ?? form.acquiredOn;
  if (
    form.classCode === "" ||
    cost === null ||
    cost < 1 ||
    form.acquiredOn === "" ||
    inUseOn < form.acquiredOn
  )
    return null;
  const year = booksAssetUseYear(view.books, inUseOn);
  return {
    cost,
    inUseOn,
    // A first use before the first year of the books has no year to count.
    list:
      year.months < 1
        ? []
        : booksAssetOptions({
            form: view.books.form,
            classCode: form.classCode,
            cost,
            acquiredOn: form.acquiredOn,
            inUseOn,
            year,
            smallAssetTotal:
              year.year === assets.year.year ? assets.smallAssetTotal : 0,
          }),
  };
}

type AssetChange =
  | Readonly<{ kind: "add"; request: BooksAssetRequest }>
  | Readonly<{ kind: "retire"; assetId: string; date: string }>
  | Readonly<{ kind: "writeOff" }>;

export function AssetsSheet(
  props: Readonly<{
    organisationId: string;
    view: SetUpBooks;
    month: string;
    /** Whether the controls that write show (not in the demo). */
    live: boolean;
    /** Counts the changes of the books, from the room and from this page. */
    changes: number;
    /** The books changed: the workbook reads them again. */
    onChanged: () => void;
  }>,
): React.ReactNode {
  const { organisationId, view } = props;
  const messages = useMessages(BOOKS_MESSAGES);
  const text = messages.assets;
  const year = ledgerBusinessYear(view.books, props.month).year;
  const today = calendarDay(Date.now(), view.timeZone);
  const reader = React.useCallback(
    (signal: AbortSignal) => readBooksAssets(organisationId, year, signal),
    [organisationId, year],
  );
  const read = useLatestRead(reader, { reloadOn: props.changes });
  const [form, setForm] = React.useState<AssetForm>(() => emptyForm(today));
  const [retiring, setRetiring] = React.useState<Readonly<{
    assetId: string;
    date: string;
  }> | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  /** The words of the notice of a change that the books accepted. */
  const write = useMutation(
    async (change: AssetChange, key: string): Promise<string> => {
      switch (change.kind) {
        case "add":
          await addBooksAsset(organisationId, change.request, key);
          return text.added;
        case "retire":
          await retireBooksAsset(
            organisationId,
            change.assetId,
            change.date,
            key,
          );
          return text.retiredNotice;
        case "writeOff":
          return text.writeOffPosted(
            await postYearWriteOff(organisationId, year, key),
          );
      }
    },
  );
  React.useEffect(() => {
    setNotice(null);
    setRetiring(null);
  }, [year]);
  const send = (
    key: typeof ADD | typeof RETIRE | typeof WRITE_OFF,
    change: AssetChange,
    after: () => void,
  ) => {
    setNotice(null);
    void write.run(key, change).then((outcome) => {
      if (outcome.kind !== "done") return;
      after();
      setNotice(outcome.value);
      props.onChanged();
    });
  };

  if (read.read.kind === "failed")
    return (
      <p className="error-text" role="alert">
        {failureText(read.read.error, messages)}
      </p>
    );
  if (read.read.kind !== "ready")
    return <PageSkeleton label={messages.loading} />;
  const assets = read.read.value;
  const yen = (amount: number) => money(view, amount);
  const ruleName = (rule: BooksAssetRule | null): string => {
    const named = RULE_NAMES.find((each) => each.code === rule);
    if (named !== undefined) return accountName(named);
    return rule === "deferred" ? text.deferredRule : (rule ?? "");
  };
  /** What the year takes of an asset: the posted amount, else the limit. */
  const writeOffOf = (row: BooksAssetRow): number =>
    row.writeOff === null ? 0 : (row.writeOff.posted ?? row.writeOff.limit);
  const sum = (amount: (row: BooksAssetRow) => number): string =>
    yen(assets.assets.reduce((total, row) => total + amount(row), 0));
  // The key of a row's cells for the other people (Plan 111): its id.
  const keyOf = (row: BooksAssetRow) => `asset:${row.assetId}`;
  const columns = [
    sheetColumn<BooksAssetRow>("name", text.columns.name, (row) => row.name, {
      keyOf,
      width: 140,
      minWidth: 120,
    }),
    sheetColumn<BooksAssetRow>(
      "class",
      text.columns.assetClass,
      (row) => (
        <span className="books-cell-text">{classNameOf(row.classCode)}</span>
      ),
      { keyOf, width: 120, minWidth: 100 },
    ),
    sheetColumn<BooksAssetRow>(
      "rule",
      text.columns.rule,
      (row) => <span className="books-cell-text">{ruleName(row.rule)}</span>,
      { keyOf, width: 120, minWidth: 100 },
    ),
    sheetColumn<BooksAssetRow>(
      "inUse",
      text.columns.inUse,
      (row) => dateWords(row.inUseOn),
      { keyOf, width: 116 },
    ),
    amountColumn<BooksAssetRow>(
      view,
      "cost",
      text.columns.cost,
      (row) => row.cost,
      { keyOf, balance: true, width: AMOUNT_WIDTH },
    ),
    amountColumn<BooksAssetRow>(
      view,
      "opening",
      text.columns.opening,
      (row) => row.writeOff?.openingBookValue ?? null,
      { keyOf, balance: true, width: AMOUNT_WIDTH },
    ),
    sheetColumn<BooksAssetRow>(
      "writeOff",
      text.columns.writeOff,
      (row) =>
        row.writeOff === null
          ? ""
          : row.writeOff.posted !== null
            ? yen(row.writeOff.posted)
            : row.writeOff.limit === 0
              ? yen(0)
              : text.notPosted(yen(row.writeOff.limit)),
      { keyOf, width: 168, align: "end" },
    ),
    amountColumn<BooksAssetRow>(
      view,
      "closing",
      text.columns.closing,
      (row) => row.writeOff?.closingBookValue ?? null,
      { keyOf, balance: true, width: AMOUNT_WIDTH },
    ),
    sheetColumn<BooksAssetRow>(
      "state",
      text.columns.state,
      (row) => (
        <span className="books-cell-text">
          {row.state === "retired"
            ? text.retired(dateWords(row.retiredOn ?? row.inUseOn))
            : text.inUse}
        </span>
      ),
      { keyOf, width: 120, minWidth: 90 },
    ),
  ];
  const canPost =
    props.live &&
    assets.year.ended &&
    assets.year.state === "open" &&
    assets.assets.some(
      (row) =>
        row.writeOff !== null &&
        row.writeOff.limit > 0 &&
        row.writeOff.posted === null,
    );
  const writeOffState = write.state(WRITE_OFF);
  const retireState = write.state(RETIRE);
  const retireRow = assets.assets.find(
    (each) => each.assetId === retiring?.assetId,
  );
  const label = text.label(
    monthWords(assets.year.firstMonth),
    monthWords(assets.year.lastMonth),
  );
  const addState = write.state(ADD);

  return (
    <div className="books-sheet books-assets">
      <div className="books-sheet-tools">
        {assets.smallAssetLimit === null ? null : (
          <p className="books-muted">
            {text.smallRoom(
              yen(assets.smallAssetTotal),
              yen(assets.smallAssetLimit),
            )}
          </p>
        )}
        <span className="books-sheet-name">{label}</span>
        {canPost ? (
          <Button
            variant="secondary"
            disabled={write.busy}
            title={text.postWriteOffTitle}
            onClick={() => send(WRITE_OFF, { kind: "writeOff" }, () => {})}
          >
            {writeOffState.kind === "running"
              ? text.postingWriteOff
              : text.postWriteOff}
          </Button>
        ) : null}
      </div>
      {notice === null ? null : (
        <p className="books-notice" role="status">
          {notice}
        </p>
      )}
      {writeOffState.kind === "failed" ? (
        <p className="error-text" role="alert">
          {failureText(writeOffState.error, messages)}
        </p>
      ) : null}
      <div className="books-grid-frame">
        <SheetGrid
          label={label}
          className="books-grid"
          rows={assets.assets}
          rowId={keyOf}
          rowLabel={(row) => row.name}
          columns={columns}
          hideCalculations
          emptyTitle={text.empty}
          {...(props.live
            ? {
                actions: [
                  {
                    id: "retire",
                    label: text.retire,
                    available: (row: BooksAssetRow) => row.state === "in_use",
                    onSelect: (row: BooksAssetRow) => {
                      write.reset(RETIRE);
                      setNotice(null);
                      setRetiring({ assetId: row.assetId, date: today });
                    },
                  },
                ],
              }
            : {})}
          summaryRows={[
            {
              id: "total",
              cell: (column) =>
                column === "name"
                  ? text.total
                  : column === "cost"
                    ? sum((row) => row.cost)
                    : column === "opening"
                      ? sum((row) => row.writeOff?.openingBookValue ?? 0)
                      : column === "writeOff"
                        ? sum(writeOffOf)
                        : column === "closing"
                          ? sum((row) => row.writeOff?.closingBookValue ?? 0)
                          : "",
            },
          ]}
        />
      </div>
      {retiring === null || retireRow === undefined ? null : (
        <div className="books-fields">
          <b>{retireRow.name}</b>
          <div className="books-labelled">
            <span className="books-field-label">{text.retireOn}</span>
            <DateField
              label={text.retireOn}
              value={retiring.date}
              min={retireRow.inUseOn}
              disabled={write.busy}
              onChange={(date) => setRetiring({ ...retiring, date })}
            />
          </div>
          <Button
            variant="primary"
            disabled={write.busy || retiring.date === ""}
            onClick={() =>
              send(RETIRE, { kind: "retire", ...retiring }, () =>
                setRetiring(null),
              )
            }
          >
            {retireState.kind === "running" ? text.retiring : text.retire}
          </Button>
          <Button
            variant="secondary"
            disabled={write.busy}
            onClick={() => setRetiring(null)}
          >
            {text.cancel}
          </Button>
          {retireState.kind === "failed" ? (
            <span className="error-text" role="alert">
              {failureText(retireState.error, messages)}
            </span>
          ) : null}
        </div>
      )}
      {assets.purchases.length === 0 ? null : (
        <PurchasesGrid
          view={view}
          purchases={assets.purchases}
          disabled={write.busy}
          add={(purchase) => {
            write.reset(ADD);
            setNotice(null);
            setForm({
              ...emptyForm(today),
              name: purchase.memo.slice(0, 120),
              acquiredOn: purchase.bookDate,
              cost: String(purchase.amount),
              purchase,
            });
          }}
        />
      )}
      <AssetFormBand
        view={view}
        assets={assets}
        form={form}
        live={props.live}
        busy={write.busy}
        adding={addState.kind === "running"}
        error={
          addState.kind === "failed"
            ? failureText(addState.error, messages)
            : null
        }
        ruleName={ruleName}
        change={(next) => {
          write.reset(ADD);
          setForm((current) => ({ ...current, ...next }));
        }}
        clear={() => setForm(emptyForm(today))}
        submit={(request) =>
          send(ADD, { kind: "add", request }, () => setForm(emptyForm(today)))
        }
      />
    </div>
  );
}

/** The purchases on an asset account that no asset names yet. */
function PurchasesGrid(
  props: Readonly<{
    view: SetUpBooks;
    purchases: readonly Purchase[];
    disabled: boolean;
    add: (purchase: Purchase) => void;
  }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).assets;
  const { view } = props;
  const names = text.purchaseColumns;
  const keyOf = (row: Purchase) =>
    `asset-purchase:${row.entryId}:${row.accountCode}`;
  const columns = [
    sheetColumn<Purchase>(
      "date",
      names.date,
      (row) => dateWords(row.bookDate),
      { keyOf, width: 124 },
    ),
    sheetColumn<Purchase>(
      "memo",
      names.memo,
      (row) => (
        <span className="books-memo">
          <span className="books-memo-text">{row.memo}</span>
          <span className="books-muted">{row.counterparty}</span>
        </span>
      ),
      { keyOf, minWidth: 240 },
    ),
    sheetColumn<Purchase>(
      "account",
      names.account,
      (row) => accountLabel(view, row.accountCode),
      { keyOf, minWidth: 170 },
    ),
    amountColumn<Purchase>(view, "amount", names.amount, (row) => row.amount, {
      keyOf,
    }),
    sheetColumn<Purchase>(
      "action",
      names.action,
      (row) => (
        <Button
          variant="link"
          disabled={props.disabled}
          aria-label={text.addFromOf(row.memo)}
          onClick={() => props.add(row)}
        >
          {text.addFrom}
        </Button>
      ),
      { keyOf, width: 170 },
    ),
  ];
  return (
    <section className="books-close-posts" aria-label={text.purchases}>
      <h3 className="books-close-title">{text.purchases}</h3>
      <p className="books-muted">{text.purchasesDetail}</p>
      <div className="books-grid-frame">
        <SheetGrid
          label={text.purchases}
          className="books-grid"
          rows={[...props.purchases]}
          rowId={keyOf}
          rowLabel={(row) => row.memo}
          columns={columns}
          hideCalculations
        />
      </div>
    </section>
  );
}

/**
 * The form of a new asset: its name, its class, the two days and the cost,
 * then the rules that the law allows for it. The first rule is the choice
 * until the person takes another one.
 */
function AssetFormBand(
  props: Readonly<{
    view: SetUpBooks;
    assets: BooksAssetsView;
    form: AssetForm;
    live: boolean;
    busy: boolean;
    adding: boolean;
    error: string | null;
    ruleName: (rule: BooksAssetRule | null) => string;
    change: (next: Partial<AssetForm>) => void;
    clear: () => void;
    submit: (request: BooksAssetRequest) => void;
  }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).assets;
  const { view, form, busy } = props;
  const options = optionsOf(form, view, props.assets);
  const chosen =
    options?.list.find((each) => each.rule === form.rule) ?? options?.list[0];
  const name = form.name.trim();
  const request: BooksAssetRequest | null =
    options === null ||
    chosen === undefined ||
    chosen.rule === "expense" ||
    name === ""
      ? null
      : {
          name,
          classCode: form.classCode,
          rule: chosen.rule,
          cost: options.cost,
          acquiredOn: form.acquiredOn,
          inUseOn: options.inUseOn,
          ...(form.purchase === null
            ? {}
            : {
                sourceEntryId: form.purchase.entryId,
                fromAccountCode: form.purchase.accountCode,
              }),
        };
  const classes = CLASSES.filter(
    (each) =>
      !("forms" in each) ||
      each.forms.some((formOf) => formOf === view.books.form),
  ).map((each) => ({ value: each.code, label: accountName(each) }));
  return (
    <form
      className="books-asset-form"
      aria-label={text.formTitle}
      onSubmit={(event) => {
        event.preventDefault();
        if (request !== null && !busy && props.live) props.submit(request);
      }}
    >
      <h3 className="books-close-title">{text.formTitle}</h3>
      <p className="books-muted">{text.formDetail}</p>
      {form.purchase === null ? null : (
        <p className="books-band-actions">
          <span className="books-muted">
            {text.fromPurchase(
              dateWords(form.purchase.bookDate),
              form.purchase.memo,
            )}
          </span>
          <Button variant="link" disabled={busy} onClick={props.clear}>
            {text.clear}
          </Button>
        </p>
      )}
      <div className="books-fields">
        <label className="books-labelled books-labelled-wide">
          <span className="books-field-label">{text.name}</span>
          <input
            className="books-field"
            value={form.name}
            maxLength={120}
            placeholder={text.nameHint}
            disabled={busy}
            onChange={(event) => props.change({ name: event.target.value })}
          />
        </label>
        <div className="books-labelled books-labelled-wide">
          <span className="books-field-label">{text.assetClass}</span>
          <Select.Search
            items={classes}
            value={form.classCode === "" ? null : form.classCode}
            onValueChange={(classCode) =>
              props.change({ classCode, rule: null })
            }
            placeholder={text.chooseClass}
            searchPlaceholder={text.searchClasses}
            emptyLabel={text.noClass}
            disabled={busy}
            aria-label={text.assetClass}
          />
        </div>
      </div>
      <div className="books-fields">
        <div className="books-labelled">
          <span className="books-field-label">{text.acquiredOn}</span>
          <DateField
            label={text.acquiredOn}
            value={form.acquiredOn}
            disabled={busy}
            onChange={(acquiredOn) => props.change({ acquiredOn, rule: null })}
          />
        </div>
        <div className="books-labelled">
          <span className="books-field-label">{text.inUseOn}</span>
          <DateField
            label={text.inUseOn}
            value={form.inUseOn ?? form.acquiredOn}
            min={form.acquiredOn}
            disabled={busy}
            onChange={(inUseOn) => props.change({ inUseOn, rule: null })}
          />
        </div>
        <label className="books-labelled">
          <span className="books-field-label">{text.cost}</span>
          <input
            className="books-field books-amount-input"
            value={form.cost}
            inputMode="numeric"
            placeholder="¥"
            disabled={busy}
            onChange={(event) =>
              props.change({ cost: event.target.value, rule: null })
            }
          />
        </label>
      </div>
      {options === null ? null : chosen === undefined ? (
        <p className="books-muted">{text.noOption}</p>
      ) : (
        <ChoiceCards
          label={text.rules}
          options={options.list.map((each) => ({
            value: each.rule,
            label: props.ruleName(each.rule),
            detail: text.option(money(view, each.firstYear), each.lifeYears),
          }))}
          value={chosen.rule}
          disabled={busy}
          onChange={(rule) => props.change({ rule })}
        />
      )}
      {chosen?.rule === "expense" ? (
        <p className="books-muted">{text.expenseOnly}</p>
      ) : null}
      <div className="books-band-actions">
        {props.live ? (
          <Button
            type="submit"
            variant="primary"
            disabled={request === null || busy}
          >
            {props.adding ? text.adding : text.add}
          </Button>
        ) : (
          <span className="books-muted">{text.demo}</span>
        )}
        {props.error === null ? null : (
          <span className="error-text" role="alert">
            {props.error}
          </span>
        )}
      </div>
    </form>
  );
}
