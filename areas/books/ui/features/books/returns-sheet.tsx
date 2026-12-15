import React from "react";
import {
  rulesOn as consumptionRulesOn,
  defaultPurchaseUse,
  smallIssuerRuleOn,
  type SmallIssuerRule,
} from "@kiji-kinetics/area-books-contract/ui/consumption-tax";
import {
  soleBlueDeduction,
  type SoleFilingRoute,
} from "@kiji-kinetics/area-books-contract/ui/sole-return";
import {
  booksPaperLayoutOf,
  type BooksPaperPeriod,
} from "@kiji-kinetics/area-books-contract/ui/tax-paper";
import {
  JP_COMPANY_TAX_FORMS,
  JP_SOLE_PROPRIETOR_TAX_FORMS,
} from "@kiji-kinetics/area-books-contract/ui/tax-forms-jp";
import {
  BOOKS_PURCHASE_USES,
  type BooksPurchaseUse,
  type BooksPurchaseUseRow,
  type BooksReturnBox,
  type BooksReturnForm,
  type BooksReturnView,
  type BooksReturnWay,
  type BooksYearFacts,
} from "@kiji-kinetics/area-books-contract/ui/tax-return";
import {
  ledgerBusinessYear,
  ledgerLastDay,
} from "@kiji-kinetics/ledger-contracts";
import { controlRefusalCode } from "@kiji-kinetics/control/portal/control-client";
import {
  Button,
  ButtonLink,
  SegmentedChoice,
  Select,
  SheetGrid,
  useLatestRead,
  useMutation,
} from "@kiji-kinetics/ui/index";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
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
  BOOKS_RETURNS,
  postYearTaxEntries,
  readBooksReturn,
  readBooksYearFiles,
  readPaperBlank,
  readBooksYearFacts,
  saveBooksYearFacts,
  yearFilePath,
  type BooksReturnName,
  type BooksYearFactsPart,
} from "./requests";
import { sheetColumn } from "./sheet-columns";
import { RuleSource } from "./year-sheet";

/*
 * The Returns sheet of the Books workbook (Plan 113 phases 4 to 9): the tax
 * returns of the business year of the month, in the order that a shop fills
 * them: the consumption tax, the corporate tax, the Tokyo return; for a sole
 * proprietor, the consumption tax and the income tax. A return
 * is its totals, its due date and each form as a grid of its boxes, as the
 * tax office prints them; a box shows the amounts that it comes from and the
 * source of its rule. Print gives one form as a plain sheet. Under the
 * return are the facts of the year that the books do not hold, and the post
 * of the tax entries of the year end. The demo saves and posts nothing.
 */

const FACTS = "facts";
const ENTRIES = "entries";

/** The largest amount that a fact of a year takes. */
const FACT_LIMIT = 1_000_000_000_000;

type ReturnsChange =
  | Readonly<{ kind: "facts"; part: BooksYearFactsPart }>
  | Readonly<{ kind: "entries" }>;

/** The facts that a person types as amounts or classes, by their section. */
type ConsumptionFact = Exclude<
  keyof BooksYearFacts["consumption"],
  | "simplifiedClassBySubAccount"
  | "purchaseUseByAccount"
  | "baseSales"
  | "smallIssuer"
>;
type PurchaseUseFacts = BooksYearFacts["consumption"]["purchaseUseByAccount"];
/** The facts of the base period and of the special rule of a small invoice issuer. */
type SmallIssuerFacts = Pick<
  BooksYearFacts["consumption"],
  "baseSales" | "smallIssuer"
>;
const SMALL_ISSUER_ANSWERS = [
  "unknown",
  "yes",
  "no",
] as const satisfies readonly SmallIssuerFacts["smallIssuer"][];
type CorporateFact = keyof BooksYearFacts["corporate"];

/** One field of a facts form: an amount in yen, or a business class. */
type FactField<Key extends string> = Readonly<{
  key: Key;
  label: string;
  businessClass?: true;
}>;

/** The facts of the Tokyo return: its interim taxes and the staff count. */
const LOCAL_FACTS = [
  "interimInhabitant",
  "interimPerCapita",
  "interimEnterprise",
  "interimSpecialBusiness",
  "staffCount",
] as const satisfies readonly CorporateFact[];

const ROUTES = [
  "e_filing",
  "e_filing_digital_books",
  "paper",
] as const satisfies readonly SoleFilingRoute[];

/** The forms of both lists, for the English name and the link of a form. */
const TAX_FORMS = [...JP_COMPANY_TAX_FORMS, ...JP_SOLE_PROPRIETOR_TAX_FORMS];

const CORPORATE_FACTS = [
  "interimCorporate",
  "interimLocalCorporate",
  "interimDefence",
  ...LOCAL_FACTS,
  "withheldIncomeTax",
  "entertainmentDining",
] as const satisfies readonly CorporateFact[];

