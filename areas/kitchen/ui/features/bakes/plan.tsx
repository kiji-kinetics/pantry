import React from "react";
import type {
  BakePlan,
  BakePlanPriceAction,
  BakePlanRow,
} from "@kiji-kinetics/kitchen-control-api";
import {
  Button,
  EmptyState,
  ProductThumb,
  useLatestRead,
  useMutation,
} from "@kiji-kinetics/ui/index";
import { usePagePhotos } from "@kiji-kinetics/ui/product-photos";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import type { PermissionRequired } from "@kiji-kinetics/control-api";
import {
  PermissionRequiredPrompt,
  permissionRequiredOf,
} from "@kiji-kinetics/area-organisation-contract/ui/features/access/permission-required-prompt";
import {
  PageSkeleton,
  RecoverableError,
} from "@kiji-kinetics/ui/page-components";

import { BAKES_MESSAGES, type BakesText } from "./bakes-messages";
import { PlanDrawer } from "./plan-drawer";
import {
  changeWords,
  dateWords,
  listWords,
  paidOffLine,
  stateWords,
  weekdayName,
} from "./plan-words";
import {
  acceptBakePlan,
  dismissBakePlan,
  changeBakePlanPrice,
  readBakePlan,
  refusalText,
  shopTimeZone,
} from "./requests";

type PlanText = BakesText["plan"];

/** What a person does with one suggestion: Accept, Keep or Change price. */
type PlanWrite = "accept" | "keep" | "price";

type PlanWriteInput = Readonly<{
  row: BakePlanRow;
  write: PlanWrite;
  plan: Pick<BakePlan, "weekday" | "timeZone">;
}>;

/** The state of the writes of one row, for its buttons and its drawer. */
type PlanRowWrites = Readonly<{
  busy: boolean;
  /** The price proposal of the row went out; its card waits for approval. */
  /** The end of the price step of this row. Null: no step yet. */
  sent: "changed" | "asked" | null;
  problem: string | null;
  /**
   * The permission that refused the last write, for example the right to
   * propose a Commerce action (D12); an owner or admin allows it in place.
   */
  permission: PermissionRequired | null;
  act: (write: PlanWrite) => void;
  /** Runs the refused write again, after the permission is allowed. */
  retry: () => void;
  dismiss: () => void;
}>;

/**
 * Plan 106 phase 2: the Tomorrow view of the Bakes page. One list for the sale
 * day of the plan (tomorrow), one row for each product with a level: the
 * last same weekdays as one short line, the level, and the suggested level
 * or price. An admin or the owner accepts or keeps each suggestion; Accept
 * all sends one request for each row on the screen. The lines above the list
 * give the money of the last 4 weeks and the deadlines; the lines below give
 * the oven and what accepted steps earned. A row opens its reasons in a
 * drawer.
 */
