import {
  useSurfacePlace,
  useSurfaceRecord,
} from "@kiji-kinetics/ui/features/surface-observation";
import React from "react";
import { flushSync } from "react-dom";
import { Link } from "react-router";
import type {
  CounterRegisterBasketLine,
  CounterRegisterMenuEntry,
  CounterRegisterPaymentMethod,
  CounterRegisterSnapshot,
  RegisterViewCommand,
} from "@kiji-kinetics/control-api";
import type { CounterSale } from "@kiji-kinetics/control-api/portal/counter-sale";
import { Button, EmptyState, useLatestRead } from "@kiji-kinetics/ui/index";
import { PageHeadingActions } from "@kiji-kinetics/ui/page-heading-actions";
import { ProductThumb } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { operationFailure } from "@kiji-kinetics/ui/operation-failure";
import { requestOperation } from "@kiji-kinetics/control/portal/operation-client";
import {
  cancelCounterSaleCollection,
  collectCounterSale,
  counterSaleGuidance,
  defaultCounterSaleMutate,
  handOverCounterSale,
  markCounterSalePickupReady,
  openRegisterMenuSale,
  proposeCounterSaleCancellation,
  readCounterRegister,
  readCounterSale,
  reconcileCounterSale,
  recordCounterSaleCash,
  recordCounterSaleHandoffResult,
} from "../terminals/counter-sale-api";
import { SaleFacts } from "../terminals/sale-facts";
import { formatMoneyMinorEnglish as formatMoney } from "@kiji-kinetics/ui/formatting";
import { storefrontPercentageTax } from "@kiji-kinetics/commerce-contracts/percentage-tax";
import { RegisterModifierDrawer } from "./modifier-drawer";
import { QuantityStepper } from "./quantity-stepper";
import { ReceiptPrintControl } from "./receipt-print";
import { RegisterPageViewSource } from "./register-surface";
import { SoldOutAskPopover } from "./sold-out-ask";
import { REGISTER_MESSAGES, type RegisterMessages } from "./register-messages";
import { CAFE_MESSAGES } from "../cafe-messages";
import {
  isSquarePosHandoffSession,
  readSquarePosAnswer,
  squarePosHandoffLink,
} from "@kiji-kinetics/area-cafe-contract/ui/features/register/square-pos-handoff";
import "./register.css";

const REGISTER_POLL = { everyMs: 10_000 } as const;
const JPY_QUICK_BILLS = [1_000, 5_000, 10_000] as const;
/** The most of one line, when the counter's policy gives no limit. */
const LINE_QUANTITY_LIMIT = 20;

type RegisterRouteProps = Readonly<{
  organisationId: string;
  /** Counters & payments, where a person turns on cash or adds a terminal. */
  countersHref?: string;
  /**
   * True for a person who may send a cancellation for approval: an owner or
   * an admin. The Register shows "Cancel sale" only to them.
   */
  canCancelSale?: boolean;
  /** Orders, where the approval of a cancellation waits. */
  ordersHref?: string;
  /**
   * Actions of another area in the page heading, which the Portal gives,
   * such as Add a receipt of the Books (Plan 110).
   */
  headingActions?: React.ReactNode;
}>;

/**
 * The Register in its pane. The layout measures this pane and not the
 * window, because the sidebar and the chat take width from the page.
 */
export function RegisterRoute(props: RegisterRouteProps): React.ReactNode {
  return (
    <div className="register-page">
      <RegisterCounter {...props} />
    </div>
  );
}