export function ReturnsSheet(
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
  const text = messages.returns;
  const business = ledgerBusinessYear(view.books, props.month);
  const { year } = business;
  const [name, setName] = React.useState<BooksReturnName>("consumption");
  const returnRead = useLatestRead(
    React.useCallback(
      (signal: AbortSignal) =>
        readBooksReturn(organisationId, year, name, signal),
      [organisationId, year, name],
    ),
    { reloadOn: props.changes },
  );
  const factsRead = useLatestRead(
    React.useCallback(
      (signal: AbortSignal) => readBooksYearFacts(organisationId, year, signal),
      [organisationId, year],
    ),
    { reloadOn: props.changes },
  );
  /** The words of a change that the books accepted, at its control. */
  const [notice, setNotice] = React.useState<Readonly<{
    at: typeof FACTS | typeof ENTRIES;
    text: string;
  }> | null>(null);
  const write = useMutation(
    async (change: ReturnsChange, key: string): Promise<string> => {
      if (change.kind === "entries")
        return text.entries.posted(
          await postYearTaxEntries(organisationId, year, key),
        );
      await saveBooksYearFacts(organisationId, year, change.part, key);
      return text.facts.saved;
    },
  );
  React.useEffect(() => setNotice(null), [year, name]);

  /** Saves one part of the facts; true when the return shows them. */
  const saveFacts = async (part: BooksYearFactsPart): Promise<boolean> => {
    setNotice(null);
    const outcome = await write.run(FACTS, { kind: "facts", part });
    if (outcome.kind !== "done") return false;
    // A return is a calculation on the facts: both read again.
    await Promise.all([factsRead.reload(), returnRead.reload()]);
    setNotice({ at: FACTS, text: outcome.value });
    return true;
  };
  const postEntries = () => {
    setNotice(null);
    void write.run(ENTRIES, { kind: "entries" }).then((outcome) => {
      if (outcome.kind !== "done") return;
      setNotice({ at: ENTRIES, text: outcome.value });
      props.onChanged();
    });
  };

  const yearLabel = messages.year.label(
    monthWords(business.firstMonth),
    monthWords(business.lastMonth),
  );
  const periodStart = `${business.firstMonth}-01`;
  // The rates and the limits of the consumption tax, from the rule table.
  const rules = consumptionRulesOn(periodStart);
  const shown = returnRead.read.kind === "ready" ? returnRead.read.value : null;
  const facts = factsRead.read.kind === "ready" ? factsRead.read.value : null;
  const factsState = write.state(FACTS);
  const entriesState = write.state(ENTRIES);
  // The tax entries have the date of the last day of the year: a closed
  // month takes no entry.
  const lastMonthClosed =
    view.periods.find((each) => each.month === business.lastMonth)?.state ===
    "closed";
  const company = view.books.form === "company";

  const factsForm = (): React.ReactNode => {
    // The facts change a return that Pantry calculates, and no other one: a
    // consumption tax return out of scope can still use the special rule.
    // The return of depreciable assets takes no fact.
    const calculated =
      shown?.state === "ready" ||
      (name === "consumption" && shown?.ways !== undefined);
    if (!calculated || facts === null || name === "assets") return null;
    const words = text.facts;
    const shared = {
      live: props.live,
      busy: write.busy,
      saving: factsState.kind === "running",
      error:
        factsState.kind === "failed"
          ? failureText(factsState.error, messages)
          : null,
      notice: notice?.at === FACTS ? notice.text : null,
      edited: () => {
        write.reset(FACTS);
        setNotice(null);
      },
      classes: words.classes.map((className, index) => ({
        value: String(index + 1),
        label: words.classLabel(
          className,
          rules?.deemedRates.get(index + 1) ?? null,
        ),
      })),
    };
    if (name === "income")
      return (
        <RouteForm
          key={year}
          {...shared}
          view={view}
          lastMonth={business.lastMonth}
          stored={facts.facts.sole.route}
          save={(route) => saveFacts({ sole: { route } })}
        />
      );
    if (name === "consumption") {
      const [reduced, standard] = rules?.rates ?? [];
      const reducedRate =
        reduced === undefined ? words.reducedRate : `${reduced.whole / 100}%`;
      const standardRate =
        standard === undefined
          ? words.standardRate
          : `${standard.whole / 100}%`;
      const fields: FactField<ConsumptionFact>[] = [
        { key: "interimNational", label: words.fields.interimNational },
        { key: "interimLocal", label: words.fields.interimLocal },
        { key: "badDebtsReduced", label: words.badDebts(reducedRate) },
        { key: "badDebtsStandard", label: words.badDebts(standardRate) },
        {
          key: "badDebtRecoveriesReduced",
          label: words.badDebtRecoveries(reducedRate),
        },
        {
          key: "badDebtRecoveriesStandard",
          label: words.badDebtRecoveries(standardRate),
        },
      ];
      // Only the simplified method reads the business class of the sales.
      if (view.books.taxMethod === "simplified")
        fields.push(
          {
            key: "simplifiedClassReduced",
            label: words.businessClass(reducedRate),
            businessClass: true,
          },
          {
            key: "simplifiedClassStandard",
            label: words.businessClass(standardRate),
            businessClass: true,
          },
        );
      return (
        <>
          <FactsForm
            key={`${year}:${name}`}
            {...shared}
            title={words.titles.consumption}
            question={words.question}
            fields={fields}
            stored={facts.facts.consumption}
            save={(consumption) => saveFacts({ consumption })}
          />
          <SmallIssuerForm
            key={`${year}:small-issuer`}
            {...shared}
            view={view}
            rule={smallIssuerRuleOn(periodStart, view.books.form)}
            stored={facts.facts.consumption}
            save={(consumption) => saveFacts({ consumption })}
          />
          {/* The form shows when an account has purchases to give a use. */}
          {shown === null ||
          shown.purchaseUses === undefined ||
          shown.purchaseUses.length === 0 ? null : (
            <PurchaseUsesForm
              key={`${year}:purchase-uses`}
              {...shared}
              view={view}
              ratio={salesRatio(shown)}
              rows={shown.purchaseUses}
              stored={facts.facts.consumption.purchaseUseByAccount}
              save={(purchaseUseByAccount) =>
                saveFacts({ consumption: { purchaseUseByAccount } })
              }
            />
          )}
        </>
      );
    }
    return (
      <FactsForm
        key={`${year}:${name}`}
        {...shared}
        title={words.titles[name]}
        fields={(name === "local" ? LOCAL_FACTS : CORPORATE_FACTS).map(
          (key) => ({ key, label: words.fields[key] }),
        )}
        stored={facts.facts.corporate}
        save={(corporate) => saveFacts({ corporate })}
      />
    );
  };

  // What the person types or posts for the year comes before the forms.
  const inputs = (
    <>
      {factsForm()}
      <section className="books-asset-form" aria-label={text.entries.title}>
        <h3 className="books-close-title">{text.entries.title}</h3>
        <p className="books-muted">
          {text.entries.detail(
            company,
            dateWords(ledgerLastDay(business.lastMonth)),
          )}
        </p>
        <div className="books-band-actions">
          {props.live ? (
            <Button
              variant="secondary"
              disabled={write.busy || lastMonthClosed}
              onClick={postEntries}
            >
              {entriesState.kind === "running"
                ? text.entries.posting
                : text.entries.post}
            </Button>
          ) : (
            <span className="books-muted">{text.entries.demo}</span>
          )}
          {lastMonthClosed ? (
            <span className="books-muted">{text.entries.closed}</span>
          ) : null}
          {notice?.at === ENTRIES ? (
            <span className="books-notice" role="status">
              {notice.text}
            </span>
          ) : null}
          {entriesState.kind === "failed" ? (
            <span className="error-text" role="alert">
              {controlRefusalCode(entriesState.error) === "period_closed"
                ? text.entries.closed
                : failureText(entriesState.error, messages)}
            </span>
          ) : null}
        </div>
      </section>
    </>
  );

  return (
    <div className="books-sheet books-returns">
      <div className="books-returns-kinds">
        <SegmentedChoice
          label={text.choice}
          options={BOOKS_RETURNS[view.books.form].map((each) => ({
            value: each,
            label: text.kinds[each],
          }))}
          value={name}
          onChange={setName}
        />
      </div>
      {shown !== null ? (
        <ReturnBody
          key={name}
          organisationId={organisationId}
          live={props.live}
          view={view}
          name={name}
          shown={shown}
          yearLabel={yearLabel}
          ruleDate={periodStart}
          period={{
            firstDay: periodStart,
            lastDay: ledgerLastDay(business.lastMonth),
          }}
          inputs={inputs}
        />
      ) : (
        <>
          {returnRead.read.kind === "failed" ? (
            <p className="error-text" role="alert">
              {failureText(returnRead.read.error, messages)}
            </p>
          ) : (
            <PageSkeleton label={messages.loading} />
          )}
          {inputs}
        </>
      )}
      {name === "corporate" && shown?.state === "ready" ? (
        props.live ? (
          <EtaxFiles
            organisationId={organisationId}
            year={year}
            changes={props.changes}
          />
        ) : (
          <section className="books-asset-form" aria-label={text.files.title}>
            <h3 className="books-close-title">{text.files.title}</h3>
            <p className="books-muted">{text.files.demo}</p>
          </section>
        )
      ) : null}
    </div>
  );
}

