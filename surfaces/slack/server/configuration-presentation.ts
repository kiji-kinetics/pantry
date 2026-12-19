import {
  expectedCountMinor,
  type BakeStockLevelInput,
  type HandBakeDraft,
} from "@kiji-kinetics/kitchen-control-api";
import type { WorkflowChangeCommand } from "@kiji-kinetics/area-kitchen-contract/server/workflow-changes";
import type { ShopDayCloseDraft } from "@kiji-kinetics/area-kitchen-contract/server/shop-day-close";
import type {
  AgentOperationInput,
  AgentOperationsSnapshot,
} from "@kiji-kinetics/agent/data/agent-operations";
import {
  previewCode,
  type OperatorConfigurationDraft,
  type DeviceDraftCommand,
  type OperatorDraftCommand,
} from "@kiji-kinetics/area-organisation-contract/server/operator-drafts";

export { previewCode };
import type {
  BooksAssetDraft,
  BooksBillPayDraft,
  BooksFixedEntryDraft,
  BooksOfficeRuleDraft,
  BooksPayoutsDraft,
  BooksReceiptLimitDraft,
  BooksYearCloseDraft,
  LedgerEntryReverseDraft,
} from "@kiji-kinetics/area-books-contract/server/books-entries";
import type { OfferPriceAllowanceCommand } from "@kiji-kinetics/area-commerce-contract/server/offer-price-allowance";
import { presentJevDraftCommand } from "@kiji-kinetics/area-integrations-contract/server/jev-draft";
import type { Variant } from "@kiji-kinetics/type-utils";
import { assertNever } from "@kiji-kinetics/std";
import {
  shopMinuteText,
  type ShopWeekdayHours,
  type ShopHoursChange,
} from "@kiji-kinetics/control-api";

/**
 * How one configuration command is presented to an operator.
 *
 * Every field is required, which is the parity guarantee: a command that the
 * Portal can submit but that nobody wrote a Slack action label for will not
 * compile, so the two surfaces cannot drift apart silently.
 */
type ConfigurationCommandPresentation = Readonly<{
  /** What this change is, in the operator's terms. */
  summary: string;
  /** The button or reply that accepts it. Names the change, never "Confirm". */
  actionLabel: string;
  /** What actually changes as a result, including what does not. */
  consequence: string;
  /** The Portal section holding the same control. */
  portalSection:
    "overview" | "instructions" | "tools" | "triggers" | "limits" | "pricing";
}>;

/** Presents staged changes; agent-operation coverage is checked exhaustively. */
export function presentConfigurationCommand(
  draft: OperatorDraftCommand,
): ConfigurationCommandPresentation {
  if (draft.family === "device_command")
    return presentDeviceCommand(draft.command);
  if (draft.family === "jev_feature")
    return {
      ...presentJevDraftCommand(draft.command),
      portalSection: "overview",
    };
  if (draft.family === "workflow_change")
    return presentWorkflowChange(draft.change);
  if (draft.family === "bake_stock_level")
    return presentBakeStockLevel(draft.level);
  if (draft.family === "hand_bake") return presentHandBake(draft.bake);
  if (draft.family === "shop_hours") return presentShopHours(draft.change);
  if (draft.family === "ledger_entry_reverse")
    return presentLedgerReversal(draft.reversal);
  if (draft.family === "books_receipt_limit")
    return presentReceiptLimit(draft.change);
  if (draft.family === "shop_day_close")
    return presentShopDayClose(draft.close);
  if (draft.family === "books_office_rule")
    return presentOfficeRule(draft.change);
  if (draft.family === "books_payouts_post")
    return presentPayoutsPost(draft.payouts);
  if (draft.family === "books_fixed_entry")
    return presentFixedEntry(draft.entry);
  if (draft.family === "books_asset") return presentAsset(draft.asset);
  if (draft.family === "books_year_close") return presentYearClose(draft.close);
  if (draft.family === "books_bill_pay") return presentBillPay(draft.payment);
  return draft.family === "offer_price_allowance"
    ? presentOfferPriceAllowance(draft.allowance)
    : presentAgentOperation(draft.operation);
}

