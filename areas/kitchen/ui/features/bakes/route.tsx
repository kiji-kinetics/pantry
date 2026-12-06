import { usePagePhotos } from "@kiji-kinetics/ui/product-photos";
import { ProductThumb, SelectField } from "@kiji-kinetics/ui/index";
import React from "react";
import {
  HAND_BAKE_FRESH_MS,
  type BakeBoard,
  type BakeProposalView,
  type BakeStockLevelView,
} from "@kiji-kinetics/kitchen-control-api";

import {
  PageSkeleton,
  RecoverableError,
} from "@kiji-kinetics/ui/page-components";
import {
  Button,
  CrmTable,
  SideDrawer,
  useLatestRead,
  useMutation,
  ViewTabs,
  type CrmColumn,
} from "@kiji-kinetics/ui/index";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import { roleName } from "@kiji-kinetics/ui/role-names";
import { decideBake, readBakes, refusalText, saveBakeLevel } from "./requests";
import { BAKES_MESSAGES, type BakesText } from "./bakes-messages";
import { BakeAuthorityList } from "./authority";
import { BakeTab } from "./bake-tab";
import { BakeRunPanel } from "./run-panel";
import { SellOutsView } from "./sell-outs";
import { PlanView } from "./plan";
import {
  clockOfMinute,
  dateWords,
  localToday,
  weekdayName,
} from "./plan-words";
import "./bakes.css";

/**
 * The Bakes page of Kitchen (Plan 24), with five views. Bake says how many
 * pieces to bake and records the bakes that a person makes by hand. Stock
 * levels holds the level of each fresh product, which an admin sets.
 * Sell-outs (Plan 106) gives what the sell-outs and the waste of the last 7
 * days cost, and an operator closes the day there. Plan (Plan 106 phase 2)
 * suggests the level of each product for tomorrow, and an admin accepts or
 * keeps each suggestion. Robot
 * bakes holds the proposals that a fall of the counter stock opens, and the
 * authority of each kitchen; a shop with no robot kitchen does not see it. An
 * operator, an admin or the owner approves or rejects an open proposal in its
 * side drawer, or on its Slack card; a rejection keeps its reason.
 */

/** A robot bake runs while a person looks at it. */
const ROBOTS_REFRESH_MS = 15_000;
/**
 * A tablet on the counter stays on Bake all day, and each read starts the
 * Organisation Actor. It is half of `HAND_BAKE_FRESH_MS`, so each screen sees
 * a bake of another one before the Platform takes a second bake.
 */
const REFRESH_MS = HAND_BAKE_FRESH_MS / 2;

type BakesView = "bake" | "levels" | "sellOuts" | "plan" | "robots";