type StopReason = keyof (typeof BOOKS_MESSAGES)["en"]["returns"]["outOfScope"];

/**
 * One return: the sentence of a return with no forms, else its totals and
 * its due date, then the inputs of the year (the facts and the year-end
 * entries), then its forms, one at a time with a switch. The form that a
 * person prints is a plain sheet beside them, which only the print shows.
 */
function ReturnBody(
  props: Readonly<{
    organisationId: string;
    /** Whether the filled PDF shows (not in the demo). */
    live: boolean;
    view: SetUpBooks;
    name: BooksReturnName;
    shown: BooksReturnView;
    yearLabel: string;
    /** The first day of the tax period: the date of the rule rows. */
    ruleDate: string;
    /** The tax period: a form of the tax office is for some periods only. */
    period: BooksPaperPeriod;
    /** The facts and the year-end entries, after the totals. */
    inputs: React.ReactNode;
  }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).returns;
  const { view, shown } = props;
  /** The form that shows, by its place in the return. */
  const [formAt, setFormAt] = React.useState(0);
  const [printing, setPrinting] = React.useState<Readonly<{
    form: BooksReturnForm;
  }> | null>(null);
  // The filled PDF of one form: the blank of the tax office with the boxes.
  const [paper, setPaper] = React.useState<PaperState | null>(null);
  React.useEffect(() => setPaper(null), [shown]);
  const fillPaper = (index: number, form: BooksReturnForm) => {
    const layout = paperLayoutOf(shown, form, props.period);
    if (layout === undefined) return;
    setPaper({ index, kind: "running" });
    void (async () => {
      try {
        const blank = await readPaperBlank(
          props.organisationId,
          layout,
          new AbortController().signal,
        );
        const { downloadBooksPaper } = await import("./paper-download");
        const fill = await downloadBooksPaper(
          await blank.arrayBuffer(),
          layout,
          form,
          shown.year,
        );
        setPaper({ index, kind: "done", hand: fill.hand });
      } catch (error) {
        setPaper({ index, kind: "failed", error });
      }
    })();
  };
  // The print sheet is on the page while the browser prints, and no longer.
  React.useEffect(() => {
    if (printing === null) return undefined;
    const done = () => setPrinting(null);
    window.addEventListener("afterprint", done);
    window.print();
    return () => window.removeEventListener("afterprint", done);
  }, [printing]);

  if (shown.state === "not_needed")
    return (
      <>
        <p className="books-return-stop">
          {props.name === "assets" ? text.noAssets : text.notNeeded}
        </p>
        {props.inputs}
      </>
    );
  if (shown.state === "out_of_scope") {
    const reason: StopReason =
      shown.reason === null || shown.reason === "exempt"
        ? "form_not_supported"
        : shown.reason;
    return (
      <>
        <p className="books-return-stop">{text.outOfScope[reason]}</p>
        {props.inputs}
        {shown.ways === undefined ? null : (
          <WaysList view={view} ways={shown.ways} />
        )}
      </>
    );
  }
  // A return of another year can have fewer forms: the last one shows.
  const at = Math.min(formAt, shown.forms.length - 1);
  const form = shown.forms[at];
  return (
    <>
      <dl className="books-return-totals">
        {shown.totals.map((total) => (
          <React.Fragment key={total.code}>
            <dt>{accountName(total)}</dt>
            <dd>{money(view, Math.abs(total.amount))}</dd>
            <dd className="books-muted">
              {total.amount < 0
                ? text.refund
                : total.amount > 0
                  ? text.toPay
                  : null}
            </dd>
          </React.Fragment>
        ))}
        {shown.dueDate === null ? null : (
          <>
            <dt>{text.dueDate}</dt>
            <dd>{dateWords(shown.dueDate)}</dd>
            <dd />
          </>
        )}
      </dl>
      {props.inputs}
      {shown.ways === undefined ? null : (
        <WaysList view={view} ways={shown.ways} />
      )}
      <div className="books-return-forms">
        {shown.forms.length < 2 ? null : (
          <SegmentedChoice
            label={text.forms}
            options={shown.forms.map((each, index) => ({
              value: String(index),
              label: each.numberJa,
            }))}
            value={String(at)}
            onChange={(value) => setFormAt(Number(value))}
          />
        )}
        <p className="books-muted">{text.copy[props.name]}</p>
      </div>
      {form === undefined ? null : (
        <FormGrid
          key={`${form.code}:${at}`}
          view={view}
          form={form}
          ruleDate={props.ruleDate}
          print={() => setPrinting({ form })}
          paper={
            props.live && paperLayoutOf(shown, form, props.period) !== undefined
              ? {
                  fill: () => fillPaper(at, form),
                  state: paper?.index === at ? paper : null,
                  busy: paper?.kind === "running",
                }
              : null
          }
        />
      )}
      {printing === null ? null : (
        <section className="books-return-print">
          <h2 lang="ja">{formTitle(printing.form)}</h2>
          <p>{props.yearLabel}</p>
          <table>
            <thead>
              <tr>
                <th>{text.columns.box}</th>
                <th>{text.columns.name}</th>
                <th>{text.columns.amount}</th>
              </tr>
            </thead>
            <tbody>
              {printing.form.boxes.map((box, index) => (
                <tr key={index}>
                  <td lang="ja">{box.box}</td>
                  <td lang="ja">{box.nameJa}</td>
                  <td>{boxValue(view, box)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}

/**
 * The layout of the filled PDF of a form. A return by the special rule of a
 * small invoice issuer has none yet: no layout holds 付表6 or the mark of
 * the rule on 第一表 (G34, G40), so the person prints the plain sheet.
 */
function paperLayoutOf(
  shown: BooksReturnView,
  form: BooksReturnForm,
  period: Parameters<typeof booksPaperLayoutOf>[2],
): ReturnType<typeof booksPaperLayoutOf> {
  return shown.forms.some((each) => each.code === "consumption_schedule_6")
    ? undefined
    : booksPaperLayoutOf(shown, form, period);
}

/** The number and the name of a form, as the tax office prints them. */
function formTitle(form: BooksReturnForm): string {
  return form.numberJa === form.nameJa
    ? form.nameJa
    : `${form.numberJa} ${form.nameJa}`;
}

/** What a box holds: its amount, or its value that is not yen. */
function boxValue(view: SetUpBooks, box: BooksReturnBox): React.ReactNode {
  return box.amount === null ? (
    <span lang="ja">{box.text ?? ""}</span>
  ) : (
    money(view, box.amount)
  );
}

type BoxRow = Readonly<{ id: string; box: BooksReturnBox }>;

/** The filled PDF of one form of a return, by its place in the return. */
type PaperState = Readonly<
  | { index: number; kind: "running" }
  | { index: number; kind: "done"; hand: readonly BooksReturnBox[] }
  | { index: number; kind: "failed"; error: unknown }
>;

/**
 * One form as a read-only grid: each box in the order of the form, also a
 * box of zero, because the person copies the whole form. The formula cell
 * has the amounts that the box comes from and the sources of its rule.
 */
function FormGrid(
  props: Readonly<{
    view: SetUpBooks;
    form: BooksReturnForm;
    ruleDate: string;
    print: () => void;
    /** The filled PDF of the form, when a layout has its places. */
    paper: Readonly<{
      fill: () => void;
      state: PaperState | null;
      busy: boolean;
    }> | null;
  }>,
): React.ReactNode {
  const messages = useMessages(BOOKS_MESSAGES);
  const text = messages.returns;
  const language = useLanguage();
  const { view, form } = props;
  const title = formTitle(form);
  const listed = TAX_FORMS.find((each) => each.code === form.code);
  const names = text.columns;
  // A box by its form and its place: no amount and no name.
  const keyOf = (row: BoxRow) => `return:${form.code}:${row.id}`;
  const columns = [
    sheetColumn<BoxRow>(
      "box",
      names.box,
      (row) => <span lang="ja">{row.box.box}</span>,
      { keyOf, width: 124, minWidth: 80 },
    ),
    sheetColumn<BoxRow>(
      "name",
      names.name,
      (row) => <span lang="ja">{row.box.nameJa}</span>,
      { keyOf, width: 340, minWidth: 200 },
    ),
    sheetColumn<BoxRow>(
      "amount",
      names.amount,
      (row) => boxValue(view, row.box),
      { keyOf, width: 150, align: "end" },
    ),
    sheetColumn<BoxRow>(
      "formula",
      names.formula,
      ({ box }) => (
        <span className="books-box-lines">
          {box.formula === "" ? null : <span lang="ja">{box.formula}</span>}
          {box.inputs.map((input, index) => (
            <span key={index} className="books-box-input">
              <span lang="ja">{input.label}</span>
              <span>{money(view, input.amount)}</span>
            </span>
          ))}
          {box.ruleKey === null ? null : (
            <RuleSource
              ruleKey={box.ruleKey}
              date={props.ruleDate}
              sourcesOnly
            />
          )}
        </span>
      ),
      { keyOf, width: 440, minWidth: 220 },
    ),
  ];
  return (
    <section className="books-close-posts" aria-label={title}>
      <div className="books-return-form-head">
        <div className="books-return-form-name">
          <h3 className="books-close-title" lang="ja">
            {title}
          </h3>
          {listed === undefined || language !== "en" ? null : (
            <span className="books-muted">{listed.nameEn}</span>
          )}
        </div>
        {listed === undefined ? null : (
          <a
            className="books-return-link"
            href={listed.source.url}
            target="_blank"
            rel="noreferrer"
          >
            {text.officeForm[listed.office]}
          </a>
        )}
        {props.paper === null ? null : (
          <Button
            variant="secondary"
            aria-label={text.paper.ofForm(form.numberJa)}
            disabled={props.paper.busy}
            onClick={props.paper.fill}
          >
            {props.paper.state?.kind === "running"
              ? text.paper.filling
              : text.paper.fill}
          </Button>
        )}
        <Button
          variant="secondary"
          aria-label={text.printOf(form.numberJa)}
          onClick={props.print}
        >
          {text.print}
        </Button>
      </div>
      {props.paper?.state?.kind === "done" &&
      props.paper.state.hand.length > 0 ? (
        <p className="books-muted" role="status">
          {text.paper.hand}{" "}
          <span lang="ja">
            {props.paper.state.hand.map((box) => box.box).join("、")}
          </span>
        </p>
      ) : null}
      {props.paper?.state?.kind === "failed" ? (
        <p className="error-text" role="alert">
          {failureText(props.paper.state.error, messages)}
        </p>
      ) : null}
      <SheetGrid
        label={title}
        className="books-grid"
        rows={form.boxes.map((box, index) => ({ id: String(index), box }))}
        rowId={keyOf}
        rowLabel={(row) => `${row.box.box} ${row.box.nameJa}`}
        columns={columns}
        hideCalculations
      />
    </section>
  );
}

/**
 * The facts of one section as flat fields with one Save. A field shows the
 * stored fact until the person types in it; Save is ready when each field
 * holds a value that fits and one of them differs from the stored facts.
 */
function FactsForm<Key extends string>(
  props: Readonly<{
    title: string;
    /**
     * A yes or no question before the amounts: they show after a yes, or
     * when one of them is stored. A no saves each amount as zero.
     */
    question?: string;
    fields: readonly FactField<Key>[];
    stored: Readonly<Record<Key, number>>;
    /** The six business classes of the simplified method. */
    classes: readonly Readonly<{ value: string; label: string }>[];
    live: boolean;
    busy: boolean;
    saving: boolean;
    error: string | null;
    notice: string | null;
    /** The person changed a field: the words of the last save go. */
    edited: () => void;
    /** Saves the fields; true when the stored facts are the typed ones. */
    save: (values: Readonly<Partial<Record<Key, number>>>) => Promise<boolean>;
  }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).returns.facts;
  const [typed, setTyped] = React.useState<Partial<Record<Key, string>>>({});
  const { stored } = props;
  const disabled = props.busy || !props.live;
  const amounts = props.fields.filter((field) => field.businessClass !== true);
  const stores = amounts.some((field) => stored[field.key] !== 0);
  /** The answer to the question, until the stored facts give it. */
  const [answer, setAnswer] = React.useState<boolean | null>(null);
  const asks = props.question !== undefined;
  const yes = answer ?? stores;
  const fields = props.fields.filter(
    (field) => !asks || yes || field.businessClass === true,
  );
  const shown = (key: Key): string => typed[key] ?? String(stored[key]);
  const amountOf = (field: FactField<Key>): number | null => {
    const amount =
      field.businessClass === true
        ? Number(shown(field.key))
        : wholeYen(shown(field.key));
    return amount === null || amount > FACT_LIMIT ? null : amount;
  };
  const ready = fields.every((field) => amountOf(field) !== null);
  const changed = fields.some((field) => amountOf(field) !== stored[field.key]);
  const change = (key: Key, value: string) => {
    props.edited();
    setTyped((current) => ({ ...current, [key]: value }));
  };
  return (
    <form
      className="books-asset-form"
      aria-label={props.title}
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready || !changed || disabled) return;
        // Only the facts of this form: each other stored fact stays.
        const values: Partial<Record<Key, number>> = {};
        for (const field of fields)
          values[field.key] = amountOf(field) ?? stored[field.key];
        void props.save(values).then((saved) => {
          if (saved) setTyped({});
        });
      }}
    >
      <h3 className="books-close-title">{props.title}</h3>
      {props.question === undefined ? (
        <p className="books-muted">{text.detail}</p>
      ) : (
        <div className="books-fact-question">
          <span>{props.question}</span>
          <SegmentedChoice
            label={props.question}
            options={[
              { value: "no", label: text.answerNo },
              { value: "yes", label: text.answerYes },
            ]}
            value={yes ? "yes" : "no"}
            disabled={disabled}
            onChange={(next) => {
              props.edited();
              setAnswer(next === "yes");
              if (next === "yes") return;
              // A no: no typed amount stays, and each stored amount is zero.
              setTyped((current) => {
                const kept = { ...current };
                for (const field of amounts) delete kept[field.key];
                return kept;
              });
              if (!stores) return;
              const zero: Partial<Record<Key, number>> = {};
              for (const field of amounts) zero[field.key] = 0;
              void props.save(zero);
            }}
          />
        </div>
      )}
      {fields.length === 0 ? null : (
        <div className="books-fields books-fact-fields">
          {fields.map((field) =>
            field.businessClass === true ? (
              <div key={field.key} className="books-labelled books-fact-class">
                <span className="books-field-label">{field.label}</span>
                <Select.Root
                  items={props.classes}
                  value={shown(field.key)}
                  disabled={disabled}
                  onValueChange={(next) => {
                    if (typeof next === "string") change(field.key, next);
                  }}
                >
                  <Select.Trigger aria-label={field.label}>
                    <Select.Value />
                  </Select.Trigger>
                  <Select.ItemsPopup items={props.classes} />
                </Select.Root>
              </div>
            ) : (
              <label key={field.key} className="books-labelled">
                <span className="books-field-label">{field.label}</span>
                <input
                  className="books-field books-amount-input"
                  value={shown(field.key)}
                  inputMode="numeric"
                  aria-invalid={amountOf(field) === null}
                  disabled={disabled}
                  onChange={(event) => change(field.key, event.target.value)}
                />
              </label>
            ),
          )}
        </div>
      )}
      {fields.length > 0 ? (
        <SaveActions {...props} ready={ready && changed && !disabled} />
      ) : props.error === null ? null : (
        <p className="error-text" role="alert">
          {props.error}
        </p>
      )}
    </form>
  );
}

/**
 * The ways of calculation that the law opens to the shop for a return, each
 * with its total and whether the return uses it.
 */
function WaysList(
  props: Readonly<{ view: SetUpBooks; ways: readonly BooksReturnWay[] }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).returns.ways;
  return (
    <section className="books-asset-form" aria-label={text.title}>
      <h3 className="books-close-title">{text.title}</h3>
      <p className="books-muted">{text.detail}</p>
      <dl className="books-return-totals">
        {props.ways.map((way) => (
          <React.Fragment key={way.code}>
            <dt>
              {way.code === "small_issuer"
                ? text.smallIssuer(way.percent ?? 0)
                : text.names[way.code]}
            </dt>
            <dd>
              {way.total === null
                ? text.notCalculated
                : money(props.view, way.total)}
            </dd>
            <dd className="books-muted">{text.states[way.state]}</dd>
          </React.Fragment>
        ))}
      </dl>
    </section>
  );
}

/** An amount that may be empty: empty is "not known", other text must be whole yen. */
function optionalYen(
  text: string,
): Readonly<{ ok: true; value: number | null } | { ok: false }> {
  if (text.trim() === "") return { ok: true, value: null };
  const amount = wholeYen(text);
  return amount === null || amount > FACT_LIMIT
    ? { ok: false }
    : { ok: true, value: amount };
}

/**
 * The taxable sales of the base period, which 第一表 prints, and in a period
 * of the special rule of a small invoice issuer the question of its
 * condition. An empty amount means that the person does not know it.
 */
function SmallIssuerForm(
  props: Readonly<{
    view: SetUpBooks;
    /** The special rule of the period, or none outside its periods. */
    rule: SmallIssuerRule | undefined;
    stored: SmallIssuerFacts;
    live: boolean;
    busy: boolean;
    saving: boolean;
    error: string | null;
    notice: string | null;
    edited: () => void;
    save: (values: SmallIssuerFacts) => Promise<boolean>;
  }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).returns.facts.smallIssuer;
  const [typedSales, setTypedSales] = React.useState<string | null>(null);
  const [typedAnswer, setTypedAnswer] = React.useState<
    SmallIssuerFacts["smallIssuer"] | null
  >(null);
  const { stored, rule } = props;
  const disabled = props.busy || !props.live;
  const salesText =
    typedSales ?? (stored.baseSales === null ? "" : String(stored.baseSales));
  const sales = optionalYen(salesText);
  const answer = typedAnswer ?? stored.smallIssuer;
  const changed =
    (sales.ok && sales.value !== stored.baseSales) ||
    answer !== stored.smallIssuer;
  const items = SMALL_ISSUER_ANSWERS.map((value) => ({
    value,
    label: text.answers[value],
  }));
  return (
    <form
      className="books-asset-form"
      aria-label={text.title}
      onSubmit={(event) => {
        event.preventDefault();
        if (disabled || !sales.ok || !changed) return;
        void props
          .save({ baseSales: sales.value, smallIssuer: answer })
          .then((saved) => {
            if (!saved) return;
            setTypedSales(null);
            setTypedAnswer(null);
          });
      }}
    >
      <h3 className="books-close-title">{text.title}</h3>
      <p className="books-muted">{text.baseSalesDetail}</p>
      <div className="books-fields books-fact-fields">
        <label className="books-labelled">
          <span className="books-field-label">{text.baseSales}</span>
          <input
            className="books-field books-amount-input"
            value={salesText}
            inputMode="numeric"
            aria-invalid={!sales.ok}
            disabled={disabled}
            onChange={(event) => {
              props.edited();
              setTypedSales(event.target.value);
            }}
          />
        </label>
        {rule === undefined ? null : (
          <div className="books-labelled books-fact-class">
            <span className="books-field-label">{text.question}</span>
            <Select.Root
              items={items}
              value={answer}
              disabled={disabled}
              onValueChange={(next) => {
                const picked = SMALL_ISSUER_ANSWERS.find(
                  (each) => each === next,
                );
                if (picked === undefined) return;
                props.edited();
                setTypedAnswer(picked);
              }}
            >
              <Select.Trigger aria-label={text.question}>
                <Select.Value />
              </Select.Trigger>
              <Select.ItemsPopup items={items} />
            </Select.Root>
          </div>
        )}
      </div>
      {rule === undefined ? null : (
        <p className="books-muted">
          {text.questionDetail(
            rule.percent,
            rule.baseLimit === null ? "" : money(props.view, rule.baseLimit),
          )}
        </p>
      )}
      <SaveActions {...props} ready={!disabled && sales.ok && changed} />
    </form>
  );
}