/** A reversal of a ledger entry, or a correction: its reversal and the corrected entry. */
function presentLedgerReversal(
  reversal: LedgerEntryReverseDraft,
): ConfigurationCommandPresentation {
  const entry = `the entry of ${reversal.entryBookDate}, "${reversal.entryMemo}" (${reversal.entryTotalText})`;
  const correction = reversal.correction;
  if (correction === undefined)
    return {
      summary: `Reverse ${entry}. Reason: ${reversal.reason}`,
      actionLabel: "Reverse the entry",
      consequence:
        "The books get a new entry with each line on the other side. The first entry stays in the books; the Books page shows both.",
      portalSection: "overview",
    };
  return {
    summary: `Correct ${entry}: post "${correction.memo}" on ${correction.bookDate} with ${correction.linesText}. Reason: ${reversal.reason}`,
    actionLabel: "Correct the entry",
    consequence:
      "The books get the reversal of the entry and the corrected entry, which replaces it. The first entry stays in the books; the Books page shows the corrected entry.",
    portalSection: "overview",
  };
}

/** A new limit under which a receipt that a member adds posts by itself (D4). */
function presentReceiptLimit(
  change: BooksReceiptLimitDraft,
): ConfigurationCommandPresentation {
  const words = (limit: number) =>
    limit === 0 ? "never" : `under ¥${limit.toLocaleString("en")}`;
  return {
    summary: `A receipt that a member adds posts by itself ${words(change.receiptPostLimit)}, not ${words(change.previousLimit)}.`,
    actionLabel: "Change the limit",
    consequence:
      change.receiptPostLimit === 0
        ? "Each receipt waits on the Books page for an admin or the owner to confirm it."
        : "A receipt from a shop of earlier entries posts by itself under the limit, when the member said who paid. Each other receipt waits on the Books page.",
    portalSection: "overview",
  };
}

/**
 * The close of the shop's day: the cash that the person counted against the
 * cash that the drawer should hold, as the Close the day sheet shows it.
 */
function presentShopDayClose(
  close: ShopDayCloseDraft,
): ConfigurationCommandPresentation {
  const money = (minor: number) => moneyText(minor, close.currency);
  const expected = expectedCountMinor(close);
  const difference = close.countedCashMinor - expected;
  const opening =
    close.openingFloatMinor === undefined
      ? ""
      : `The drawer started with a float of ${money(close.openingFloatMinor)}. `;
  return {
    summary:
      `Close the day of ${shopDateText(close.businessDate)}. ${opening}` +
      `Counted cash ${money(close.countedCashMinor)}, cash paid out ${money(close.cashPaidOutMinor)}, float for tomorrow ${money(close.nextFloatMinor)}. ` +
      `The drawer should hold ${money(expected)}: ${
        difference === 0
          ? "matches"
          : `${money(Math.abs(difference))} ${difference > 0 ? "over" : "short"}`
      }.`,
    actionLabel: "Close the day",
    consequence:
      "The day closes one time, and the books post it. A sale or a refund since this card refuses it, and nothing closes: count again.",
    portalSection: "overview",
  };
}

/** The office rule of the receipt photos, with its names (Plan 110). */
function presentOfficeRule(
  change: BooksOfficeRuleDraft,
): ConfigurationCommandPresentation {
  return {
    summary: `${change.revision ? "A new version of the office rule" : "The office rule"} of the receipt photos (事務処理規程) for ${change.business}: ${change.manager} checks each photo, and ${change.operator} takes the photos.`,
    actionLabel: change.revision
      ? "Keep the new version"
      : "Adopt the office rule",
    consequence: change.revision
      ? "The rule with these names is kept in the books. Its first day does not change."
      : "From today, a receipt photo stays the original when it is added within the business cycle (about 2 months) and then about 7 business days. Without the rule, it has about 7 business days. The rule is kept in the books, and the Documents sheet downloads it.",
    portalSection: "overview",
  };
}