function RegisterCounter(props: RegisterRouteProps): React.ReactNode {
  const loadRegister = React.useCallback(
    () => readCounterRegister(props.organisationId),
    [props.organisationId],
  );
  const { read: registerRead, reload } = useLatestRead(
    loadRegister,
    REGISTER_POLL,
  );
  const snapshot = registerRead.kind === "ready" ? registerRead.value : null;

  const [selectedSectionId, setSelectedSectionId] = React.useState<string>("");
  const [basket, setBasket] = React.useState<
    readonly CounterRegisterBasketLine[]
  >([]);
  const [drawerEntry, setDrawerEntry] =
    React.useState<CounterRegisterMenuEntry | null>(null);
  const [cashInput, setCashInput] = React.useState<string>("");
  const [paymentMethod, setPaymentMethod] =
    React.useState<CounterRegisterPaymentMethod>("card");
  const [activeSale, setActiveSale] = React.useState<CounterSale | null>(null);
  const [busyAction, setBusyAction] = React.useState<string | null>(null);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  /** The order whose cancellation this Register sent for approval. */
  const [cancellationSentFor, setCancellationSentFor] = React.useState<
    string | null
  >(null);
  const messages = useMessages(REGISTER_MESSAGES);
  const cafe = useMessages(CAFE_MESSAGES);

  const snapshotRef = React.useRef<CounterRegisterSnapshot | null>(null);
  snapshotRef.current = snapshot;
  const activeSaleRef = React.useRef<CounterSale | null>(null);
  activeSaleRef.current = activeSale;
  // The basket of the last render, for a page command of the agent.
  const basketRef = React.useRef(basket);
  basketRef.current = basket;

  // Recover an open or pending sale pinned in the URL query across reloads.
  // After the Square Point of Sale app, the query also carries the app's
  // answer: send it once, then drop it from the address.
  React.useEffect(() => {
    const answer = readSquarePosAnswer(window.location.search);
    if (answer !== null) {
      dropSquarePosAnswer();
      setBusyAction("reconcile");
      void recordCounterSaleHandoffResult(props.organisationId, answer)
        .then((sale) => {
          setActiveSale(sale);
          if (sale.state === "complete") setBasket([]);
        })
        .catch((error: unknown) => {
          setErrorMessage(errorText(error));
          return readCounterSale(props.organisationId, answer.checkoutId).then(
            setActiveSale,
          );
        })
        .catch(() => setPinnedSaleId(null))
        .finally(() => setBusyAction(null));
      return;
    }
    const pinned = new URLSearchParams(window.location.search).get("sale");
    if (!pinned) return;
    void readCounterSale(props.organisationId, pinned)
      .then((sale) => setActiveSale(sale))
      .catch(() => setPinnedSaleId(null));
  }, [props.organisationId]);

  // Keep selected section valid as menu loads.
  React.useEffect(() => {
    const first = snapshot?.menu?.sections[0]?.sectionId ?? "";
    if (
      first.length > 0 &&
      !snapshot?.menu?.sections.some((s) => s.sectionId === selectedSectionId)
    ) {
      setSelectedSectionId(first);
    }
  }, [snapshot, selectedSectionId]);

  const addEntryToBasket = React.useCallback(
    (
      entry: CounterRegisterMenuEntry,
      modifierOptionIds: readonly string[],
      quantity: number,
    ) => {
      // An entry comes from the menu of the page; with no menu, no line.
      const menuId = snapshotRef.current?.menu?.menuId;
      if (menuId === undefined) return;
      const sortedIds = [...modifierOptionIds].sort();
      const lineKey = `${entry.menuEntryId}:${sortedIds.join(",")}`;
      const chosenOptions = entry.modifierGroups.flatMap((group) =>
        group.options.filter((opt) => sortedIds.includes(opt.modifierOptionId)),
      );
      const deltaMinor = chosenOptions.reduce(
        (sum, opt) => sum + opt.priceDeltaMinor,
        0,
      );
      const unitPriceMinor = entry.unitPrice.amountMinor + deltaMinor;
      const most = lineQuantityLimit(snapshotRef.current);
      setBasket((prev) => {
        const existing = prev.find((line) => line.lineKey === lineKey);
        if (existing !== undefined)
          return withLineQuantity(
            prev,
            lineKey,
            existing.quantity + quantity,
            most,
          );
        return [
          ...prev,
          {
            lineKey,
            menuId,
            menuEntryId: entry.menuEntryId,
            title: entry.title,
            modifierOptionIds: sortedIds,
            modifierLabels: chosenOptions.map((opt) => opt.name),
            quantity: Math.min(most, quantity),
            unitPriceMinor,
            currency: entry.unitPrice.currency,
          },
        ];
      });
      setErrorMessage(null);
    },
    [],
  );

  const setLineQuantity = React.useCallback(
    (lineKey: string, quantity: number) => {
      const most = lineQuantityLimit(snapshotRef.current);
      setBasket((prev) => withLineQuantity(prev, lineKey, quantity, most));
    },
    [],
  );

  // Plan 87 / Plan 90 surface view source so Sous Chef can stage basket items
  // without touching money movement.
  const runSurfaceCommand = React.useCallback(
    async (command: RegisterViewCommand) => {
      if (activeSaleRef.current !== null) {
        return {
          kind: "rejected" as const,
          message: "Finish or clear the active sale before staging new items.",
        };
      }
      const current = snapshotRef.current;
      if (current?.menu === null || current === null) {
        return {
          kind: "rejected" as const,
          message: "No published café menu is loaded on Register.",
        };
      }
      switch (command.name) {
        case "register_add_item": {
          const entry = current.menu.sections
            .flatMap((section) => section.entries)
            .find((e) => e.menuEntryId === command.menuEntryId);
          if (entry === undefined) {
            return {
              kind: "rejected" as const,
              message: `Menu entry ${command.menuEntryId} is not on the published menu.`,
            };
          }
          if (!entry.available) {
            return {
              kind: "rejected" as const,
              message: `${entry.title} is currently sold out.`,
            };
          }
          // The page is captured for the agent right after this answer. So
          // each change renders before the answer: the capture then shows
          // the basket after the change, not the basket before it.
          flushSync(() =>
            addEntryToBasket(
              entry,
              command.modifierOptionIds ?? [],
              command.quantity ?? 1,
            ),
          );
          return { kind: "done" as const };
        }
        case "register_update_line":
        case "register_remove_line": {
          const { lineKey } = command;
          if (!basketRef.current.some((line) => line.lineKey === lineKey))
            return {
              kind: "rejected" as const,
              message: `The basket has no line ${lineKey}. Read the basket lines of the page first.`,
            };
          const quantity =
            command.name === "register_remove_line" ? 0 : command.quantity;
          flushSync(() => setLineQuantity(lineKey, quantity));
          return { kind: "done" as const };
        }
        case "register_clear_basket":
          flushSync(() => setBasket([]));
          return { kind: "done" as const };
      }
    },
    [addEntryToBasket, setLineQuantity],
  );

  const ticketRef = React.useRef<HTMLElement | null>(null);
  const surfaceRef = React.useRef<RegisterPageViewSource | null>(null);
  React.useEffect(() => {
    const source = new RegisterPageViewSource(
      props.organisationId,
      runSurfaceCommand,
    );
    surfaceRef.current = source;
    source.register();
    return () => {
      source.unregister();
      surfaceRef.current = null;
    };
  }, [props.organisationId, runSurfaceCommand]);

  const sections = snapshot?.menu?.sections ?? [];
  useSurfacePlace({
    page: "register",
    filter:
      sections.length === 0
        ? null
        : {
            name:
              sections.find((each) => each.sectionId === selectedSectionId)
                ?.name ?? null,
            names: sections.map((each) => each.name),
            choose: (name) =>
              setSelectedSectionId(
                (sections.find((each) => each.name === name) ?? sections[0]!)
                  .sectionId,
              ),
          },
    unsaved: basket.length > 0,
  });
  useSurfaceRecord(
    "register",
    activeSale === null
      ? null
      : {
          kind: "counter_sale",
          id: activeSale.checkoutId,
          label: activeSale.pickupCode ?? activeSale.checkoutId,
        },
  );

  if (surfaceRef.current !== null) {
    surfaceRef.current.state =
      snapshot === null ? null : { snapshot, basket, activeSale };
  }

  if (registerRead.kind === "loading") {
    return <p>{messages.loading}</p>;
  }
  if (registerRead.kind === "failed" || snapshot === null) {
    return (
      <EmptyState
        title={messages.unavailable}
        description={messages.unavailableDetail}
      />
    );
  }
  if (snapshot.menu === null || snapshot.menu.sections.length === 0) {
    return (
      <EmptyState title={messages.noMenu} description={messages.noMenuDetail} />
    );
  }

  const activeSection =
    snapshot.menu.sections.find((s) => s.sectionId === selectedSectionId) ??
    snapshot.menu.sections[0]!;
  const subtotalMinor = basket.reduce(
    (sum, line) => sum + line.unitPriceMinor * line.quantity,
    0,
  );
  const itemCount = basket.reduce((sum, line) => sum + line.quantity, 0);
  // The engine quotes the sale with the same rule, so the ticket shows the
  // tax and the amount to pay before the sale opens.
  const taxRule =
    snapshot.policy?.tax.kind === "percentage" ? snapshot.policy.tax : null;
  const taxed =
    taxRule === null
      ? undefined
      : storefrontPercentageTax(subtotalMinor, taxRule);
  const basketTotalMinor = taxed?.total ?? subtotalMinor;
  const most = lineQuantityLimit(snapshot);
  const inBasket = new Map<string, number>();
  for (const line of basket)
    inBasket.set(
      line.menuEntryId,
      (inBasket.get(line.menuEntryId) ?? 0) + line.quantity,
    );
  const parsedCashMinor = parseCashMinor(cashInput, basketTotalMinor);
  const changeDueMinor =
    parsedCashMinor !== null && parsedCashMinor >= basketTotalMinor
      ? parsedCashMinor - basketTotalMinor
      : null;
  const canCash = snapshot.policy?.cashEnabled === true;
  const canTerminal = snapshot.terminal.assigned && snapshot.terminal.ready;
  const onIpad = snapshot.terminal.targetKind === "square_pos_app";

  function onTileClick(entry: CounterRegisterMenuEntry): void {
    if (!entry.available || activeSale !== null) return;
    if (entry.modifierGroups.length > 0) {
      setDrawerEntry(entry);
      return;
    }
    addEntryToBasket(entry, [], 1);
  }

  /** Takes one of an entry back: from the line of it that was added last. */
  function takeOne(menuEntryId: string): void {
    const line = [...basket]
      .reverse()
      .find((candidate) => candidate.menuEntryId === menuEntryId);
    if (line !== undefined) setLineQuantity(line.lineKey, line.quantity - 1);
  }

  async function handleCashSale(): Promise<void> {
    if (snapshot === null || basket.length === 0 || parsedCashMinor === null)
      return;
    if (parsedCashMinor < basketTotalMinor) {
      setErrorMessage(messages.lessThanBasket);
      return;
    }
    setBusyAction("cash");
    setErrorMessage(null);
    try {
      const opened = await openRegisterMenuSale(
        props.organisationId,
        {
          pantryLocationId: snapshot.pantryLocationId,
          tenderMode: "cash",
          lines: basket,
        },
        requestOperation,
      );
      setPinnedSaleId(opened.checkoutId);
      const settled = await recordCounterSaleCash(
        props.organisationId,
        opened,
        {
          amountMinor: parsedCashMinor,
          currency: snapshot.currency,
        },
        requestOperation,
      );
      setActiveSale(settled);
      setBasket([]);
      setCashInput("");
      reload();
    } catch (error) {
      setErrorMessage(errorText(error));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleTerminalSale(): Promise<void> {
    if (snapshot === null || basket.length === 0) return;
    setBusyAction("terminal");
    setErrorMessage(null);
    try {
      const opened = await openRegisterMenuSale(
        props.organisationId,
        {
          pantryLocationId: snapshot.pantryLocationId,
          tenderMode: "terminal",
          lines: basket,
        },
        requestOperation,
      );
      setPinnedSaleId(opened.checkoutId);
      setActiveSale(opened);
      const collected = await collectCounterSale(
        props.organisationId,
        opened,
        opened.quote?.amount ?? {
          amountMinor: basketTotalMinor,
          currency: snapshot.currency,
        },
        defaultCounterSaleMutate,
        paymentMethod,
      );
      // The Square Point of Sale app takes the payment and returns to the
      // callback page, which brings the browser back to this sale.
      if (isSquarePosHandoffSession(collected.session)) {
        window.location.assign(
          squarePosHandoffLink(
            collected.session,
            {
              checkoutId: opened.checkoutId,
              paymentAttemptId: collected.paymentAttemptId,
            },
            {
              origin: window.location.origin,
              registerPath: window.location.pathname,
            },
          ),
        );
        return;
      }
      const updated = await readCounterSale(
        props.organisationId,
        opened.checkoutId,
      );
      setActiveSale(updated);
      reload();
    } catch (error) {
      setErrorMessage(errorText(error));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCheckTerminal(): Promise<void> {
    if (activeSale === null) return;
    setBusyAction("reconcile");
    setErrorMessage(null);
    try {
      const updated = await reconcileCounterSale(
        props.organisationId,
        activeSale.checkoutId,
        requestOperation,
      );
      setActiveSale(updated);
      if (updated.state === "complete") setBasket([]);
      reload();
    } catch (error) {
      setErrorMessage(errorText(error));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCancelTerminal(): Promise<void> {
    if (activeSale === null) return;
    setBusyAction("cancel");
    setErrorMessage(null);
    try {
      const updated = await cancelCounterSaleCollection(
        props.organisationId,
        activeSale.checkoutId,
        requestOperation,
      );
      setActiveSale(updated);
      reload();
    } catch (error) {
      setErrorMessage(errorText(error));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSwitchToCash(): Promise<void> {
    if (
      activeSale === null ||
      snapshot === null ||
      activeSale.quote === null ||
      (activeSale.state !== "awaiting_collection" &&
        activeSale.state !== "declined" &&
        activeSale.state !== "expired")
    ) {
      return;
    }
    const targetMinor = activeSale.quote.amount.amountMinor;
    const cashMinor = parseCashMinor(cashInput, targetMinor) ?? targetMinor;
    if (cashMinor < targetMinor) {
      setErrorMessage(messages.lessThanSale);
      return;
    }
    setBusyAction("cash");
    setErrorMessage(null);
    try {
      // If the prior terminal checkout expired/declined, open a fresh cash checkout
      // from the staged basket; otherwise settle the open checkout directly.
      let saleToSettle = activeSale;
      if (activeSale.state !== "awaiting_collection" && basket.length > 0) {
        saleToSettle = await openRegisterMenuSale(
          props.organisationId,
          {
            pantryLocationId: snapshot.pantryLocationId,
            tenderMode: "cash",
            lines: basket,
          },
          requestOperation,
        );
        setPinnedSaleId(saleToSettle.checkoutId);
      }
      const settled = await recordCounterSaleCash(
        props.organisationId,
        saleToSettle,
        { amountMinor: cashMinor, currency: snapshot.currency },
        requestOperation,
      );
      setActiveSale(settled);
      setBasket([]);
      setCashInput("");
      reload();
    } catch (error) {
      setErrorMessage(errorText(error));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleHandOverNow(): Promise<void> {
    if (activeSale === null) return;
    setBusyAction("handover");
    setErrorMessage(null);
    try {
      let sale = activeSale;
      if (sale.afterSale?.fulfillment.state !== "ready_for_pickup") {
        sale = await markCounterSalePickupReady(
          props.organisationId,
          sale.checkoutId,
          defaultCounterSaleMutate,
        );
      }
      sale = await handOverCounterSale(
        props.organisationId,
        sale.checkoutId,
        defaultCounterSaleMutate,
      );
      setActiveSale(sale);
      reload();
    } catch (error) {
      setErrorMessage(errorText(error));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCancelSale(): Promise<void> {
    const order = activeSale?.afterSale?.order;
    if (order === undefined) return;
    setBusyAction("cancel-sale");
    setErrorMessage(null);
    try {
      await proposeCounterSaleCancellation(
        props.organisationId,
        order,
        defaultCounterSaleMutate,
      );
      setCancellationSentFor(order.id);
    } catch (error) {
      setErrorMessage(errorText(error));
    } finally {
      setBusyAction(null);
    }
  }

  function handleNewSale(): void {
    setActiveSale(null);
    setPinnedSaleId(null);
    setBasket([]);
    setCashInput("");
    setErrorMessage(null);
  }

  const canSwitchToCash =
    canCash &&
    activeSale !== null &&
    (activeSale.state === "awaiting_collection" ||
      activeSale.state === "declined" ||
      activeSale.state === "expired");

  return (
    <div className="register-layout">
      {props.headingActions === undefined ? null : (
        <PageHeadingActions>{props.headingActions}</PageHeadingActions>
      )}
      <section className="register-catalog" aria-label={messages.cafeMenu}>
        <p className="register-facts">
          {messages.facts(
            canCash,
            terminalFact(snapshot.terminal, messages),
            snapshot.openQueueCount,
          )}
        </p>

        <div
          className="register-tabs"
          role="tablist"
          aria-label={messages.menuSections}
        >
          {snapshot.menu.sections.map((section) => (
            <button
              key={section.sectionId}
              type="button"
              role="tab"
              className="register-tab"
              aria-selected={section.sectionId === activeSection.sectionId}
              onClick={() => setSelectedSectionId(section.sectionId)}
            >
              {section.name}
            </button>
          ))}
        </div>

        <div className="register-grid">
          {activeSection.entries.map((entry) => {
            const count = inBasket.get(entry.menuEntryId) ?? 0;
            return (
              <div
                key={entry.menuEntryId}
                className="register-tile"
                data-surface-target={`register:item:${entry.menuEntryId}`}
              >
                {entry.available ? (
                  <button
                    type="button"
                    className="register-tile-add"
                    disabled={activeSale !== null}
                    onClick={() => onTileClick(entry)}
                  >
                    <RegisterTileFace
                      entry={entry}
                      note={
                        entry.modifierGroups.length > 0 && count === 0 ? (
                          <span>{messages.options}</span>
                        ) : null
                      }
                    />
                  </button>
                ) : (
                  // Plan 106: a sold-out key records the customers who ask.
                  <SoldOutAskPopover
                    organisationId={props.organisationId}
                    variantId={entry.variantId}
                    title={entry.title}
                    disabled={activeSale !== null}
                    messages={messages.sellOutAsks}
                  >
                    <RegisterTileFace
                      entry={entry}
                      note={
                        <span className="register-sold-out-badge">
                          {messages.soldOut}
                        </span>
                      }
                    />
                  </SoldOutAskPopover>
                )}
                {count === 0 ? null : (
                  <button
                    type="button"
                    className="register-tile-less"
                    aria-label={messages.takeOne(entry.title, count)}
                    disabled={activeSale !== null}
                    onClick={() => takeOne(entry.menuEntryId)}
                  >
                    <span aria-hidden="true">−</span>
                    <span className="register-tile-count">{count}</span>
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* In a narrow pane the ticket is below the keys. This bar keeps the
          count and the total in view, and a tap goes to the ticket. */}
      {basket.length === 0 || activeSale !== null ? null : (
        <button
          type="button"
          className="register-basket-bar"
          onClick={() =>
            ticketRef.current?.scrollIntoView({
              behavior: window.matchMedia("(prefers-reduced-motion: reduce)")
                .matches
                ? "auto"
                : "smooth",
              block: "start",
            })
          }
        >
          <span>{messages.viewBasket(itemCount)}</span>
          <span className="register-basket-bar-total">
            {formatMoney(basketTotalMinor, snapshot.currency)}
          </span>
        </button>
      )}

      <aside
        ref={ticketRef}
        className="register-ticket"
        aria-label={messages.basketAndPayment}
        data-surface-target="register:basket"
      >
        {errorMessage !== null ? (
          <div className="register-error" role="alert">
            {errorMessage}
          </div>
        ) : null}

        {activeSale !== null ? (
          <ActiveSalePanel
            organisationId={props.organisationId}
            sale={activeSale}
            busyAction={busyAction}
            canSwitchToCash={canSwitchToCash}
            cashInput={cashInput}
            setCashInput={setCashInput}
            onCheckTerminal={handleCheckTerminal}
            onCancelTerminal={handleCancelTerminal}
            onSwitchToCash={handleSwitchToCash}
            onHandOverNow={handleHandOverNow}
            onNewSale={handleNewSale}
            onCancelSale={
              props.canCancelSale === true ? handleCancelSale : undefined
            }
            cancellationSent={
              activeSale.afterSale?.order.id === cancellationSentFor
            }
            ordersHref={props.ordersHref}
          />
        ) : (
          <>
            <div className="register-header-bar">
              <h2>{messages.basket}</h2>
              {basket.length > 0 ? (
                <Button variant="secondary" onClick={() => setBasket([])}>
                  {messages.clear}
                </Button>
              ) : null}
            </div>

            {basket.length === 0 ? (
              <p className="register-ticket-note">{messages.noItems}</p>
            ) : (
              <ul className="register-basket-list">
                {basket.map((line) => (
                  <li
                    key={line.lineKey}
                    className="register-basket-row"
                    data-surface-target={`register:line:${line.lineKey}`}
                  >
                    <div className="register-basket-line">
                      <strong>{line.title}</strong>
                      <span className="register-basket-amount">
                        {formatMoney(
                          line.unitPriceMinor * line.quantity,
                          line.currency,
                        )}
                      </span>
                    </div>
                    <div className="register-basket-line">
                      <span className="register-basket-detail">
                        {[
                          ...line.modifierLabels,
                          messages.each(
                            formatMoney(line.unitPriceMinor, line.currency),
                          ),
                        ].join(" · ")}
                      </span>
                      <QuantityStepper
                        of={line.title}
                        quantity={line.quantity}
                        least={0}
                        most={most}
                        onChange={(quantity) =>
                          setLineQuantity(line.lineKey, quantity)
                        }
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <dl className="register-totals">
              {basket.length === 0 ? null : (
                <div className="register-total-row">
                  <dt>{messages.subtotal(itemCount)}</dt>
                  <dd>{formatMoney(subtotalMinor, snapshot.currency)}</dd>
                </div>
              )}
              {basket.length === 0 ||
              taxRule === null ||
              taxed === undefined ? null : (
                <div className="register-total-row">
                  <dt>
                    {messages.tax(
                      taxRateWords(taxRule.basisPoints),
                      taxRule.inclusion === "included",
                    )}
                  </dt>
                  <dd>{formatMoney(taxed.tax, snapshot.currency)}</dd>
                </div>
              )}
              <div className="register-total-row register-total-grand">
                <dt>{cafe.total}</dt>
                <dd>{formatMoney(basketTotalMinor, snapshot.currency)}</dd>
              </div>
            </dl>

            {canCash ? (
              <div className="register-tender-section">
                <h3>{messages.cash}</h3>
                <div className="register-quick-row">
                  <button
                    type="button"
                    className="register-quick-btn"
                    aria-pressed={
                      cashInput === "" || cashInput === String(basketTotalMinor)
                    }
                    disabled={basketTotalMinor === 0}
                    onClick={() => setCashInput(String(basketTotalMinor))}
                  >
                    {messages.exact}
                  </button>
                  {snapshot.currency.toUpperCase() === "JPY"
                    ? JPY_QUICK_BILLS.map((bill) => (
                        <button
                          key={bill}
                          type="button"
                          className="register-quick-btn"
                          aria-pressed={cashInput === String(bill)}
                          disabled={basketTotalMinor === 0}
                          onClick={() => setCashInput(String(bill))}
                        >
                          {formatMoney(bill, "JPY")}
                        </button>
                      ))
                    : null}
                </div>
                <input
                  type="number"
                  min={0}
                  className="register-cash-input"
                  aria-label={messages.cashReceived}
                  placeholder={messages.cashReceivedOf(
                    formatMoney(basketTotalMinor, snapshot.currency),
                  )}
                  value={cashInput}
                  onChange={(event) => setCashInput(event.target.value)}
                />
                {changeDueMinor !== null && basketTotalMinor > 0 ? (
                  <div className="register-change-preview">
                    <span>{messages.changeDue}</span>
                    <strong>
                      {formatMoney(changeDueMinor, snapshot.currency)}
                    </strong>
                  </div>
                ) : null}
                <Button
                  variant="primary"
                  size="lg"
                  className="register-wide"
                  disabled={
                    basket.length === 0 ||
                    busyAction !== null ||
                    parsedCashMinor === null ||
                    parsedCashMinor < basketTotalMinor
                  }
                  onClick={() => void handleCashSale()}
                >
                  {busyAction === "cash"
                    ? messages.recordingCash
                    : messages.completeCashSale(
                        formatMoney(basketTotalMinor, snapshot.currency),
                      )}
                </Button>
              </div>
            ) : null}

            {canTerminal ? (
              <div className="register-tender-section">
                <h3>
                  {onIpad ? messages.squareAppOnIpad : messages.terminalTender}
                </h3>
                <div className="register-method-row">
                  {(onIpad ? IPAD_METHODS : TERMINAL_METHODS).map((method) => (
                    <button
                      key={method}
                      type="button"
                      className="register-method-btn"
                      aria-pressed={
                        paymentMethod === method ||
                        (onIpad &&
                          method === "card" &&
                          paymentMethod === "felica")
                      }
                      onClick={() => setPaymentMethod(method)}
                    >
                      {paymentMethodLabel(messages, method, onIpad)}
                    </button>
                  ))}
                </div>
                <Button
                  variant="primary"
                  size="lg"
                  className="register-wide"
                  disabled={basket.length === 0 || busyAction !== null}
                  onClick={() => void handleTerminalSale()}
                >
                  {busyAction === "terminal"
                    ? onIpad
                      ? messages.openingSquare
                      : messages.sendingToTerminal
                    : onIpad
                      ? messages.openSquareApp(
                          paymentMethodLabel(messages, paymentMethod, true),
                        )
                      : messages.chargeTerminal(
                          paymentMethodLabel(messages, paymentMethod),
                        )}
                </Button>
              </div>
            ) : null}

            {!canCash && !canTerminal ? (
              <p className="register-ticket-note">
                {messages.noTender}{" "}
                {props.countersHref === undefined ? (
                  messages.turnOnInCounters
                ) : (
                  <Link to={props.countersHref}>{messages.turnOn}</Link>
                )}
              </p>
            ) : null}
          </>
        )}
      </aside>

      <RegisterModifierDrawer
        entry={drawerEntry}
        most={most}
        close={() => setDrawerEntry(null)}
        onAdd={({ entry, modifierOptionIds, quantity }) =>
          addEntryToBasket(entry, modifierOptionIds, quantity)
        }
      />
    </div>
  );
}

function ActiveSalePanel(
  props: Readonly<{
    organisationId: string;
    sale: CounterSale;
    busyAction: string | null;
    canSwitchToCash: boolean;
    cashInput: string;
    setCashInput: (value: string) => void;
    onCheckTerminal: () => Promise<void>;
    onCancelTerminal: () => Promise<void>;
    onSwitchToCash: () => Promise<void>;
    onHandOverNow: () => Promise<void>;
    onNewSale: () => void;
    /** Absent for a person who may not send a cancellation for approval. */
    onCancelSale: (() => Promise<void>) | undefined;
    cancellationSent: boolean;
    ordersHref: string | undefined;
  }>,
): React.ReactNode {
  const messages = useMessages(REGISTER_MESSAGES);
  const cafe = useMessages(CAFE_MESSAGES);
  const { sale } = props;
  const total = sale.quote?.amount;
  const completed = sale.state === "complete";
  const handedOver = sale.afterSale?.fulfillment.state === "completed";
  const cancelled = sale.afterSale?.order.state === "cancelled";
  const cash = sale.manualTender ?? null;
  const cashAmount = (amountMinor: number | null, currency: string): string =>
    amountMinor === null ? "—" : formatMoney(amountMinor, currency);

  return (
    <div className="register-pickup-card">
      <h2>{completed ? messages.saleComplete : messages.paymentInProgress}</h2>
      {sale.pickupCode ? (
        <div>
          <div>{messages.pickupCode}</div>
          <div className="register-pickup-code">{sale.pickupCode}</div>
        </div>
      ) : null}
      <p>{counterSaleGuidance(sale)}</p>
      <SaleFacts
        label={cafe.sale}
        rows={[
          total === undefined
            ? null
            : [cafe.total, formatMoney(total.amountMinor, total.currency)],
          cash === null
            ? null
            : [
                messages.cashReceived,
                cashAmount(cash.cashReceivedMinor, cash.currency),
              ],
          cash === null
            ? null
            : [messages.change, cashAmount(cash.changeDueMinor, cash.currency)],
          sale.paymentMethod
            ? [
                cafe.payment,
                `${paymentMethodLabel(messages, sale.paymentMethod)}${sale.tenderBrand ? ` · ${sale.tenderBrand}` : ""}${sale.providerRefundable === false ? messages.cashRefundOnly : ""}`,
              ]
            : null,
        ]}
      />

      {completed ? (
        <div className="register-action-row">
          {cancelled ? (
            <p>{messages.saleCancelled}</p>
          ) : handedOver ? (
            <p>{messages.handedOver}</p>
          ) : (
            <Button
              variant="primary"
              size="lg"
              className="register-wide"
              disabled={props.busyAction !== null}
              onClick={() => void props.onHandOverNow()}
            >
              {props.busyAction === "handover"
                ? messages.handingOver
                : messages.handOverNow}
            </Button>
          )}
          <ReceiptPrintControl
            organisationId={props.organisationId}
            checkoutId={sale.checkoutId}
          />
          <Button variant="secondary" onClick={props.onNewSale}>
            {handedOver || cancelled
              ? messages.newSale
              : messages.queueAndNewSale}
          </Button>
          {/* A paid sale that is not handed over can be cancelled, after an
              owner or admin approves it (Plan 90 Phase 6). */}
          {cancelled || handedOver ? null : props.cancellationSent ? (
            <p role="status">
              {messages.cancellationWaits}{" "}
              {props.ordersHref === undefined ? null : (
                <Link to={props.ordersHref}>{messages.openOrders}</Link>
              )}
            </p>
          ) : props.onCancelSale === undefined ? null : (
            <Button
              variant="danger"
              disabled={props.busyAction !== null}
              onClick={() => void props.onCancelSale?.()}
            >
              {props.busyAction === "cancel-sale"
                ? messages.sendingCancellation
                : messages.cancelSale}
            </Button>
          )}
        </div>
      ) : (
        <div className="register-tender-section">
          <div className="register-action-row">
            <Button
              variant="primary"
              disabled={props.busyAction !== null}
              onClick={() => void props.onCheckTerminal()}
            >
              {props.busyAction === "reconcile"
                ? messages.checking
                : messages.checkTerminal}
            </Button>
            {sale.state === "collecting" ? (
              <Button
                variant="secondary"
                disabled={props.busyAction !== null}
                onClick={() => void props.onCancelTerminal()}
              >
                {props.busyAction === "cancel"
                  ? messages.cancelling
                  : messages.cancelCollection}
              </Button>
            ) : null}
          </div>
          {props.canSwitchToCash ? (
            <div className="register-tender-section">
              <input
                type="number"
                min={0}
                className="register-cash-input"
                aria-label={messages.cashToSettle}
                placeholder={messages.cashOrExact}
                value={props.cashInput}
                onChange={(event) => props.setCashInput(event.target.value)}
              />
              <Button
                variant="secondary"
                disabled={props.busyAction !== null}
                onClick={() => void props.onSwitchToCash()}
              >
                {messages.switchToCash}
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

function parseCashMinor(raw: string, defaultTotal: number): number | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return defaultTotal > 0 ? defaultTotal : null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

/** The most of one basket line: the limit of the counter's policy. */
function lineQuantityLimit(snapshot: CounterRegisterSnapshot | null): number {
  const scope = snapshot?.policy?.catalogScope;
  return scope?.kind === "published_menu"
    ? scope.maxQuantityPerLine
    : LINE_QUANTITY_LIMIT;
}

/** A basket with one line at a new count. A count of zero removes the line. */
function withLineQuantity(
  basket: readonly CounterRegisterBasketLine[],
  lineKey: string,
  quantity: number,
  most: number,
): readonly CounterRegisterBasketLine[] {
  return basket.flatMap((line) =>
    line.lineKey !== lineKey
      ? [line]
      : quantity <= 0
        ? []
        : [{ ...line, quantity: Math.min(most, quantity) }],
  );
}

/** A tax rate in words: 1000 basis points are "10%", 725 are "7.25%". */
function taxRateWords(basisPoints: number): string {
  return `${String(Number((basisPoints / 100).toFixed(2)))}%`;
}

/** The counter's terminal as one fact: none, not ready, or what takes the card. */
function terminalFact(
  terminal: CounterRegisterSnapshot["terminal"],
  messages: RegisterMessages,
): string {
  if (!terminal.assigned) return messages.terminal.none;
  if (terminal.blockedReason === "square_not_connected")
    return messages.terminal.squareNotConnected;
  if (terminal.blockedReason === "payments_not_linked")
    return messages.terminal.paymentsNotLinked;
  if (!terminal.ready) return messages.terminal.notReady;
  if (terminal.targetKind === "square_pos_app")
    return messages.terminal.squareApp;
  return terminal.provider === "gmo_stera"
    ? messages.terminal.gmoStera
    : messages.terminal.squareTerminal;
}

function paymentMethodLabel(
  messages: RegisterMessages,
  method: CounterRegisterPaymentMethod,
  onIpad = false,
): string {
  // On the iPad, FeliCa is part of the card choice.
  if (!onIpad) return messages.methods[method];
  return method === "qr_code"
    ? messages.ipadMethods.qr_code
    : messages.ipadMethods.card;
}

const TERMINAL_METHODS: readonly CounterRegisterPaymentMethod[] = [
  "card",
  "felica",
  "qr_code",
];
// The Square app offers e-money as a card tender in Japan, so the iPad has
// one choice for both, and PayPay for QR.
const IPAD_METHODS: readonly CounterRegisterPaymentMethod[] = [
  "card",
  "qr_code",
];

function dropSquarePosAnswer(): void {
  const url = new URL(window.location.href);
  url.searchParams.delete("squarePos");
  window.history.replaceState(null, "", url.toString());
}

function setPinnedSaleId(checkoutId: string | null): void {
  const url = new URL(window.location.href);
  if (checkoutId === null) url.searchParams.delete("sale");
  else url.searchParams.set("sale", checkoutId);
  window.history.replaceState(null, "", url.toString());
}

/** The words of the operation that refused the step, or of the error. */
function errorText(error: unknown): string {
  return operationFailure(
    error,
    REGISTER_MESSAGES[portalLanguage()].actionFailed,
  );
}

/** The face of a menu key: its title, photo, price and one note. */
function RegisterTileFace(
  props: Readonly<{
    entry: Readonly<{
      title: string;
      image: Readonly<{ url: string }> | null;
      unitPrice: Readonly<{ amountMinor: number; currency: string }>;
    }>;
    note: React.ReactNode;
  }>,
): React.ReactNode {
  const { entry } = props;
  return (
    <>
      <span className="register-tile-head">
        <span className="register-tile-title">{entry.title}</span>
        {entry.image === null ? null : (
          <ProductThumb
            title={entry.title}
            imageUrl={entry.image.url}
            size="row"
          />
        )}
      </span>
      <span className="register-tile-meta">
        <span className="register-tile-price">
          {formatMoney(entry.unitPrice.amountMinor, entry.unitPrice.currency)}
        </span>
        {props.note}
      </span>
    </>
  );
}