/** The ratio of the taxable sales (課税売上割合) as 付表2-3 prints it. */
function salesRatio(view: BooksReturnView): string {
  return (
    view.forms
      .find((form) => form.code === "consumption_schedule_2_3")
      ?.boxes.find((each) => each.box === "⑧C")?.text ?? ""
  );
}

/**
 * The use of the purchases of each account, in a year whose input tax
 * counts only in part: one dropdown for each account with purchases, with
 * the use that the return gives it. Save keeps a use only where it differs
 * from the use that Pantry gives the account, and the uses of the accounts
 * that are not in the list.
 */
function PurchaseUsesForm(
  props: Readonly<{
    view: SetUpBooks;
    ratio: string;
    rows: readonly BooksPurchaseUseRow[];
    stored: PurchaseUseFacts;
    live: boolean;
    busy: boolean;
    saving: boolean;
    error: string | null;
    notice: string | null;
    edited: () => void;
    save: (uses: PurchaseUseFacts) => Promise<boolean>;
  }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).returns.facts.purchaseUses;
  const [typed, setTyped] = React.useState<
    Readonly<Record<string, BooksPurchaseUse>>
  >({});
  const { view, rows } = props;
  const disabled = props.busy || !props.live;
  const useOf = (row: BooksPurchaseUseRow) => typed[row.accountCode] ?? row.use;
  const changed = rows.some((row) => useOf(row) !== row.use);
  const items = BOOKS_PURCHASE_USES.map((value) => ({
    value,
    label: text.uses[value],
  }));
  const defaultOf = (accountCode: string) =>
    defaultPurchaseUse(
      accountCode,
      view.accounts.find((each) => each.code === accountCode)?.kind ??
        "expense",
    );
  return (
    <form
      className="books-asset-form"
      aria-label={text.title}
      onSubmit={(event) => {
        event.preventDefault();
        if (disabled || !changed) return;
        const listed = new Set(rows.map((row) => row.accountCode));
        const uses: PurchaseUseFacts = [
          ...props.stored.filter((each) => !listed.has(each.accountCode)),
          ...rows
            .map((row) => ({ accountCode: row.accountCode, use: useOf(row) }))
            .filter((each) => each.use !== defaultOf(each.accountCode)),
        ];
        void props.save(uses).then((saved) => {
          if (saved) setTyped({});
        });
      }}
    >
      <h3 className="books-close-title">{text.title}</h3>
      <p className="books-muted">{text.detail(props.ratio)}</p>
      <div className="books-fields books-fact-fields">
        {rows.map((row) => {
          const account = accountLabel(view, row.accountCode);
          const label = text.use(account, money(view, row.paid));
          return (
            <div
              key={row.accountCode}
              className="books-labelled books-fact-class"
            >
              <span className="books-field-label">{label}</span>
              <Select.Root
                items={items}
                value={useOf(row)}
                disabled={disabled}
                onValueChange={(next) => {
                  const picked = BOOKS_PURCHASE_USES.find(
                    (each) => each === next,
                  );
                  if (picked === undefined) return;
                  props.edited();
                  setTyped((current) => ({
                    ...current,
                    [row.accountCode]: picked,
                  }));
                }}
              >
                <Select.Trigger aria-label={label}>
                  <Select.Value />
                </Select.Trigger>
                <Select.ItemsPopup items={items} />
              </Select.Root>
            </div>
          );
        })}
      </div>
      <SaveActions {...props} ready={!disabled && changed} />
    </form>
  );
}