export function BakesRoute(
  props: Readonly<{ organisationId: string }>,
): React.ReactNode {
  const { organisationId } = props;
  const text = useMessages(BAKES_MESSAGES);
  const common = useMessages(COMMON_MESSAGES);
  const [chosen, setChosen] = React.useState<BakesView>("bake");
  const [levelOpen, setLevelOpen] = React.useState<
    BakeStockLevelView | "new" | null
  >(null);
  const [proposalId, setProposalId] = React.useState<string | null>(null);
  const read = React.useCallback(
    (signal: AbortSignal) => readBakes(organisationId, signal),
    [organisationId],
  );
  const {
    read: loaded,
    reload,
    retry,
  } = useLatestRead(read, {
    everyMs: chosen === "robots" ? ROBOTS_REFRESH_MS : REFRESH_MS,
    pauseWhenHidden: true,
  });

  if (loaded.kind === "loading") return <PageSkeleton label={text.loading} />;
  if (loaded.kind === "failed")
    return (
      <RecoverableError
        message={text.failed}
        action={<Button onClick={() => void retry()}>{common.tryAgain}</Button>}
      />
    );
  const board = loaded.value;
  // The Platform says what this person may do; the page shows no control
  // that the Platform would refuse.
  const { mayEditLevels, mayDecide } = board.access;
  const proposal =
    board.proposals.find((item) => item.proposalId === proposalId) ?? null;
  const robots = hasRobotKitchen(board);
  const view = chosen === "robots" && !robots ? "bake" : chosen;
  const tab = (id: BakesView) => ({
    id,
    label: text.view[id],
    selected: view === id,
    select: () => setChosen(id),
  });
  const levelColumns = levelColumnsOf(text);

  return (
    <div className="bakes">
      <div className="bakes-views">
        <ViewTabs
          label={text.views}
          tabs={[
            tab("bake"),
            tab("levels"),
            tab("sellOuts"),
            tab("plan"),
            ...(robots ? [tab("robots")] : []),
          ]}
        />
      </div>
      {view === "bake" ? (
        <BakeTab
          organisationId={organisationId}
          board={board}
          arrivedAt={loaded.readAt}
          stale={loaded.stale}
          reload={reload}
          openLevels={() => setChosen("levels")}
          openProposal={(id) => {
            setChosen("robots");
            setProposalId(id);
          }}
        />
      ) : null}
      {view === "levels" ? (
        <section className="bakes-section" aria-labelledby="bakes-levels">
          <div className="bakes-heading">
            <h2 id="bakes-levels">{text.levels.title}</h2>
            {mayEditLevels ? (
              <Button variant="primary" onClick={() => setLevelOpen("new")}>
                {text.levels.add}
              </Button>
            ) : null}
          </div>
          <CrmTable
            label={text.levels.title}
            rows={board.levels}
            columns={robots ? levelColumns : handLevelColumns(levelColumns)}
            rowId={(level) => level.inventoryItemId}
            rowLabel={(level) => level.productName}
            onRowClick={(level) => setLevelOpen(level)}
            emptyTitle={text.levels.none}
            emptyDescription={
              mayEditLevels ? text.levels.addEach : text.levels.adminSets
            }
          />
        </section>
      ) : null}
      {view === "sellOuts" ? (
        <SellOutsView
          organisationId={organisationId}
          board={board}
          mayCloseDay={mayDecide}
          reloadBoard={() => void reload()}
        />
      ) : null}
      {view === "plan" ? (
        <PlanView
          organisationId={organisationId}
          mayEdit={mayEditLevels}
          reloadBoard={() => void reload()}
        />
      ) : null}
      {view === "robots" ? (
        <>
          <section className="bakes-section" aria-labelledby="bakes-authority">
            <div className="bakes-heading">
              <h2 id="bakes-authority">{text.authority.title}</h2>
            </div>
            <BakeAuthorityList
              organisationId={organisationId}
              authority={board.authority}
              mayEdit={mayEditLevels}
              saved={() => void reload()}
            />
          </section>
          <section className="bakes-section" aria-labelledby="bakes-proposals">
            <div className="bakes-heading">
              <h2 id="bakes-proposals">{text.proposals.title}</h2>
            </div>
            <CrmTable
              label={text.proposals.table}
              rows={board.proposals}
              columns={proposalColumnsOf(text)}
              rowId={(item) => item.proposalId}
              rowLabel={(item) => `${item.productName}, ${item.quantityPieces}`}
              onRowClick={(item) => setProposalId(item.proposalId)}
              isRowActive={(item) => item.proposalId === proposalId}
              emptyTitle={text.proposals.none}
              emptyDescription={text.proposals.opens}
            />
          </section>
        </>
      ) : null}
      <LevelDrawer
        key={
          levelOpen === null || levelOpen === "new"
            ? "new"
            : levelOpen.inventoryItemId
        }
        organisationId={organisationId}
        board={board}
        level={levelOpen}
        mayEdit={mayEditLevels}
        close={() => setLevelOpen(null)}
        saved={() => {
          setLevelOpen(null);
          void reload();
        }}
      />
      <ProposalDrawer
        key={proposal?.proposalId ?? "none"}
        organisationId={organisationId}
        proposal={proposal}
        hasRun={board.runs.some((run) => run.proposalId === proposalId)}
        mayDecide={mayDecide}
        close={() => setProposalId(null)}
        decided={() => void reload()}
      />
    </div>
  );
}

/** The shop has an active gateway, a kitchen with an authority, or a proposal. */
function hasRobotKitchen(board: BakeBoard): boolean {
  return (
    board.kitchenLocations.length > 0 ||
    board.authority.length > 0 ||
    board.proposals.length > 0
  );
}

/** The product of a level, with the photo that Products shows. */
function LevelProduct(
  props: Readonly<{ level: BakeStockLevelView }>,
): React.ReactNode {
  const photo = usePagePhotos().byInventoryItem.get(
    props.level.inventoryItemId,
  );
  return (
    <span className="bakes-level-product">
      {photo === undefined ? null : (
        <ProductThumb title={props.level.productName} imageUrl={photo} />
      )}
      {props.level.productName}
    </span>
  );
}