export function PlanView(
  props: Readonly<{
    organisationId: string;
    mayEdit: boolean;
    reloadBoard: () => void;
  }>,
): React.ReactNode {
  const { organisationId } = props;
  const text = useMessages(BAKES_MESSAGES);
  const common = useMessages(COMMON_MESSAGES);
  const language = useLanguage();
  const [openId, setOpenId] = React.useState<string | null>(null);
  const read = React.useCallback(
    (signal: AbortSignal) =>
      readBakePlan(organisationId, shopTimeZone(), signal),
    [organisationId],
  );
  const {
    read: loaded,
    reload,
    retry,
  } = useLatestRead(read, { pauseWhenHidden: true });
  const writes = usePlanWrites(organisationId, async () => {
    props.reloadBoard();
    await reload();
  });
  const plan = loaded.kind === "ready" ? loaded.value : null;
  const levelSteps =
    plan === null
      ? []
      : plan.rows.filter((row) => row.suggestion?.kind === "level");
  const acceptAll = async (): Promise<void> => {
    if (plan === null) return;
    // One request for each row, one after the other: a row that gives oven
    // time to another one changes two levels.
    for (const row of levelSteps)
      await writes.run(row.inventoryItemId, { row, write: "accept", plan });
  };
  const openRow = plan?.rows.find((row) => row.inventoryItemId === openId);
  const refused =
    plan === null
      ? undefined
      : plan.rows
          .map((row) => ({ row, writes: writes.of(row, plan) }))
          .find((entry) => entry.writes.permission !== null);
  return (
    <section className="bakes-section" aria-labelledby="bakes-plan">
      <div className="bakes-heading">
        <h2 id="bakes-plan">
          {plan === null
            ? text.view.tomorrow
            : text.plan.title(dateWords(plan.date, "long"))}
        </h2>
        {props.mayEdit && levelSteps.length > 1 ? (
          <Button
            variant="primary"
            disabled={writes.busy}
            onClick={() => void acceptAll()}
          >
            {text.plan.acceptAll(levelSteps.length)}
          </Button>
        ) : null}
      </div>
      {loaded.kind === "loading" ? (
        <PageSkeleton label={text.plan.loading} />
      ) : loaded.kind === "failed" || plan === null ? (
        <RecoverableError
          message={text.plan.failed}
          action={
            <Button onClick={() => void retry()}>{common.tryAgain}</Button>
          }
        />
      ) : (
        <>
          <PlanList
            plan={plan}
            text={text.plan}
            mayEdit={props.mayEdit}
            writesOf={(row) => writes.of(row, plan)}
            open={setOpenId}
          />
          <PlanDrawer
            plan={plan}
            row={openRow ?? null}
            problem={
              openRow === undefined ? null : writes.of(openRow, plan).problem
            }
            footer={
              openRow === undefined || !props.mayEdit ? undefined : (
                <PlanRowActions
                  row={openRow}
                  text={text.plan}
                  writes={writes.of(openRow, plan)}
                />
              )
            }
            close={() => setOpenId(null)}
          />
          {refused?.writes.permission == null ? null : (
            <PermissionRequiredPrompt
              organisationId={organisationId}
              permission={refused.writes.permission}
              action={text.plan.priceFor(refused.row.productName)}
              grantScope={text.plan.priceScope}
              language={language}
              onAllowed={refused.writes.retry}
              onClose={refused.writes.dismiss}
            />
          )}
        </>
      )}
    </section>
  );
}

/** The writes of the Tomorrow view, one at a time for each row. */
function usePlanWrites(organisationId: string, settled: () => Promise<void>) {
  const language = useLanguage();
  // The idempotency key of each price action, so that a retry of a step
  // opens the same Commerce action again and not a second one.
  const priceKeys = React.useRef(new Map<string, string>());
  // The last write of each row, which a retry after a permission runs again.
  const lastWrites = React.useRef(new Map<string, PlanWrite>());
  const [sent, setSent] = React.useState<
    ReadonlyMap<string, "changed" | "asked">
  >(() => new Map());
  const mutation = useMutation(
    async (input: PlanWriteInput, idempotencyKey: string): Promise<void> => {
      const { row, write, plan } = input;
      const { inventoryItemId } = row;
      const suggestion = row.suggestion;
      if (write === "keep") {
        await dismissBakePlan(
          organisationId,
          { inventoryItemId, weekday: plan.weekday, timeZone: plan.timeZone },
          idempotencyKey,
        );
        return;
      }
      if (suggestion?.kind === "level") {
        const { lower } = suggestion;
        await acceptBakePlan(
          organisationId,
          {
            inventoryItemId,
            weekday: plan.weekday,
            fromPieces: suggestion.fromPieces,
            toPieces: suggestion.toPieces,
            firstDate: suggestion.firstDate,
            timeZone: plan.timeZone,
            reasonText: suggestion.reasonText,
            lower:
              lower === null
                ? null
                : {
                    inventoryItemId: lower.inventoryItemId,
                    fromPieces: lower.fromPieces,
                    toPieces: lower.toPieces,
                  },
          },
          idempotencyKey,
        );
        return;
      }
      if (suggestion?.kind !== "price") return;
      const step = priceStepKey(inventoryItemId, suggestion.action);
      const actionKey = priceKeys.current.get(step) ?? `${idempotencyKey}-a`;
      priceKeys.current.set(step, actionKey);
      const end = await changeBakePlanPrice(
        organisationId,
        {
          inventoryItemId,
          weekday: plan.weekday,
          firstDate: suggestion.firstDate,
          reasonText: suggestion.reasonText,
          action: suggestion.action,
        },
        { action: actionKey, step: `${idempotencyKey}-s` },
      );
      setSent((current) => new Map(current).set(step, end));
    },
    settled,
  );
  const of = (
    row: BakePlanRow,
    plan: Pick<BakePlan, "weekday" | "timeZone">,
  ): PlanRowWrites => {
    const state = mutation.state(row.inventoryItemId);
    const permission =
      state.kind === "failed" ? permissionRequiredOf(state.error) : null;
    const act = (write: PlanWrite) => {
      lastWrites.current.set(row.inventoryItemId, write);
      void mutation.run(row.inventoryItemId, { row, write, plan });
    };
    const price =
      row.suggestion?.kind === "price"
        ? priceStepKey(row.inventoryItemId, row.suggestion.action)
        : null;
    return {
      busy: state.kind === "running",
      sent: price === null ? null : (sent.get(price) ?? null),
      problem:
        state.kind === "failed" && permission === null
          ? refusalText(language, state.error)
          : null,
      permission,
      act,
      retry: () => act(lastWrites.current.get(row.inventoryItemId) ?? "accept"),
      dismiss: () => mutation.reset(row.inventoryItemId),
    };
  };
  return { run: mutation.run, busy: mutation.busy, of };
}