/**
 * The way that the income return of a sole proprietor goes in, with the
 * blue deduction of each way from the rule table. The best way is the
 * default: e-Tax.
 */
function RouteForm(
  props: Readonly<{
    view: SetUpBooks;
    lastMonth: string;
    stored: SoleFilingRoute;
    live: boolean;
    busy: boolean;
    saving: boolean;
    error: string | null;
    notice: string | null;
    edited: () => void;
    save: (route: SoleFilingRoute) => Promise<boolean>;
  }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).returns.facts;
  const [typed, setTyped] = React.useState<SoleFilingRoute | null>(null);
  const shown = typed ?? props.stored;
  const disabled = props.busy || !props.live;
  const items = ROUTES.map((route) => {
    const deduction = soleBlueDeduction(route, props.lastMonth);
    const name = text.route.options[route];
    return {
      value: route,
      label:
        deduction === undefined
          ? name
          : text.route.amount(name, money(props.view, deduction.amount)),
    };
  });
  return (
    <form
      className="books-asset-form"
      aria-label={text.titles.income}
      onSubmit={(event) => {
        event.preventDefault();
        if (disabled || shown === props.stored) return;
        void props.save(shown).then((saved) => {
          if (saved) setTyped(null);
        });
      }}
    >
      <h3 className="books-close-title">{text.titles.income}</h3>
      <p className="books-muted">{text.route.detail}</p>
      <div className="books-fields books-fact-fields">
        <div className="books-labelled books-fact-class">
          <span className="books-field-label">{text.route.label}</span>
          <Select.Root
            items={items}
            value={shown}
            disabled={disabled}
            onValueChange={(next) => {
              const route = ROUTES.find((each) => each === next);
              if (route === undefined) return;
              props.edited();
              setTyped(route);
            }}
          >
            <Select.Trigger aria-label={text.route.label}>
              <Select.Value />
            </Select.Trigger>
            <Select.ItemsPopup items={items} />
          </Select.Root>
        </div>
      </div>
      <SaveActions {...props} ready={!disabled && shown !== props.stored} />
    </form>
  );
}