/** The payment of open bills of one supplier (Plan 110 phase 3). */
function presentBillPay(
  payment: BooksBillPayDraft,
): ConfigurationCommandPresentation {
  const from =
    payment.paidFrom.kind === "drawer"
      ? "the drawer (現金 レジ)"
      : payment.paidFrom.kind === "safe"
        ? "the safe (現金 金庫)"
        : "the bank (普通預金)";
  const bills =
    payment.bills.length === 1 ? "1 bill" : `${payment.bills.length} bills`;
  const fee =
    payment.fee === 0
      ? ""
      : ` with a transfer fee (振込手数料) of ¥${payment.fee.toLocaleString("en")}`;
  return {
    summary: `Pay ${bills} of ${payment.supplierName}, ¥${payment.total.toLocaleString("en")}, from ${from} on ${payment.bookDate}${fee}.`,
    actionLabel: "Record the payment",
    consequence:
      "One entry posts, and the bills are paid: their open amount of 買掛金 goes to 0. A bank line of this payment on a statement later matches the entry.",
    portalSection: "overview",
  };
}

/** The post of the payouts of a month (Plan 110 phase 3). */
function presentPayoutsPost(
  payouts: BooksPayoutsDraft,
): ConfigurationCommandPresentation {
  return {
    summary: `Post the payouts that Square sent to the bank in ${payouts.month} to the books.`,
    actionLabel: "Post the payouts",
    consequence:
      "Each payout becomes one entry: the money at the bank, Square's fees and the card sales that it pays out. A payout that is in the books already does not post again. A payout with an entry that the books do not know waits on the Books page for a person.",
    portalSection: "overview",
  };
}

/** A new fixed entry of the books (Plan 110 phase 6). */
function presentFixedEntry(
  entry: BooksFixedEntryDraft,
): ConfigurationCommandPresentation {
  const what = {
    rent: "rent (地代家賃)",
    insurance: "insurance (保険料)",
    subscription: "a subscription (通信費)",
    loan: "a loan (借入金 and 支払利息, by its repayment schedule)",
  }[entry.kind];
  const amount =
    entry.amount === undefined
      ? ""
      : ` of ${moneyText(entry.amount, "JPY")} each month on day ${entry.dayOfMonth ?? 1}`;
  const to =
    entry.endMonth === undefined ? "with no end" : `to ${entry.endMonth}`;
  const party =
    entry.counterparty === undefined || entry.counterparty === ""
      ? ""
      : ` with ${entry.counterparty}`;
  return {
    summary: `Add "${entry.memo}" to the books: ${what}${party}${amount}, paid from the bank, from ${entry.firstMonth} ${to}.`,
    actionLabel: "Add the fixed entry",
    consequence:
      "The books keep the contract. Each month that has ended, Post the fixed entries on the Books page posts its entry one time. Nothing posts now.",
    portalSection: "overview",
  };
}

/** The write-off rules of an asset in words, with the term of the law. */
const ASSET_RULE_WORDS: Readonly<
  Record<BooksAssetDraft["choices"][number]["rule"], string>
> = {
  expense: "an expense of the year, with no asset (消耗品費)",
  small_company: "the whole cost in the year of first use (少額減価償却資産)",
  three_year: "three equal years (一括償却資産)",
  declining_balance: "the declining balance (定率法)",
  straight_line: "the straight line (定額法)",
  deferred: "a deferred asset, any amount in any year (繰延資産)",
};

/** A new fixed asset with its write-off rule (Plan 113). */
function presentAsset(
  asset: BooksAssetDraft,
): ConfigurationCommandPresentation {
  const { request } = asset;
  const yen = (amount: number) => moneyText(amount, "JPY");
  const others = asset.choices.filter((each) => each.rule !== request.rule);
  const allowed =
    others.length === 0
      ? ""
      : ` The law also allows: ${others
          .map(
            (each) =>
              `${ASSET_RULE_WORDS[each.rule]}, ${yen(each.firstYear)} in that year`,
          )
          .join("; ")}.`;
  return {
    summary:
      `Add "${request.name}" to the fixed assets of the books: ${asset.className}, cost ${yen(request.cost)}, in use from ${request.inUseOn}. ` +
      `Write-off: ${ASSET_RULE_WORDS[request.rule]}, ${yen(asset.firstYear)} in the business year ${asset.year}.${allowed}`,
    actionLabel: "Add the asset",
    consequence:
      "The books keep the asset with this rule. The close of the last month of each business year posts its write-off one time. Nothing posts now, except one entry that moves the cost when the purchase is on another account.",
    portalSection: "overview",
  };
}

