import React from "react";
import type { ShopDiscount } from "@kiji-kinetics/control-api";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import {
  Button,
  ConfirmDialog,
  CrmTable,
  CrmTag,
  useLatestRead,
  useMutation,
  type CrmColumn,
} from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import {
  PageSkeleton,
  RecoverableError,
} from "@kiji-kinetics/ui/page-components";
import { PageHeadingActions } from "@kiji-kinetics/ui/page-heading-actions";
import { DiscountDrawer } from "./discount-drawer";
import { discountFailure } from "./discount-failure";
import { DISCOUNT_MESSAGES, type DiscountText } from "./discount-messages";
import {
  changeDiscounts,
  readDiscounts,
  readShopsWithoutCodeField,
  type DiscountChange,
} from "./requests";
import "./styles.css";

/** Built-in commerce sells in yen. */
const CURRENCY = "JPY";

const STATE_TONE = {
  active: "positive",
  scheduled: "info",
  ended: "neutral",
  off: "neutral",
} as const;

/**
 * The Discounts page (Plan 190 phase 3): the codes and the offers that apply
 * by themselves. Staff read it. An admin makes one and turns one off.
 */
export function DiscountsRoute(
  props: Readonly<{
    organisationId: string;
    canManage: boolean;
    /** The Checkout tab, where the owner shows the field for a code. */
    checkoutHref: string;
  }>,
): React.ReactNode {
  const { organisationId, canManage } = props;
  const text = useMessages(DISCOUNT_MESSAGES);
  const common = useMessages(COMMON_MESSAGES);
  const reader = React.useCallback(
    (signal: AbortSignal) => readDiscounts(organisationId, signal),
    [organisationId],
  );
  const { read, retry, reload } = useLatestRead(reader);
  const [adding, setAdding] = React.useState(false);
  // Only a person who can add a discount opens the form.
  const codeFieldReader = React.useCallback(
    async (signal: AbortSignal): Promise<readonly string[]> =>
      canManage ? readShopsWithoutCodeField(organisationId, signal) : [],
    [organisationId, canManage],
  );
  // Read again when the form opens: the owner can have turned the field on
  // in another tab. The form only reminds, so a failed read says nothing.
  const { read: codeField } = useLatestRead(codeFieldReader, {
    reloadOn: adding,
  });
  const change = useMutation<"create" | "turnOff", DiscountChange, void>(
    (input, key) => changeDiscounts(organisationId, input, key),
    async () => {
      await reload();
    },
  );
  const [ending, setEnding] = React.useState<ShopDiscount | null>(null);
  const failureOf = (key: "create" | "turnOff"): string | null => {
    const state = change.state(key);
    return state.kind === "failed" ? discountFailure(state.error, text) : null;
  };
  const run = async (
    key: "create" | "turnOff",
    input: DiscountChange,
    done: () => void,
  ): Promise<void> => {
    if ((await change.run(key, input)).kind === "done") done();
  };
  if (read.kind === "loading") return <PageSkeleton label={text.loading} />;
  if (read.kind === "failed")
    return (
      <RecoverableError
        message={text.failed}
        action={<Button onClick={() => void retry()}>{common.tryAgain}</Button>}
      />
    );
  return (
    <section aria-label={text.table}>
      {canManage ? (
        <PageHeadingActions>
          <Button
            variant="primary"
            onClick={() => {
              change.reset("create");
              setAdding(true);
            }}
          >
            {text.add}
          </Button>
        </PageHeadingActions>
      ) : null}
      <CrmTable
        label={text.table}
        rows={read.value}
        columns={columnsOf(text)}
        rowId={(discount) => discount.discountId}
        rowLabel={(discount) => discount.title}
        hideCalculations
        emptyTitle={text.none}
        emptyDescription={text.noneDetail}
        {...(canManage
          ? {
              actions: [
                {
                  id: "turn-off",
                  label: text.turnOff,
                  tone: "danger" as const,
                  available: (discount: ShopDiscount) =>
                    discount.state === "active" ||
                    discount.state === "scheduled",
                  onSelect: (discount: ShopDiscount) => {
                    change.reset("turnOff");
                    setEnding(discount);
                  },
                },
              ],
            }
          : {})}
      />
      <DiscountDrawer
        open={adding}
        busy={change.busy}
        failure={failureOf("create")}
        shopsWithoutCodeField={
          codeField.kind === "ready" ? codeField.value : []
        }
        checkoutHref={props.checkoutHref}
        save={(draft) => void run("create", { draft }, () => setAdding(false))}
        close={() => setAdding(false)}
      />
      <ConfirmDialog
        open={ending !== null}
        question={text.turnOffQuestion(ending?.title ?? "")}
        consequence={text.turnOffDetail}
        confirmLabel={text.turnOff}
        busy={change.busy}
        error={failureOf("turnOff")}
        onConfirm={() => {
          if (ending !== null)
            void run("turnOff", { turnOff: ending.discountId }, () =>
              setEnding(null),
            );
        }}
        close={() => setEnding(null)}
      />
    </section>
  );
}

function columnsOf(text: DiscountText): readonly CrmColumn<ShopDiscount>[] {
  const column = (
    id: keyof DiscountText["column"],
    value: (discount: ShopDiscount) => string,
    render: (discount: ShopDiscount) => React.ReactNode = value,
    width = 160,
  ): CrmColumn<ShopDiscount> => ({
    id,
    label: text.column[id],
    kind: "text",
    value,
    render,
    width,
  });
  return [
    column("title", (discount) => discount.title, undefined, 150),
    column(
      "code",
      (discount) => discount.code ?? text.automatic,
      (discount) =>
        discount.code === null ? (
          text.automatic
        ) : (
          <span className="discount-code">{discount.code}</span>
        ),
      150,
    ),
    column("offer", (discount) => offerWords(discount, text), undefined, 190),
    column(
      "state",
      (discount) => text.state[discount.state],
      (discount) => (
        <CrmTag tone={STATE_TONE[discount.state]}>
          {text.state[discount.state]}
        </CrmTag>
      ),
      115,
    ),
    {
      id: "used",
      label: text.column.used,
      kind: "number",
      align: "end",
      width: 115,
      value: (discount) => discount.redeemed,
      render: (discount) => discount.redeemed,
    },
    column(
      "end",
      (discount) =>
        discount.endsAt === null ? text.noEnd : lastDay(discount.endsAt),
      undefined,
      135,
    ),
    column("limits", (discount) => limitWords(discount, text), undefined, 230),
  ];
}

function offerWords({ offer }: ShopDiscount, text: DiscountText): string {
  switch (offer.kind) {
    case "percent":
      return text.offer.percent(offer.percent);
    case "amount":
      return text.offer.amount(formatMoneyMinor(offer.amountMinor, CURRENCY));
    case "free_shipping":
      return text.offer.free_shipping;
  }
}

function limitWords(discount: ShopDiscount, text: DiscountText): string {
  const { minimumSubtotalMinor, usageLimit } = discount;
  const limits = [
    ...(discount.productIds === null ? [] : [text.someProducts]),
    ...(minimumSubtotalMinor === null
      ? []
      : [text.from(formatMoneyMinor(minimumSubtotalMinor, CURRENCY))]),
    ...(usageLimit === null ? [] : [text.uses(usageLimit)]),
    ...(discount.oncePerCustomer ? [text.once] : []),
  ];
  return limits.length === 0 ? text.noLimits : limits.join(" · ");
}

/** The day of the last moment before the end. */
function lastDay(endsAt: string): string {
  return new Date(Date.parse(endsAt) - 1).toLocaleDateString(portalLocale(), {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}