function levelColumnsOf(
  text: BakesText,
): readonly CrmColumn<BakeStockLevelView>[] {
  const recipe = (level: BakeStockLevelView) => recipeText(level, text);
  const baker = (level: BakeStockLevelView) => bakerText(level, text);
  return [
    {
      id: "product",
      label: text.column.product,
      kind: "text",
      value: (level) => level.productName,
      render: (level) => <LevelProduct level={level} />,
    },
    {
      id: "level",
      label: text.column.level,
      kind: "number",
      align: "end",
      value: (level) => level.levelPieces,
      render: (level) => level.levelPieces,
    },
    {
      id: "counter",
      label: text.column.counter,
      kind: "number",
      align: "end",
      value: (level) => level.counterPieces,
      render: (level) => level.counterPieces ?? text.notCounted,
    },
    {
      id: "group",
      label: text.column.perTray,
      kind: "number",
      align: "end",
      value: (level) => level.piecesPerGroup,
      render: (level) => level.piecesPerGroup,
    },
    {
      id: "recipe",
      label: text.column.recipe,
      kind: "text",
      value: recipe,
      render: recipe,
    },
    {
      id: "kitchen",
      label: text.column.bakedBy,
      kind: "text",
      value: baker,
      render: baker,
    },
  ];
}

/** A shop with no robot kitchen has no recipe workflow and one baker. */
function handLevelColumns(
  columns: readonly CrmColumn<BakeStockLevelView>[],
): readonly CrmColumn<BakeStockLevelView>[] {
  return columns.filter(
    (column) => column.id !== "recipe" && column.id !== "kitchen",
  );
}

function recipeText(level: BakeStockLevelView, text: BakesText): string {
  if (level.workflowId === null) return text.noWorkflow;
  return level.recipe === null
    ? text.noRevision
    : text.revision(level.recipe.title, level.recipe.revision);
}

function bakerText(level: BakeStockLevelView, text: BakesText): string {
  return level.kitchenLocation === null
    ? text.byHand
    : text.byRobots(level.kitchenLocation);
}

function proposalColumnsOf(
  text: BakesText,
): readonly CrmColumn<BakeProposalView>[] {
  const state = (item: BakeProposalView) => text.proposals.state[item.state];
  return [
    {
      id: "product",
      label: text.column.product,
      kind: "text",
      value: (item) => item.productName,
      render: (item) => item.productName,
    },
    {
      id: "quantity",
      label: text.column.pieces,
      kind: "number",
      align: "end",
      value: (item) => item.quantityPieces,
      render: (item) => item.quantityPieces,
    },
    {
      id: "groups",
      label: text.column.mouldGroups,
      kind: "number",
      align: "end",
      value: (item) => item.mouldGroups,
      render: (item) => item.mouldGroups,
    },
    {
      id: "oven",
      label: text.column.oven,
      kind: "text",
      value: (item) => item.oven?.name ?? null,
      render: (item) => item.oven?.name ?? text.none,
    },
    {
      id: "state",
      label: text.column.state,
      kind: "text",
      value: state,
      render: (item) => (
        <span className={`bakes-state bakes-state-${item.state}`}>
          {state(item)}
        </span>
      ),
    },
    {
      id: "proposed",
      label: text.column.proposed,
      kind: "number",
      align: "end",
      value: (item) => item.proposedAt,
      render: (item) => clockTime(item.proposedAt),
    },
  ];
}