/** The Save button of a facts form, with the words of the last save. */
function SaveActions(
  props: Readonly<{
    live: boolean;
    ready: boolean;
    saving: boolean;
    notice: string | null;
    error: string | null;
  }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).returns.facts;
  return (
    <div className="books-band-actions">
      {props.live ? (
        <Button type="submit" variant="primary" disabled={!props.ready}>
          {props.saving ? text.saving : text.save}
        </Button>
      ) : (
        <span className="books-muted">{text.demo}</span>
      )}
      {props.notice === null ? null : (
        <span className="books-notice" role="status">
          {props.notice}
        </span>
      )}
      {props.error === null ? null : (
        <span className="error-text" role="alert">
          {props.error}
        </span>
      )}
    </div>
  );
}

/**
 * The e-Tax files of the year (Plan 113 phase 7): each file with its rows and
 * the columns that the person types, a download of each and of all, and the
 * sheets that the books cannot fill.
 */
function EtaxFiles(
  props: Readonly<{ organisationId: string; year: string; changes: number }>,
): React.ReactNode {
  const messages = useMessages(BOOKS_MESSAGES);
  const text = messages.returns.files;
  const { organisationId, year } = props;
  const read = useLatestRead(
    React.useCallback(
      (signal: AbortSignal) => readBooksYearFiles(organisationId, year, signal),
      [organisationId, year],
    ),
    { reloadOn: props.changes },
  );
  return (
    <section className="books-asset-form" aria-label={text.title}>
      <h3 className="books-close-title">{text.title}</h3>
      <p className="books-muted">{text.detail}</p>
      {read.read.kind === "failed" ? (
        <p className="error-text" role="alert">
          {failureText(read.read.error, messages)}
        </p>
      ) : read.read.kind !== "ready" ? (
        <PageSkeleton label={messages.loading} />
      ) : read.read.value.files.length === 0 ? (
        <p className="books-muted">{text.none}</p>
      ) : (
        <>
          <ul className="books-file-list">
            {read.read.value.files.map((file) => (
              <li key={file.key}>
                <span>
                  <b lang="ja">{file.title}</b>{" "}
                  <span className="books-muted">
                    {file.fileName} · {text.records(file.records)}
                  </span>
                </span>
                {file.complete.length === 0 ? null : (
                  <span className="books-muted" lang="ja">
                    {text.complete(file.complete.join("、"))}
                  </span>
                )}
                {file.replaced.length === 0 ? null : (
                  <span className="books-muted" lang="ja">
                    {text.replaced(file.replaced.join(" "))}
                  </span>
                )}
                <ButtonLink
                  variant="secondary"
                  to={yearFilePath(organisationId, year, `${file.key}.csv`)}
                  reloadDocument
                  download={file.fileName}
                >
                  {text.download}
                </ButtonLink>
              </li>
            ))}
          </ul>
          <div className="books-band-actions">
            <ButtonLink
              variant="primary"
              to={yearFilePath(organisationId, year, "etax.zip")}
              reloadDocument
              download={`etax-${year}.zip`}
            >
              {text.all}
            </ButtonLink>
          </div>
        </>
      )}
      {read.read.kind === "ready" && read.read.value.typed.length > 0 ? (
        <>
          <p className="books-muted">{text.typed}</p>
          <ul className="books-file-typed" lang="ja">
            {read.read.value.typed.map((sheet) => (
              <li key={sheet.formId}>{sheet.title}</li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