/** One price step: a new offer revision or a new price is a new step. */
function priceStepKey(
  inventoryItemId: string,
  action: BakePlanPriceAction,
): string {
  return [
    inventoryItemId,
    action.offerId,
    action.expectedOfferRevision,
    action.toMinor,
  ].join(":");
}

function PlanList(
  props: Readonly<{
    plan: BakePlan;
    text: PlanText;
    mayEdit: boolean;
    writesOf: (row: BakePlanRow) => PlanRowWrites;
    open: (inventoryItemId: string) => void;
  }>,
): React.ReactNode {
  const { plan, text } = props;
  const money = plan.currency;
  const { lostProfitMinor, wasteMinor } = plan.lastFourWeeks;
  const deadline = deadlineLine(plan, text);
  const ovens = ovenLine(plan, text);
  const latest = plan.paidOff.latest;
  const suggests = plan.rows.some((row) => row.suggestion !== null);
  return (
    <>
      {money !== null && lostProfitMinor !== null && wasteMinor !== null ? (
        <p className="bakes-plan-line">
          {text.totals(
            formatMoneyMinor(lostProfitMinor, money),
            formatMoneyMinor(wasteMinor, money),
          )}
        </p>
      ) : (
        <p className="bakes-plan-quiet">{text.noMoney}</p>
      )}
      {deadline === null ? null : (
        <p className="bakes-plan-line bakes-plan-deadline">{deadline}</p>
      )}
      {!props.mayEdit && suggests ? (
        <p className="bakes-plan-quiet">{text.readOnly}</p>
      ) : null}
      {plan.rows.length === 0 ? (
        <EmptyState title={text.none} description={text.noneDetail} />
      ) : (
        <ul
          className="bakes-plan-rows"
          aria-label={text.list(weekdayName(plan.weekday))}
        >
          {plan.rows.map((row) => (
            <PlanRowItem
              key={row.inventoryItemId}
              row={row}
              plan={plan}
              text={text}
              mayEdit={props.mayEdit}
              writes={props.writesOf(row)}
              open={() => props.open(row.inventoryItemId)}
            />
          ))}
        </ul>
      )}
      {ovens.load === null ? null : (
        <p className="bakes-plan-line">{ovens.load}</p>
      )}
      {ovens.none === null ? null : (
        <p className="bakes-plan-quiet">{ovens.none}</p>
      )}
      {latest === null || money === null ? null : (
        <p className="bakes-plan-line">
          {paidOffLine(latest, plan.paidOff, money, text)}
        </p>
      )}
    </>
  );
}

/** "Decide by 16:00 today: Pear pastry." for each deadline still ahead. */
function deadlineLine(plan: BakePlan, text: PlanText): string | null {
  const groups = new Map<
    string,
    { today: boolean; time: string; names: string[] }
  >();
  for (const row of plan.rows) {
    const decideBy = row.decideBy;
    if (decideBy === null || decideBy.passed) continue;
    const key = `${decideBy.date} ${decideBy.time}`;
    const group = groups.get(key) ?? {
      // The plan is for tomorrow, so a deadline before its date is today.
      today: decideBy.date < plan.date,
      time: decideBy.time,
      names: [],
    };
    group.names.push(row.productName);
    groups.set(key, group);
  }
  if (groups.size === 0) return null;
  return text.sentences(
    [...groups.entries()]
      .sort(([first], [second]) => first.localeCompare(second))
      .map(([, group]) =>
        text.decideBy(group.time, group.today, listWords(group.names)),
      ),
  );
}