function clockTime(at: number): string {
  return new Intl.DateTimeFormat(portalLocale(), {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(at));
}

type LevelForm = Readonly<{
  inventoryItemId: string;
  levelPieces: string;
  piecesPerGroup: string;
  baker: "person" | "robots";
  workflowId: string;
  kitchenLocation: string;
  /** Plan 106 D8: `HH:MM`, or empty for no deadline. */
  decideTime: string;
  decideDay: "before" | "same";
  /** Plan 106 D12: the most pieces in one day, or empty for no limit. */
  limitPieces: string;
}>;

/** D8: minutes from 00:00 of the sale day; negative on the day before. */
function decideByMinuteOf(form: LevelForm): number | null {
  const match = /^(\d{2}):(\d{2})$/u.exec(form.decideTime);
  if (match === null) return null;
  const minute = Number(match[1]) * 60 + Number(match[2]);
  return form.decideDay === "before" ? minute - 1440 : minute;
}

/** D12: a whole number of pieces, null when empty, or "invalid". */
function limitOf(form: LevelForm): number | null | "invalid" {
  const text = form.limitPieces.trim();
  if (text === "") return null;
  const value = Number(text);
  return Number.isInteger(value) && value >= 1 && value <= 10_000
    ? value
    : "invalid";
}

function LevelDrawer(
  props: Readonly<{
    organisationId: string;
    board: BakeBoard;
    level: BakeStockLevelView | "new" | null;
    mayEdit: boolean;
    close: () => void;
    saved: () => void;
  }>,
): React.ReactNode {
  const { board, level, mayEdit } = props;
  const text = useMessages(BAKES_MESSAGES);
  const words = text.levelDrawer;
  const existing = level === "new" || level === null ? null : level;
  const [form, setForm] = React.useState<LevelForm>(() => ({
    inventoryItemId:
      existing?.inventoryItemId ?? board.products[0]?.inventoryItemId ?? "",
    // The form sets the one level; a weekday's own level comes from the plan.
    levelPieces: String(existing?.baseLevelPieces ?? 12),
    piecesPerGroup: String(existing?.piecesPerGroup ?? 6),
    baker: (existing?.workflowId ?? null) === null ? "person" : "robots",
    workflowId: existing?.workflowId ?? board.workflows[0]?.workflowId ?? "",
    kitchenLocation:
      existing?.kitchenLocation ?? board.kitchenLocations[0] ?? "",
    decideTime:
      existing?.decideByMinute == null
        ? ""
        : clockOfMinute(existing.decideByMinute),
    decideDay: (existing?.decideByMinute ?? -1) < 0 ? "before" : "same",
    limitPieces:
      existing?.limitPieces == null ? "" : String(existing.limitPieces),
  }));
  const limit = limitOf(form);
  const save = useMutation((input: LevelForm, idempotencyKey: string) => {
    // Save takes no invalid limit: its button is off until the field is right.
    const pieces = limitOf(input);
    return saveBakeLevel(
      props.organisationId,
      {
        inventoryItemId: input.inventoryItemId,
        productName:
          board.products.find(
            (product) => product.inventoryItemId === input.inventoryItemId,
          )?.name ??
          existing?.productName ??
          input.inventoryItemId,
        levelPieces: Number(input.levelPieces),
        piecesPerGroup: Number(input.piecesPerGroup),
        ...(input.baker === "person"
          ? { workflowId: null, kitchenLocation: null }
          : {
              workflowId: input.workflowId,
              kitchenLocation: input.kitchenLocation,
            }),
        expectedRevision: existing?.revision ?? null,
        decideByMinute: decideByMinuteOf(input),
        limitPieces: pieces === "invalid" ? null : pieces,
      },
      idempotencyKey,
    );
  });
  const state = save.state("level");
  const productItems = board.products.map((product) => ({
    value: product.inventoryItemId,
    label: product.name,
  }));
  const workflowItems = board.workflows.map((workflow) => ({
    value: workflow.workflowId,
    label: text.revision(workflow.title, workflow.revision),
  }));
  const bakers = [
    { value: "person", label: text.byHand },
    { value: "robots", label: text.robotsOfKitchen },
  ];
  const locationItems = board.kitchenLocations.map((location) => ({
    value: location,
    label: location,
  }));
  // A shop with no robot kitchen has one way to bake, and no choice to make.
  const mayChooseRobots =
    (locationItems.length > 0 && workflowItems.length > 0) ||
    (existing?.workflowId ?? null) !== null;
  const byRobots = form.baker === "robots";
  const decideDays = [
    { value: "before", label: words.dayBefore },
    { value: "same", label: words.sameDay },
  ];
  const set =
    (field: Exclude<keyof LevelForm, "baker" | "decideDay">) =>
    (value: string | null) => {
      if (value !== null)
        setForm((current) => ({ ...current, [field]: value }));
    };
  return (
    <SideDrawer
      open={level !== null}
      title={existing === null ? words.add : existing.productName}
      close={props.close}
      footer={
        mayEdit ? (
          <Button
            variant="primary"
            disabled={state.kind === "running" || limit === "invalid"}
            onClick={() => {
              void save.run("level", form).then((outcome) => {
                if (outcome.kind === "done") props.saved();
              });
            }}
          >
            {words.save}
          </Button>
        ) : undefined
      }
    >
      <div className="side-drawer-body bakes-form">
        {mayEdit ? (
          <>
            {existing === null ? (
              <SelectField
                className="bakes-field"
                label={words.product}
                items={productItems}
                value={form.inventoryItemId}
                onChange={set("inventoryItemId")}
              />
            ) : null}
            <label className="bakes-field">
              {words.levelPieces}
              <input
                inputMode="numeric"
                value={form.levelPieces}
                onChange={(event) => set("levelPieces")(event.target.value)}
              />
            </label>
            <label className="bakes-field">
              {byRobots ? words.groupPieces : words.trayPieces}
              <input
                inputMode="numeric"
                value={form.piecesPerGroup}
                onChange={(event) => set("piecesPerGroup")(event.target.value)}
              />
            </label>
            {mayChooseRobots ? (
              <SelectField
                className="bakes-field"
                label={words.bakedBy}
                items={bakers}
                value={form.baker}
                onChange={(value) => {
                  if (value === "person" || value === "robots")
                    setForm((current) => ({ ...current, baker: value }));
                }}
              />
            ) : null}
            {byRobots ? (
              <>
                <SelectField
                  className="bakes-field"
                  label={words.workflow}
                  items={workflowItems}
                  value={form.workflowId}
                  onChange={set("workflowId")}
                />
                <SelectField
                  className="bakes-field"
                  label={words.location}
                  items={locationItems}
                  value={form.kitchenLocation}
                  onChange={set("kitchenLocation")}
                />
              </>
            ) : null}
            <label className="bakes-field">
              {words.decideBy}
              <input
                type="time"
                value={form.decideTime}
                onChange={(event) => set("decideTime")(event.target.value)}
              />
            </label>
            {form.decideTime === "" ? null : (
              <SelectField
                className="bakes-field"
                label={words.decideOn}
                items={decideDays}
                value={form.decideDay}
                onChange={(value) => {
                  if (value === "before" || value === "same")
                    setForm((current) => ({ ...current, decideDay: value }));
                }}
              />
            )}
            <label className="bakes-field">
              {words.limit}
              <input
                inputMode="numeric"
                value={form.limitPieces}
                aria-invalid={limit === "invalid"}
                onChange={(event) => set("limitPieces")(event.target.value)}
              />
            </label>
            {limit === "invalid" ? (
              <p className="bakes-refusal" role="alert">
                {words.limitInvalid}
              </p>
            ) : null}
            {state.kind === "failed" ? (
              <p className="bakes-refusal" role="alert">
                {refusalText(state.error)}
              </p>
            ) : null}
            {existing === null || existing.dayLevels.length === 0 ? null : (
              <dl className="bakes-facts">
                <DayLevels level={existing} text={text} />
              </dl>
            )}
          </>
        ) : existing === null ? null : (
          <dl className="bakes-facts">
            <dt>{words.level}</dt>
            <dd>{words.pieces(existing.baseLevelPieces)}</dd>
            <DayLevels level={existing} text={text} />
            <dt>{byRobots ? words.mouldGroup : words.tray}</dt>
            <dd>{words.pieces(existing.piecesPerGroup)}</dd>
            <dt>{words.decideBy}</dt>
            <dd>
              {existing.decideByMinute === null
                ? words.noDeadline
                : words.decideAt(
                    clockOfMinute(existing.decideByMinute),
                    existing.decideByMinute < 0,
                  )}
            </dd>
            <dt>{words.limitShort}</dt>
            <dd>
              {existing.limitPieces === null
                ? words.noLimit
                : words.pieces(existing.limitPieces)}
            </dd>
            <dt>{words.recipe}</dt>
            <dd>{recipeText(existing, text)}</dd>
            <dt>{words.bakedBy}</dt>
            <dd>{bakerText(existing, text)}</dd>
          </dl>
        )}
      </div>
    </SideDrawer>
  );
}

/**
 * Plan 106: the level of each weekday that has its own, from an accepted
 * suggestion of the plan, and the one level of the other days. A level from
 * a later date names that date.
 */
function DayLevels(
  props: Readonly<{ level: BakeStockLevelView; text: BakesText }>,
): React.ReactNode {
  const { level } = props;
  const words = props.text.levelDrawer;
  if (level.dayLevels.length === 0) return null;
  const today = localToday();
  // Monday first, as a week of the shop.
  const days = [...level.dayLevels].sort(
    (first, second) => ((first.weekday + 6) % 7) - ((second.weekday + 6) % 7),
  );
  return (
    <>
      <dt>{words.dayLevels}</dt>
      <dd>
        <ul className="bakes-day-levels">
          {days.map((day) => (
            <li key={day.weekday}>
              {words.dayLevel(
                weekdayName(day.weekday),
                day.levelPieces,
                day.effectiveFrom > today
                  ? dateWords(day.effectiveFrom, "short")
                  : null,
              )}
            </li>
          ))}
          <li>{words.otherDays(level.baseLevelPieces)}</li>
        </ul>
      </dd>
    </>
  );
}

function ProposalDrawer(
  props: Readonly<{
    organisationId: string;
    proposal: BakeProposalView | null;
    hasRun: boolean;
    mayDecide: boolean;
    close: () => void;
    decided: () => void;
  }>,
): React.ReactNode {
  const { proposal } = props;
  const text = useMessages(BAKES_MESSAGES);
  const words = text.proposalDrawer;
  const language = useLanguage();
  const [reason, setReason] = React.useState("");
  const decide = useMutation(
    (
      input: Readonly<
        { decision: "approve" } | { decision: "reject"; reason: string }
      >,
      idempotencyKey: string,
    ) =>
      proposal === null
        ? Promise.resolve()
        : decideBake(
            props.organisationId,
            proposal.proposalId,
            input,
            idempotencyKey,
          ),
    () => props.decided(),
  );
  const state = decide.state("decision");
  const open = proposal?.state === "open" && props.mayDecide;
  return (
    <SideDrawer
      open={proposal !== null}
      title={
        proposal === null
          ? words.title
          : words.named(proposal.quantityPieces, proposal.productName)
      }
      close={props.close}
      footer={
        open ? (
          <div className="bakes-actions">
            <Button
              variant="danger"
              disabled={state.kind === "running" || reason.trim() === ""}
              onClick={() =>
                void decide.run("decision", {
                  decision: "reject",
                  reason: reason.trim(),
                })
              }
            >
              {words.reject}
            </Button>
            <Button
              variant="primary"
              disabled={state.kind === "running" || proposal?.oven === null}
              onClick={() =>
                void decide.run("decision", { decision: "approve" })
              }
            >
              {words.approve}
            </Button>
          </div>
        ) : undefined
      }
    >
      {proposal === null ? null : (
        <div className="side-drawer-body bakes-form">
          <dl className="bakes-facts">
            <dt>{words.state}</dt>
            <dd>{text.proposals.state[proposal.state]}</dd>
            <dt>{words.quantity}</dt>
            <dd>
              {words.inGroups(
                proposal.quantityPieces,
                proposal.mouldGroups,
                proposal.piecesPerGroup,
              )}
            </dd>
            <dt>{words.recipe}</dt>
            <dd>
              {text.revision(proposal.workflowId, proposal.workflowRevision)}
            </dd>
            <dt>{words.oven}</dt>
            <dd>
              {proposal.oven === null
                ? words.noOven(proposal.kitchenLocation)
                : words.ovenAt(proposal.oven.name, proposal.kitchenLocation)}
            </dd>
            <dt>{words.counter}</dt>
            <dd>
              {words.ofLevel(proposal.stockAvailable, proposal.stockLevel)}
            </dd>
            <dt>{words.proposedBy}</dt>
            <dd>
              {proposal.origin === "stock" ? words.fromStock : words.fromChat}
            </dd>
            {proposal.decision === null ? null : (
              <>
                <dt>{words.decision}</dt>
                <dd>
                  {words.decided(
                    proposal.decision.reason === null,
                    proposal.decision.via === "slack",
                    // English names the role by its id, as before.
                    language === "en"
                      ? proposal.decision.role
                      : roleName(proposal.decision.role, language),
                  )}
                </dd>
                {proposal.decision.reason === null ? null : (
                  <>
                    <dt>{words.reason}</dt>
                    <dd>{proposal.decision.reason}</dd>
                  </>
                )}
              </>
            )}
          </dl>
          {open ? (
            <label className="bakes-field">
              {words.rejectReason}
              <textarea
                rows={3}
                maxLength={500}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
          ) : null}
          {state.kind === "failed" ? (
            <p className="bakes-refusal" role="alert">
              {refusalText(state.error)}
            </p>
          ) : null}
          {props.hasRun ? (
            <BakeRunPanel
              organisationId={props.organisationId}
              proposalId={proposal.proposalId}
            />
          ) : null}
        </div>
      )}
    </SideDrawer>
  );
}