/** The close of a business year with the figures that the agent read (Plan 113). */
function presentYearClose(
  close: BooksYearCloseDraft,
): ConfigurationCommandPresentation {
  const yen = (amount: number) => moneyText(amount, "JPY");
  const accepted =
    close.accepted.length === 0
      ? "No item of a check waits."
      : `You accept ${close.accepted.length} item${close.accepted.length === 1 ? "" : "s"} of the checks: ${close.accepted.join(", ")}.`;
  return {
    summary: `Close the business year ${close.year}, which ended with ${close.lastMonth}: net income ${yen(close.netIncome)}, total assets ${yen(close.totalAssets)}. ${accepted}`,
    actionLabel: "Close the year",
    consequence:
      "The year closes with these figures as its proof, and it takes no new entry and no write-off after that. If the books changed after this card, nothing closes: ask again. Pantry files no return; the shop files its own.",
    portalSection: "overview",
  };
}

/**
 * A minor-unit amount in English with the currency's symbol ("¥630"), or
 * with its code ("JPY 630").
 */
function moneyText(
  minor: number,
  currency: string,
  currencyDisplay: "symbol" | "code" = "symbol",
): string {
  try {
    const format = new Intl.NumberFormat("en", {
      style: "currency",
      currency,
      currencyDisplay,
    });
    const digits = format.resolvedOptions().maximumFractionDigits ?? 2;
    return format.format(minor / 10 ** digits);
  } catch {
    return `${minor.toLocaleString("en")} ${currency}`;
  }
}

/** A stock level names the product that Commerce counts and the admin's values. */
function presentBakeStockLevel(
  level: BakeStockLevelInput,
): ConfigurationCommandPresentation {
  if (level.day !== undefined) {
    // Plan 106: one weekday of the bake plan, from its first date.
    const day =
      [
        "Sunday",
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
      ][level.day.weekday] ?? "weekday";
    return {
      summary: `${day} level of ${level.productName}: ${level.levelPieces} pieces, not ${level.day.fromPieces}, from ${level.day.firstDate}. ${level.day.reasonText}`,
      actionLabel: "Accept the level",
      consequence: `From ${level.day.firstDate}, each ${day} keeps ${level.levelPieces} pieces on the counter. The other days keep their levels.`,
      portalSection: "overview",
    };
  }
  const set = `Set the counter stock level of ${level.productName} to ${level.levelPieces} pieces`;
  return level.workflowId === null
    ? {
        summary: `${set}, with ${level.piecesPerGroup} pieces on each tray. A person bakes it by hand.`,
        actionLabel: "Set stock level",
        consequence:
          "When the counter stock is below this level, the Bakes page shows how many pieces to bake. A person bakes them and records the bake.",
        portalSection: "overview",
      }
    : {
        summary: `${set}, with ${level.piecesPerGroup} pieces in each mould group. Recipe workflow: ${level.workflowId}. Kitchen: ${level.kitchenLocation}.`,
        actionLabel: "Set stock level",
        consequence:
          "When the counter stock falls below this level, Kiji Pantry opens one bake proposal. Nothing is baked until an operator, an admin or the owner approves a proposal.",
        portalSection: "overview",
      };
}

/** A hand bake names the product of the stock level and the pieces. */
const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