/** The load of each oven, and the products that have no oven time (D10). */
function ovenLine(
  plan: BakePlan,
  text: PlanText,
): Readonly<{ load: string | null; none: string | null }> {
  const names = plan.ovenUnknown.flatMap(
    (unknown) =>
      plan.rows.find((row) => row.inventoryItemId === unknown.inventoryItemId)
        ?.productName ?? [],
  );
  return {
    load:
      plan.ovens.length === 0
        ? null
        : plan.ovens
            .map((oven) =>
              text.oven(
                oven.ovenName,
                oven.percent,
                oven.window.from,
                oven.window.to,
              ),
            )
            .join(" · "),
    none: names.length === 0 ? null : text.noOven(listWords(names)),
  };
}

/** The small line below the change: its first date, the oven, a Keep. */
function changeNote(
  row: BakePlanRow,
  plan: BakePlan,
  text: PlanText,
): string | null {
  const suggestion = row.suggestion;
  const notes: string[] = [];
  if (suggestion !== null && suggestion.firstDate !== plan.date)
    notes.push(text.firstDate(dateWords(suggestion.firstDate, "short")));
  if (suggestion?.kind === "level" && suggestion.lower !== null)
    notes.push(
      text.gives(
        suggestion.lower.productName,
        suggestion.lower.fromPieces,
        suggestion.lower.toPieces,
      ),
    );
  if (row.dismissedUntil !== null)
    notes.push(text.keptUntil(dateWords(row.dismissedUntil, "short")));
  return notes.length === 0 ? null : notes.join(" · ");
}

/** The tone of a state line: amber for a sell-out or leftovers, green on target. */
function stateTone(state: BakePlanRow["state"]): string | undefined {
  switch (state.kind) {
    case "sold_out":
    case "left_over":
      return "warn";
    case "on_target":
      return "ok";
    case "needs_days":
    case "needs_cost":
      return "quiet";
    case "steady":
      return undefined;
  }
}

function PlanRowItem(
  props: Readonly<{
    row: BakePlanRow;
    plan: BakePlan;
    text: PlanText;
    mayEdit: boolean;
    writes: PlanRowWrites;
    open: () => void;
  }>,
): React.ReactNode {
  const { row, text, writes } = props;
  const photo = usePagePhotos().byInventoryItem.get(row.inventoryItemId);
  const note = changeNote(row, props.plan, text);
  return (
    <li className="bakes-plan-row">
      <button type="button" className="bakes-plan-open" onClick={props.open}>
        {photo === undefined ? null : (
          <ProductThumb title={row.productName} imageUrl={photo} />
        )}
        <span className="bakes-plan-main">
          <span className="bakes-plan-name">{row.productName}</span>
          <span className="bakes-plan-state" data-tone={stateTone(row.state)}>
            {stateWords(row.state, text)}
          </span>
        </span>
        <span className="bakes-plan-change">
          <span
            className="bakes-plan-level"
            data-suggested={row.suggestion !== null}
          >
            {changeWords(row)}
          </span>
          {note === null ? null : (
            <span className="bakes-plan-note">{note}</span>
          )}
        </span>
      </button>
      {props.mayEdit ? (
        <PlanRowActions row={row} text={text} writes={writes} />
      ) : null}
      {writes.problem === null ? null : (
        <p className="bakes-refusal bakes-plan-problem" role="alert">
          {writes.problem}
        </p>
      )}
    </li>
  );
}

/** Accept (or Change price) and Keep, in a row and in its drawer. */
function PlanRowActions(
  props: Readonly<{
    row: BakePlanRow;
    text: PlanText;
    writes: PlanRowWrites;
  }>,
): React.ReactNode {
  const { row, text, writes } = props;
  const suggestion = row.suggestion;
  if (suggestion === null) return null;
  if (writes.sent !== null)
    return (
      <p className="bakes-plan-sent" role="status">
        {writes.sent === "changed" ? text.priceChanged : text.priceSent}
      </p>
    );
  const price = suggestion.kind === "price";
  return (
    <span className="bakes-plan-actions">
      <Button
        aria-label={text.keepFor(row.productName)}
        disabled={writes.busy}
        onClick={() => writes.act("keep")}
      >
        {text.keep}
      </Button>
      <Button
        variant="primary"
        aria-label={
          price
            ? text.priceFor(row.productName)
            : text.acceptFor(row.productName)
        }
        disabled={writes.busy}
        onClick={() => writes.act(price ? "price" : "accept")}
      >
        {price ? text.proposePrice : text.accept}
      </Button>
    </span>
  );
}