function shopDateText(date: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

function shopDayText(day: ShopWeekdayHours): string {
  return day.closed
    ? "closed"
    : `open from ${shopMinuteText(day.opensAtMinute)} to ${shopMinuteText(day.closesAtMinute)}`;
}

/** A change of the shop hours names the day and the exact hours (Plan 102). */
function presentShopHours(
  change: ShopHoursChange,
): ConfigurationCommandPresentation {
  const consequence =
    "The Hours & roster page, the QR order page and the device alerts use the new hours. A person can change them again on the Hours & roster page.";
  switch (change.kind) {
    case "date": {
      const reason = change.reason.length > 0 ? ` (${change.reason})` : "";
      return {
        summary: `On ${shopDateText(change.date)}${reason}, the shop is ${shopDayText(change.day)}.`,
        actionLabel: "Change shop hours",
        consequence,
        portalSection: "overview",
      };
    }
    case "date_cleared":
      return {
        summary: `${shopDateText(change.date)} is no longer a special day: the hours of its weekday apply.`,
        actionLabel: "Change shop hours",
        consequence,
        portalSection: "overview",
      };
    case "weekday":
      return {
        summary: `Each ${WEEKDAYS[change.weekday] ?? "day"}, the shop is ${shopDayText(change.day)}. A special day keeps its own hours.`,
        actionLabel: "Change shop hours",
        consequence,
        portalSection: "overview",
      };
  }
}

function presentHandBake(
  bake: HandBakeDraft,
): ConfigurationCommandPresentation {
  const wasted = Math.max(0, bake.plannedPieces - bake.goodPieces);
  return {
    summary: `Record a bake of ${bake.plannedPieces} ${bake.productName}: ${bake.goodPieces} good${wasted === 0 ? "" : `, ${wasted} wasted`}.`,
    actionLabel: "Record bake",
    consequence: `The counter stock rises by ${bake.goodPieces} pieces, one time. A person can correct or undo the bake on the Bakes page.`,
    portalSection: "overview",
  };
}

/** The words about the change come from the diff. Only the reason is the agent's. */
function presentWorkflowChange(
  command: WorkflowChangeCommand,
): ConfigurationCommandPresentation {
  const parts = [];
  const { added, changed, removed, arrows } = command.change;
  if (added.length > 0) parts.push(`add ${added.join(", ")}`);
  if (changed.length > 0) parts.push(`change ${changed.join(", ")}`);
  if (removed.length > 0) parts.push(`remove ${removed.join(", ")}`);
  if (arrows > 0) parts.push(`${arrows} changed arrows`);
  return {
    summary: `${command.title}: ${parts.join("; ")}. Reason: ${command.reason}.`,
    actionLabel: "Approve workflow change",
    consequence:
      "Kiji Pantry writes a new revision of this recipe, and new runs use it. Every member can then read its step names. A run that started keeps its revision.",
    portalSection: "overview",
  };
}

/** A device change names the device that a person confirmed. */
function presentDeviceCommand(
  command: DeviceDraftCommand,
): ConfigurationCommandPresentation {
  if (command.kind === "device_limits") {
    const { limits, doorOpenMinutes } = command.limits;
    const wait = (minutes: number): string =>
      minutes === 0 ? "" : ` for ${minutes} minutes`;
    const lines = [
      ...limits.map(
        (limit) =>
          `${limit.measure} ${limit.side} ${limit.value}${wait(limit.minutes)}`,
      ),
      ...(doorOpenMinutes === null
        ? []
        : [`door open${wait(doorOpenMinutes)}`]),
    ];
    return {
      summary:
        lines.length === 0
          ? `Remove every limit of ${command.deviceName}.`
          : `Set the limits of ${command.deviceName}: ${lines.join("; ")}.`,
      actionLabel: "Set limits",
      consequence:
        lines.length === 0
          ? "No reading of this sensor raises a fault after this."
          : "These limits replace the sensor's limits. A reading past a limit for its minutes is a fault, and the shop's Slack channel gets a card.",
      portalSection: "overview",
    };
  }
  return command.kind === "device_restrict"
    ? {
        summary: `Restrict ${command.deviceName}. Reason: ${command.reason}.`,
        actionLabel: "Restrict device",
        consequence:
          "Kiji Pantry sends it no new task until an admin lifts this. A task that runs now continues.",
        portalSection: "overview",
      }
    : {
        summary: `Resume ${command.deviceName}.`,
        actionLabel: "Resume device",
        consequence:
          "Check that the area around it is clear. Kiji Pantry can send it new tasks after this.",
        portalSection: "overview",
      };
}

/** An allowance names the offer and the band, because both bear the risk. */
function presentOfferPriceAllowance(
  command: OfferPriceAllowanceCommand,
): ConfigurationCommandPresentation {
  if (command.kind === "withdraw_offer_price_allowance") {
    return {
      summary: `Withdraw the price allowance on ${command.offerId}.`,
      actionLabel: "Withdraw price allowance",
      consequence:
        "The price stops changing without a fresh decision. Prices already " +
        "committed stay as they are.",
      portalSection: "pricing",
    };
  }
  let consequence: string;
  if (command.expectedOfferRevision === undefined) {
    consequence =
      "The band is measured from the price at the moment this is confirmed, " +
      "so repeated small changes cannot walk the price away from it.";
  } else {
    consequence =
      "The band is measured from that price. If the price changes before " +
      "you confirm, this is refused rather than measured from a price you " +
      "did not see.";
  }
  return {
    summary: `Allow the price of ${command.offerId} to move up to ${(
      command.maxMovementBps / 100
    ).toFixed(2)}% from ${allowanceReference(command)}.`,
    actionLabel: "Save price allowance",
    consequence,
    portalSection: "pricing",
  };
}

/** The price a preview names, formatted at the currency's own exponent. */
function allowanceReference(
  command: Variant<OfferPriceAllowanceCommand, "set_offer_price_allowance">,
): string {
  if (
    command.referencePriceMinor === undefined ||
    command.currency === undefined
  ) {
    return "the price it is at now";
  }
  return moneyText(command.referencePriceMinor, command.currency, "code");
}

function presentAgentOperation(
  command: AgentOperationInput,
): ConfigurationCommandPresentation {
  switch (command.kind) {
    case "create_area":
      return {
        summary: `Create the area "${command.name}".`,
        actionLabel: "Create area",
        consequence: "An area groups related work. Creating one runs no agent.",
        portalSection: "overview",
      };
    case "publish_responsibility_scope":
      return {
        summary: "Publish a responsibility scope for this area.",
        actionLabel: "Publish scope",
        consequence:
          "Scopes decide which records an agent may be pointed at. This grants no access on its own.",
        portalSection: "tools",
      };
    case "create_skill":
      return {
        summary: `Create the skill "${command.title}".\n\n${excerpt(command.markdownBody)}`,
        actionLabel: "Create skill",
        consequence:
          "The skill exists but no agent follows it until a version attaching it is published and activated.",
        portalSection: "instructions",
      };
    case "publish_skill_revision":
      return {
        summary: `Publish version ${command.expectedRevision + 1} of this skill.\n\n${excerpt(command.markdownBody)}`,
        actionLabel: "Publish skill",
        consequence:
          "Agents keep running the version they were activated with until you activate the new one.",
        portalSection: "instructions",
      };
    case "create_agent_definition":
      return {
        summary:
          `Create the agent "${command.displayName}".\n\n` +
          `Instructions: ${excerpt(command.instructions)}\n` +
          `Requests access to: ${command.requestedCapabilities.length === 0 ? "nothing" : command.requestedCapabilities.join(", ")}`,
        actionLabel: "Create agent",
        consequence:
          "The agent exists but does no work until it is assigned and given access.",
        portalSection: "overview",
      };
    case "publish_agent_definition_revision":
      return {
        summary:
          `Publish version ${command.expectedRevision + 1} of this agent's instructions and skills.\n\n` +
          `Instructions: ${excerpt(command.instructions)}\n` +
          `Skills: ${command.skillRefs.length === 0 ? "none" : command.skillRefs.map((ref) => ref.skillId).join(", ")}`,
        actionLabel: "Publish instructions",
        consequence:
          "Publishing records a version. Running work is unchanged until you activate it.",
        portalSection: "instructions",
      };
    case "activate_agent_definition_revision":
      return {
        summary: `Put version ${command.definitionRevision} into use for this assignment.`,
        actionLabel: "Activate update",
        consequence:
          "New work uses this version. Conversations already under way keep the version they started with.",
        portalSection: "instructions",
      };
    case "install_agent":
      return {
        summary:
          "Assign this agent to an area with the access listed.\n\n" +
          `Access: ${command.grantedCapabilities.length === 0 ? "none" : command.grantedCapabilities.join(", ")}`,
        actionLabel: "Assign agent",
        consequence:
          "The agent can read what you grant here, and nothing else.",
        portalSection: "tools",
      };
    case "bind_skill":
      return {
        summary: "Attach this skill to the area.",
        actionLabel: "Attach area skill",
        consequence:
          "Agents working in this area follow the skill alongside their own instructions.",
        portalSection: "instructions",
      };
    case "configure_cue_binding":
      return {
        summary: `Have the agent respond to ${command.cueEventType} from ${command.cueSource}.`,
        actionLabel: command.enabled
          ? "Turn on signal trigger"
          : "Save signal trigger",
        consequence:
          "Each matching signal starts one run against this assignment's budget.",
        portalSection: "triggers",
      };
    case "configure_schedule_binding":
      return {
        summary: `Run the agent ${describeSchedule(command.spec)}.`,
        actionLabel: command.enabled ? "Turn on schedule" : "Save schedule",
        consequence:
          "Each occurrence starts one run against this assignment's budget. Missed windows are not backfilled.",
        portalSection: "triggers",
      };
    case "update_cue_binding":
      return {
        summary: command.enabled
          ? "Turn this signal trigger on."
          : "Turn this signal trigger off.",
        actionLabel: command.enabled
          ? "Turn on signal trigger"
          : "Turn off signal trigger",
        consequence: command.enabled
          ? "Matching signals start runs again from the next one."
          : "Matching signals stop starting runs. Work already under way finishes.",
        portalSection: "triggers",
      };
    case "update_schedule_binding":
      return {
        summary: command.enabled
          ? "Turn this schedule on."
          : "Turn this schedule off.",
        actionLabel: command.enabled ? "Turn on schedule" : "Turn off schedule",
        consequence: command.enabled
          ? "Runs resume from the next occurrence. Windows missed while off are not backfilled."
          : "No further runs start. Work already under way finishes.",
        portalSection: "triggers",
      };
    case "configure_installation_governance":
      return {
        summary: `Allow at most ${formatCount(command.maxSessionBudgetTokens)} tokens per run.`,
        actionLabel: "Save limits",
        consequence:
          "A run that reaches the limit stops and reports what it had done.",
        portalSection: "limits",
      };
    case "accept_configuration_proposal":
      return {
        summary:
          "Accept the change the agent suggested to its own instructions.",
        actionLabel: "Accept change",
        consequence:
          "This publishes a version. Running work is unchanged until you activate it.",
        portalSection: "instructions",
      };
    case "dismiss_configuration_proposal":
      return {
        summary: "Dismiss the change the agent suggested.",
        actionLabel: "Dismiss",
        consequence: "The suggestion is closed. Nothing else changes.",
        portalSection: "instructions",
      };
    case "dispatch_manual_run":
      return {
        summary: `Run the agent once now with this instruction.\n\n${excerpt(command.instructionBody)}`,
        actionLabel: "Run now",
        consequence: "One run starts against this assignment's budget.",
        portalSection: "overview",
      };
    default:
      return assertNever(command);
  }
}

/**
 * The three stable Slack message shapes.
 *
 * Text only: Slack delivery in this runtime posts one message per turn with no
 * interactive components, so a preview names its action in words and the
 * operator confirms by replying with it.
 */
export type SlackConfigurationMessage =
  | Readonly<{ kind: "summary"; text: string }>
  | Readonly<{
      kind: "preview";
      text: string;
      actionLabel: string;
      draftId: string;
    }>
  | Readonly<{ kind: "receipt"; text: string }>;

/** The current setup, with the Portal link for anything not shown here. */
export function renderConfigurationSummary(
  input: Readonly<{
    snapshot: AgentOperationsSnapshot;
    agentDefinitionId: string;
    portalUrl: string;
  }>,
): SlackConfigurationMessage {
  const definition = input.snapshot.definitions.find(
    (entry) => entry.agentDefinitionId === input.agentDefinitionId,
  );
  if (definition === undefined) {
    return {
      kind: "summary",
      text: `That agent is not set up yet. ${input.portalUrl}`,
    };
  }
  const installations = input.snapshot.installations.filter(
    (entry) =>
      entry.agentDefinitionId === input.agentDefinitionId &&
      entry.lifecycle === "active",
  );
  const behind = installations.filter(
    (entry) => entry.definitionRevision !== definition.currentRevision.revision,
  );
  const schedules = input.snapshot.scheduleBindings.filter((binding) =>
    installations.some(
      (entry) => entry.installationId === binding.installationId,
    ),
  );
  const lines = [
    `*${definition.displayName}* — ${definition.purpose}`,
    `Published version ${definition.currentRevision.revision}.` +
      (behind.length === 0
        ? " Every assignment is running it."
        : ` ${formatCount(behind.length)} assignment${behind.length === 1 ? "" : "s"} still on an earlier version.`),
    installations.length === 0
      ? "Not assigned anywhere yet."
      : `Assigned in ${formatCount(installations.length)} place${installations.length === 1 ? "" : "s"}.`,
    schedules.length === 0
      ? "No schedules."
      : `${formatCount(schedules.filter((binding) => binding.enabled).length)} schedule${schedules.length === 1 ? "" : "s"} on.`,
    input.portalUrl,
  ];
  return { kind: "summary", text: lines.join("\n") };
}

/** What a change would do, and the exact words that accept it. */
export function renderConfigurationPreview(
  draft: OperatorConfigurationDraft,
): SlackConfigurationMessage {
  const presentation = presentConfigurationCommand(draft.command);
  const code = previewCode(draft.commandDigest);
  return {
    kind: "preview",
    draftId: draft.draftId,
    actionLabel: `${presentation.actionLabel} ${code}`,
    text: [
      presentation.summary,
      "",
      presentation.consequence,
      "",
      `Reply *${presentation.actionLabel} ${code}* to go ahead, or *Cancel* to drop it.`,
    ].join("\n"),
  };
}

/** What happened, with where to see it. */
export function renderConfigurationReceipt(
  input: Readonly<{
    draft: OperatorConfigurationDraft;
    portalUrl: string;
    at: number;
  }>,
): SlackConfigurationMessage {
  const presentation = presentConfigurationCommand(input.draft.command);
  return {
    kind: "receipt",
    text: [
      `Done. ${presentation.summary}`,
      presentation.consequence,
      `Changed by <@${input.draft.actorPersonId}> at ${new Date(input.at).toISOString()}.`,
      input.portalUrl,
    ].join("\n"),
  };
}

/**
 * Whether a bare reply accepts the pending draft.
 *
 * Matching the action's own words means an operator cannot accept a change by
 * saying "yes" to a message they did not read. Case and surrounding
 * punctuation are ignored; the words are not.
 */
export function replyAcceptsDraft(
  reply: string,
  draft: OperatorConfigurationDraft,
): boolean {
  const presentation = presentConfigurationCommand(draft.command);
  const expected = `${presentation.actionLabel} ${previewCode(draft.commandDigest)}`;
  return normalizeReply(reply) === normalizeReply(expected);
}

/**
 * The preview code an operator's reply carried, if any.
 *
 * Recovered from what they actually typed rather than read back from the
 * draft, so confirmation can be checked against the change they saw.
 */
export function replyPreviewCode(reply: string): string | null {
  const words = normalizeReply(reply).split(" ");
  const last = words[words.length - 1];
  return last !== undefined && /^[a-f0-9]{6}$/u.test(last)
    ? last.toUpperCase()
    : null;
}

/** Whether a bare reply withdraws the pending draft. */
export function replyCancelsDraft(reply: string): boolean {
  return normalizeReply(reply) === "cancel";
}

function normalizeReply(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/gu, "")
    .trim()
    .replace(/\s+/gu, " ");
}

function describeSchedule(
  spec: Variant<AgentOperationInput, "configure_schedule_binding">["spec"],
): string {
  switch (spec.cadence) {
    case "hourly":
      return `every hour at ${spec.minuteOfHour} past`;
    case "daily":
      return `every day at ${spec.timeOfDay} ${spec.timezone}`;
    case "weekly":
      return `every ${spec.weekday} at ${spec.timeOfDay} ${spec.timezone}`;
    default:
      return assertNever(spec);
  }
}

/**
 * The opening of a long body, so the operator sees what they are approving.
 *
 * A change to instructions or a skill is a change to what the agent will do;
 * approving it from a one-line label alone is approving something unread.
 */
function excerpt(body: string): string {
  const collapsed = body.replace(/\s+/gu, " ").trim();
  return collapsed.length <= 280 ? collapsed : `${collapsed.slice(0, 277)}...`;
}

function formatCount(value: number): string {
  return value.toLocaleString("en-US");
}
