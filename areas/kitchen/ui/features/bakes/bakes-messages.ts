import type {
  BakeProposalView,
  BakeRunHold,
  BakeRunSeen,
  BakeRunTaskView,
} from "@kiji-kinetics/kitchen-control-api";
import { defineMessages } from "@kiji-kinetics/std/language";

/*
 * The text of the Bakes page (Plan 101): the views, the Bake tab, the stock
 * levels, the robot bakes, the proposal drawer and the bake run. Product
 * names, kitchen locations and oven names are data. The Platform's sentences
 * (a refusal, a hold, why a run did not start) have their Japanese in
 * `BAKE_TEXTS`. Times and dates come from `Intl` in the Portal's language.
 */

function minutesEnglish(count: number): string {
  return count === 1 ? "1 minute" : `${count} minutes`;
}

function daysEnglish(count: number): string {
  return count === 1 ? "1 day" : `${count} days`;
}

/** "3 on the counter, level 24", or "Level 24" when the stock is not counted. */
function counterAndLevel(counter: string | null, level: number): string {
  return counter === null ? `Level ${level}` : `${counter}, level ${level}`;
}

/** Why a product with a recipe workflow has no oven time (Plan 106 D10). */
const OVEN_GAPS_EN: Readonly<Record<string, string>> = {
  recipe_not_applied: "its recipe workflow has no applied revision",
  recipe_unreadable: "its recipe could not be read",
  bake_step_missing: "its recipe has no bake step with a time",
  oven_missing: "its bake step names no oven",
  oven_ambiguous: "its bake step names more than one oven",
  oven_too_small: "one batch is larger than the oven",
  pieces_missing: "its bake step makes no counted pieces",
  pieces_ambiguous: "its bake step makes more than one product",
  pieces_measured: "its bake step counts the pieces only when it runs",
};

const OVEN_GAPS_JA: Readonly<Record<string, string>> = {
  recipe_not_applied: "レシピのワークフローに適用済みの版がありません",
  recipe_unreadable: "レシピを読み込めませんでした",
  bake_step_missing: "レシピに時間のある焼成ステップがありません",
  oven_missing: "焼成ステップにオーブンがありません",
  oven_ambiguous: "焼成ステップに複数のオーブンがあります",
  oven_too_small: "1回分がオーブンより大きいです",
  pieces_missing: "焼成ステップに数える商品がありません",
  pieces_ambiguous: "焼成ステップが複数の商品を作ります",
  pieces_measured: "焼成ステップは実行時に個数を数えます",
};

export const BAKES_MESSAGES = defineMessages({
  en: {
    loading: "Loading bakes",
    failed: "The bakes could not be read.",
    views: "Bakes views",
    view: {
      today: "Today",
      tomorrow: "Tomorrow",
      week: "Last 7 days",
      robots: "Robot bakes",
    },
    plan: {
      title: (day: string) => `Plan for ${day}`,
      /** Sentences in one line: English puts a space between them. */
      sentences: (lines: readonly string[]) => lines.join(" "),
      loading: "Loading the bake plan",
      failed: "The bake plan could not be read.",
      totals: (lost: string, waste: string) =>
        `Last 4 weeks: lost profit ${lost} · waste ${waste}`,
      noMoney:
        "Add the recipe costs in Costs & margins to see the lost profit and the waste in money.",
      decideBy: (time: string, today: boolean, names: string) =>
        `Decide by ${time} ${today ? "today" : "tomorrow"}: ${names}.`,
      list: (weekday: string) => `The level of each product on ${weekday}`,
      none: "No products to bake yet",
      noneDetail:
        "Add each fresh product on Today. Then this tab suggests a level for each day of the week.",
      state: {
        soldOut: (at: string, days: number, of: number) =>
          `Sold out ${at} · ${days} of ${of}`,
        onTarget: (at: string) => `Sold out ${at} · on target`,
        leftOver: (pieces: number, days: number, of: number) =>
          `${pieces} left over · ${days} of ${of}`,
        steady: "No sell-out, little left",
        needsDays: (needed: number, days: number) =>
          `Needs ${needed} days of sales · ${days} so far`,
        needsCost: "Needs a price and a cost",
      },
      firstDate: (date: string) => `from ${date}`,
      gives: (name: string, from: number, to: number) =>
        `${name} ${from} → ${to} for oven time`,
      keptUntil: (date: string) => `Kept until ${date}`,
      accept: "Accept",
      keep: "Keep",
      proposePrice: "Change price",
      acceptAll: (count: number) => `Accept all ${count}`,
      acceptFor: (name: string) => `Accept the suggestion for ${name}`,
      keepFor: (name: string) => `Keep the level of ${name}`,
      priceFor: (name: string) => `Change the price of ${name}`,
      priceScope: "for this product only",
      priceChanged:
        "The new price is live. The boards and the order page show it.",
      priceSent:
        "Price proposal sent. An owner or an admin approves the new price on its card.",
      readOnly: "An owner or an admin accepts a suggestion.",
      oven: (name: string, percent: number, from: string, to: string) =>
        `${name}: ${percent}% from ${from} to ${to}`,
      noOven: (names: string) => `No oven time: ${names}.`,
      ovenGap: (reason: string) =>
        OVEN_GAPS_EN[reason] ?? "its recipe gives no oven time",
      reason: {
        soldOut: (times: string, days: number, of: number, weekday: string) =>
          `Sold out at ${times} on ${days} of the last ${of} ${weekday}s.`,
        asks: (asks: number) => (asks === 1 ? "1 ask." : `${asks} asks.`),
        leftOver: (
          fewest: number,
          most: number,
          days: number,
          of: number,
          weekday: string,
        ) =>
          `${fewest === most ? most : `${fewest} to ${most}`} left at close on ${days} of the last ${of} ${weekday}s.`,
        nothingLeft: "Nothing left at close.",
        noSellOut: "No sell-out.",
        atLimit: (limit: number) => `At its limit of ${limit} a day.`,
        productCurve: "Lost pieces from the sales curve of this product.",
        shopCurve: "Lost pieces from the sales curve of the whole shop.",
        keeps: (days: number) =>
          `Keeps ${daysEnglish(days)}, so the aim is no sell-out.`,
        oven: (
          name: string,
          before: number,
          after: number,
          from: string,
          to: string,
        ) => `Fits ${name}: ${before}% → ${after}% from ${from} to ${to}.`,
      },
      paidOff: {
        level: (name: string, from: number, to: number, weekday: string) =>
          `You accepted ${name} ${from} → ${to} for ${weekday}s.`,
        price: (name: string, from: string, to: string, weekday: string) =>
          `You raised the price of ${name} ${from} → ${to} for ${weekday}s.`,
        day: (
          day: string,
          sold: number,
          at: string | null,
          before: string | null,
          gain: string,
        ) =>
          at === null
            ? `On ${day} it sold ${sold}: about +${gain}.`
            : before === null
              ? `On ${day} it sold out at ${at}: about +${gain}.`
              : `On ${day} it sold out at ${at}, not ${before}: about +${gain}.`,
        since: (date: string, gain: string) => `Since ${date}: about +${gain}.`,
        step: (
          weekday: string,
          from: string,
          to: string,
          date: string,
          days: number,
          gain: string,
        ) =>
          `${weekday}s ${from} → ${to} from ${date}: about +${gain} on ${daysEnglish(days)}`,
        noDays: (weekday: string, from: string, to: string, date: string) =>
          `${weekday}s ${from} → ${to} from ${date}: no sales yet`,
      },
      drawer: {
        level: (weekday: string) => `Level on ${weekday}`,
        suggestion: "Suggestion",
        state: (count: number, weekday: string) => `Last ${count} ${weekday}s`,
        keeps: "Keeps",
        keepsDays: (days: number) => daysEnglish(days),
        limit: "Most pieces a day",
        decideBy: "Decide by",
        deadline: (time: string, today: boolean, passed: boolean) =>
          passed
            ? `Passed at ${time}. Accept changes the next same day.`
            : `${time} ${today ? "today" : "tomorrow"}`,
        oven: "Oven",
        ovenLoad: (name: string, batches: number, minutes: number) =>
          `${name} · ${batches} ${batches === 1 ? "batch" : "batches"}, ${minutes} min`,
        byHand: "Baked by hand: no oven time",
        noOvenTime: (reason: string) => `No oven time: ${reason}`,
        why: "Why",
        noSuggestion: "No suggestion for this day.",
        chart: (count: number, weekday: string) => `Last ${count} ${weekday}s`,
        chartLabel: (count: number, weekday: string) =>
          `Pieces sold and lost on the last ${count} ${weekday}s, against the level of each day`,
        sold: "Sold",
        lost: "Lost after a sell-out",
        dayLevel: "Level that day",
        suggested: "Suggested level",
        dayLine: (
          day: string,
          sold: number,
          at: string | null,
          lost: number,
          left: number,
          level: number,
        ) =>
          [
            `${day}: ${sold} sold`,
            ...(at === null ? [] : [`sold out ${at}`]),
            ...(lost === 0 ? [] : [`about ${lost} lost`]),
            ...(left === 0 ? [] : [`${left} left`]),
            `level ${level}`,
          ].join(", "),
        paidOff: "What accepted steps earned",
      },
    },
    sellOuts: {
      title: "Sell-outs and waste",
      loading: "Loading the sell-outs",
      failed: "The sell-outs could not be read.",
      noMenu: "The café has no published menu, so it has no sell-outs yet.",
      totals: (lost: string, waste: string) =>
        `Lost profit ${lost} · Waste ${waste}`,
      totalsPieces: (lost: number, waste: number) =>
        `About ${lost} pieces not sold after a sell-out · ${waste} pieces wasted`,
      noMoney:
        "Add the recipe costs in Costs & margins to see the amounts in money.",
      none: "No sell-outs and no waste",
      noneDetail:
        "A product shows here when it sells out, when a customer asks for it on the Register, or when pieces are discarded at close.",
      table: "Sell-outs and waste of the last 7 days",
      column: {
        product: "Product",
        soldOut: "Sold out",
        asks: "Asked",
        lost: "Lost",
        waste: "Waste",
      },
      asksOnly: "Asked, not marked",
      until: (from: string, to: string) => `${from}–${to}`,
      allDay: (from: string) => `${from}, to close`,
      pieces: (count: number) => (count === 1 ? "1 piece" : `${count} pieces`),
      averageCost: "Shop average cost",
      closeDay: "Close the day",
      closeDayTitle: "Close the day",
      closeDayIntro:
        "Discard what is left on the counter. Each discard records the pieces as waste, as Adjust stock does.",
      left: (name: string, count: number) => `${name} · ${count} left`,
      discard: (count: number) => `Discard ${count}`,
      keep: "Keep",
      nothingLeft: "Nothing is left on the counter.",
      discarded: (name: string, count: number) => `${count} ${name} discarded.`,
      leftoversStep: "Leftovers",
      cashStep: "Cash",
      summaryStep: "Summary",
      startFloat: "Float at the start of the day",
      startFloatHint:
        "The first close: the cash that was in the drawer at the start.",
      counted: "Cash counted in the drawer",
      paidOut: "Cash paid from the drawer",
      paidOutHint:
        "For example, milk from a supermarket. Add its receipt on the Register.",
      nextFloat: "Float for tomorrow",
      expected: (amount: string) => `The drawer should hold ${amount}.`,
      short: (amount: string) => `The count is ${amount} short.`,
      over: (amount: string) => `The count is ${amount} over.`,
      matches: "The count matches.",
      toSafe: (amount: string) => `${amount} goes to the safe.`,
      fromSafe: (amount: string) => `${amount} comes from the safe.`,
      sales: "Sales",
      amount: "Amount",
      tax: "Tax",
      refunds: "Refunds",
      paidWith: "Paid with",
      saleRow: (channel: string, rate: number) => `${channel}, ${rate}%`,
      /** A sale that ships out of Japan, free of consumption tax. */
      exportRow: (channel: string) => `${channel}, export`,
      channels: {
        counter: "Counter",
        online: "Online",
        marketplace: "Marketplace",
        agent: "Agent",
      },
      tenders: {
        cash: "Cash",
        bank_transfer: "Bank transfer",
        stored_value: "Gift card or credit",
        provider: "Card and other payments",
      },
      noSales: "No sales yet today.",
      exceptions: (count: number) =>
        count === 1
          ? "1 order is not in these sums. The Books show it for a check."
          : `${count} orders are not in these sums. The Books show them for a check.`,
      closeTheDay: "Close the day",
      closing: "Closing…",
      closed: (time: string) => `The day closed at ${time}. The Books post it.`,
      hoursMissing:
        "Set the shop's hours first. The day follows the time zone of the hours.",
      openHours: "Open Hours & roster",
      notConnected: "Connect the shop's register first.",
      changed: "A sale or a refund came in. Count again with the new figure.",
      dayFailed: "The day could not load.",
      counterFailed: "The counter could not be read.",
    },
    levels: {
      add: "Add product",
      none: "No products to bake yet",
      addThenBake:
        "Add each fresh product with its level: the pieces that you want on the counter. Today then shows how many to bake.",
      adminAddsThenBake:
        "An admin adds each fresh product with its level: the pieces that you want on the counter. Today then shows how many to bake.",
      open: (name: string) => `Level of ${name}`,
    },
    authority: {
      title: "Authority",
      none: "A kitchen shows here when its gateway is on the Devices page.",
      list: "Authority of each kitchen",
      of: (location: string) => `Authority of ${location}`,
      mode: {
        shadow: "Shadow: watch only",
        approval: "Approval: send the tasks",
      },
    },
    proposals: {
      title: "Proposals",
      table: "Bake proposals",
      none: "No proposals",
      opens: "A proposal opens when the counter stock falls below its level.",
      state: {
        waiting: "Waits",
        open: "To decide",
        approved: "Approved",
        rejected: "Rejected",
        ended: "Baked",
      } satisfies Record<BakeProposalView["state"], string>,
    },
    column: {
      product: "Product",
      pieces: "Pieces",
      mouldGroups: "Mould groups",
      oven: "Oven",
      state: "State",
      proposed: "Proposed",
    },
    none: "None",
    noWorkflow: "No workflow",
    noRevision: "No applied revision",
    revision: (title: string, revision: number) =>
      `${title}, revision ${revision}`,
    byHand: "A person, by hand",
    byRobots: (location: string) => `Robots, ${location}`,
    robotsOfKitchen: "The robots of a kitchen",
    levelDrawer: {
      add: "Add product",
      save: "Save level",
      product: "Product",
      levelPieces: "Level: pieces on the counter",
      groupPieces: "Pieces in one mould group",
      trayPieces: "Pieces on one tray",
      bakedBy: "Baked by",
      workflow: "Recipe workflow",
      location: "Kitchen location",
      level: "Level",
      mouldGroup: "Mould group",
      tray: "Tray",
      recipe: "Recipe",
      pieces: (count: number) => `${count} pieces`,
      decideBy: "Decide by (optional)",
      decideOn: "Decide on",
      dayBefore: "The day before",
      sameDay: "The same day",
      decideAt: (time: string, dayBefore: boolean) =>
        `${time} ${dayBefore ? "the day before" : "the same day"}`,
      noDeadline: "No deadline",
      limit: "Most pieces a day (optional)",
      limitShort: "Most pieces a day",
      noLimit: "No limit",
      limitInvalid: "Enter a whole number of pieces, or leave it empty.",
      dayLevels: "Level of each day",
      otherDays: (pieces: number) => `Each other day: ${pieces}`,
      dayLevel: (day: string, pieces: number, from: string | null) =>
        from === null ? `${day}: ${pieces}` : `${day}: ${pieces} from ${from}`,
    },
    proposalDrawer: {
      title: "Bake proposal",
      named: (pieces: number, product: string) => `${pieces} ${product}`,
      reject: "Reject",
      approve: "Approve bake",
      state: "State",
      quantity: "Quantity",
      inGroups: (pieces: number, groups: number, perGroup: number) =>
        `${pieces} pieces in ${groups} mould groups of ${perGroup}`,
      recipe: "Recipe",
      oven: "Oven",
      noOven: (location: string) =>
        `None at ${location}. Enroll an oven with the bake capability on the Devices page.`,
      ovenAt: (oven: string, location: string) => `${oven} at ${location}`,
      counter: "Counter stock",
      ofLevel: (available: number, level: number) =>
        `${available} of a level of ${level}`,
      proposedBy: "Proposed by",
      fromStock: "Kiji Pantry, from the counter stock",
      fromChat: "The Portal chat agent, for a person",
      decision: "Decision",
      decided: (approved: boolean, slack: boolean, role: string) =>
        `${approved ? "Approved" : "Rejected"} ${
          slack ? "in Slack" : "in the Portal"
        } by a member with the ${role} role`,
      reason: "Reason",
      rejectReason: "Reason for a rejection",
    },
    tab: {
      stale: (time: string) =>
        `Pantry does not answer. These numbers are from ${time}.`,
      readOnly:
        "Your role reads the bakes. An operator, an admin or the owner records them.",
      rows: "Bakes of today",
      bakedToday: "Baked today",
      onCounter: (pieces: number) => `${pieces} on the counter`,
      proposed: (pieces: number) =>
        `A bake of ${pieces} is proposed. Decide it first.`,
      approved: (pieces: number) =>
        `A bake of ${pieces} is approved. It ends first.`,
      saving: "Saving…",
      baked: "Baked",
      todo: (
        trays: string,
        minutes: number | null,
        counter: string | null,
        level: number,
      ) =>
        `${trays}${
          minutes === null ? "" : `, bakes ${minutesEnglish(minutes)}`
        }. ${counterAndLevel(counter, level)}.`,
      trays: (trays: number, perTray: number) =>
        trays === 1 ? `1 tray of ${perTray}` : `${trays} trays of ${perTray}`,
      enough: (counter: string | null, level: number) =>
        `${counterAndLevel(counter, level)}. Enough.`,
      uncounted: (level: number) =>
        `Level ${level}. The counter stock is not counted: count it on the Products page first.`,
      notSaved: "Not saved yet",
      withWaste: (words: string, wasted: number) =>
        `${words}${wasted === 0 ? "" : `, ${wasted} to waste`}`,
      openProposal: "Open proposal",
      tryAgainFor: (name: string) => `Try again: ${name}`,
      bakedPieces: (pieces: number, name: string) => `Baked ${pieces} ${name}`,
      bakeTrayOf: (name: string) => `Bake one tray of ${name}`,
      bakeTray: "Bake one tray",
      goodPieces: (name: string) => ` good pieces of ${name}`,
      oneLess: (name: string) => `One less ${name}`,
      oneMore: (name: string) => `One more ${name}`,
      undoFor: (name: string) => `Undo ${name}`,
      undo: "Undo",
      bakedAt: (name: string, time: string) => `${name}, baked at ${time}`,
      recipeCard: "Recipe card",
      /** After "Recipe card", for a screen reader. */
      recipeCardOf: (name: string, pieces: number) =>
        ` of ${name} for ${pieces} ${pieces === 1 ? "piece" : "pieces"}`,
    },
    unknownEnd:
      "Pantry does not know yet if this was saved. Try again: it counts one time.",
    notSavedTryAgain: "The change was not saved. Try again.",
    run: {
      reading: "Reading the bake run.",
      failed: "The bake run could not be read.",
      shadowRun: "Shadow run",
      bakeRun: "Bake run",
      shadowNote:
        "Shadow mode: Kiji Pantry sends nothing to the devices and changes no stock. It matches each move of the cobots to the plan.",
      notStarted: (message: string) => `The run did not start: ${message}`,
      overBake: (step: string, grace: number, late: number) =>
        `Over-bake risk: ${step} did not start within ${grace} s after the bake ended. It was ${late} s late.`,
      settled: "Settled holds",
      hold: {
        failed_attempt: "failed attempt",
        result_unknown: "result unknown",
        stale_evidence: "stale evidence",
        evidence_lost: "evidence lost",
        device_fault: "device fault",
        device_not_ready: "device not ready",
        dispatch_unsent: "dispatch unsent",
        dispatch_refused: "dispatch refused",
        device_revoked: "device revoked",
        engine_stop: "engine stop",
      } satisfies Record<BakeRunHold["code"], string>,
      stopped: "Stopped",
      continued: "Continued",
      groupWas: (seen: string) => `; the mould group was ${seen.toLowerCase()}`,
      stopWatching: "Stop watching",
      start: "Start the run",
      pause: "Pause",
      resume: "Resume",
      continue: "Checked, continue",
      whereGroup: "Where is the mould group?",
      recordStop: "Record and stop the run",
      stop: "Stop the run",
      goodPieces: "Good pieces after the release from the moulds",
      addToCounter: "Add to the counter stock",
      checked: (pieces: number, receipt: string) =>
        `${pieces} good pieces reached the counter stock (receipt ${receipt}).`,
      tasks: "Tasks",
      taskGraph: "Task graph",
      timeline: "Timeline",
      lanes: "Planned and observed tasks of each device",
      plannedTitle: (task: string) => `${task}, planned`,
      plannedSpan: (start: string, end: string) =>
        `Planned ${start} s to ${end} s`,
      observedSpan: (start: string, end: string | null) =>
        `Observed ${start} s to ${end === null ? "now" : `${end} s`}`,
      planned: "Planned",
      observed: "Observed",
      seconds: (value: string) => `${value} s`,
      noTime: "no time yet",
      moves: "Observed moves",
      noMove: "No move of the cobots yet.",
      moveOn: (move: string, source: string) => `${move} on ${source}`,
      notInPlan: "Not in the plan",
      plannedFor: (source: string) => ` (planned for ${source})`,
      difference: (task: string, start: string, end: string) =>
        `${task}: start ${start}, end ${end}`,
      notSeen: (keys: string) => `Not seen yet: ${keys}.`,
      groups: "Mould groups",
      group: (group: number) => `Group ${group}`,
      shelf: (station: string, shelf: number) => `${station}, shelf ${shelf}`,
      onTool: (source: string) => `On the tool of ${source}`,
      unknownPlace: "Unknown: a person must look",
      task: {
        planned: "Planned",
        ready: "Next",
        dispatched: "Sent",
        accepted: "Accepted",
        running: "Running",
        completed: "Done",
        rejected: "Refused",
        failed: "Failed",
      } satisfies Record<BakeRunTaskView["state"], string>,
      seen: {
        source: "On its source shelf",
        tool: "On the cobot's tool",
        destination: "On its destination shelf",
        lost: "Lost",
      } satisfies Record<BakeRunSeen, string>,
      station: {
        cold_rack: "Cold rack",
        oven: "Oven",
        cooling_rack: "Cooling rack",
      } as Readonly<Record<string, string>>,
    },
  },
  ja: {
    loading: "焼成を読み込み中",
    failed: "焼成の情報を読み込めませんでした。",
    views: "焼成の表示",
    view: {
      today: "今日",
      tomorrow: "明日",
      week: "過去7日間",
      robots: "ロボット焼成",
    },
    plan: {
      title: (day) => `${day}の計画`,
      sentences: (lines) => lines.join(""),
      loading: "焼成の計画を読み込み中",
      failed: "焼成の計画を読み込めませんでした。",
      totals: (lost, waste) =>
        `過去4週間: 売り逃した利益 ${lost} · 廃棄 ${waste}`,
      noMoney:
        "売り逃した利益と廃棄を金額で見るには、コストと利益率でレシピの原価を入力してください。",
      decideBy: (time, today, names) =>
        `${today ? "今日" : "明日"}の${time}までに決めてください: ${names}。`,
      list: (weekday) => `${weekday}の各商品の目安`,
      none: "焼く商品がまだありません",
      noneDetail:
        "「今日」のタブで日持ちしない商品を追加してください。追加すると、このタブに曜日ごとの目安が提案されます。",
      state: {
        soldOut: (at, days, of) => `${at}に売り切れ · ${of}回中${days}回`,
        onTarget: (at) => `${at}に売り切れ · 狙いどおり`,
        leftOver: (pieces, days, of) => `${pieces}個残り · ${of}回中${days}回`,
        steady: "売り切れなし、残りわずか",
        needsDays: (needed, days) =>
          `${needed}日分の売上が必要 · 現在${days}日分`,
        needsCost: "価格と原価が必要",
      },
      firstDate: (date) => `${date}から`,
      gives: (name, from, to) =>
        `${name} ${from} → ${to}（オーブンの時間を空けます）`,
      keptUntil: (date) => `${date}まで現状維持`,
      accept: "採用",
      keep: "このまま",
      proposePrice: "価格を変更",
      acceptAll: (count) => `${count}件をすべて採用`,
      acceptFor: (name) => `${name}の提案を採用`,
      keepFor: (name) => `${name}の目安をこのままにする`,
      priceFor: (name) => `${name}の価格を変更`,
      priceScope: "この商品だけを対象に",
      priceChanged:
        "新しい価格を反映しました。ボードと注文ページに表示されます。",
      priceSent:
        "価格の提案を送りました。新しい価格は、オーナーか管理者がカードで承認します。",
      readOnly: "提案の採用は、オーナーか管理者が行います。",
      oven: (name, percent, from, to) =>
        `${name}: ${from}〜${to}の使用率 ${percent}%`,
      noOven: (names) => `オーブンの時間がない商品: ${names}。`,
      ovenGap: (reason) =>
        OVEN_GAPS_JA[reason] ?? "レシピにオーブンの時間がありません",
      reason: {
        soldOut: (times, days, of, weekday) =>
          `直近${of}回の${weekday}のうち${days}回、${times}に売り切れ。`,
        asks: (asks) => `希望${asks}件。`,
        leftOver: (fewest, most, days, of, weekday) =>
          `直近${of}回の${weekday}のうち${days}回、閉店時に${
            fewest === most ? most : `${fewest}〜${most}`
          }個残り。`,
        nothingLeft: "閉店時の残りはなし。",
        noSellOut: "売り切れなし。",
        atLimit: (limit) => `1日の上限${limit}個に達しています。`,
        productCurve: "売り逃しは、この商品の売れ方から計算。",
        shopCurve: "売り逃しは、店全体の売れ方から計算。",
        keeps: (days) => `${days}日もつため、売り切れなしを目指します。`,
        oven: (name, before, after, from, to) =>
          `${name}に収まります: ${from}〜${to}の使用率 ${before}% → ${after}%。`,
      },
      paidOff: {
        level: (name, from, to, weekday) =>
          `${weekday}の${name}の目安を${from}個から${to}個にしました。`,
        price: (name, from, to, weekday) =>
          `${weekday}の${name}の価格を${from}から${to}にしました。`,
        day: (day, sold, at, before, gain) =>
          at === null
            ? `${day}は${sold}個売れました。約+${gain}。`
            : before === null
              ? `${day}は${at}に売り切れました。約+${gain}。`
              : `${day}は${at}に売り切れました（以前は${before}）。約+${gain}。`,
        since: (date, gain) => `${date}以降の合計: 約+${gain}。`,
        step: (weekday, from, to, date, days, gain) =>
          `${weekday} ${from} → ${to}（${date}から）: ${days}日で約+${gain}`,
        noDays: (weekday, from, to, date) =>
          `${weekday} ${from} → ${to}（${date}から）: まだ売上がありません`,
      },
      drawer: {
        level: (weekday) => `${weekday}の目安`,
        suggestion: "提案",
        state: (count, weekday) => `直近${count}回の${weekday}`,
        keeps: "日持ち",
        keepsDays: (days) => `${days}日`,
        limit: "1日の最大個数",
        decideBy: "決定の期限",
        deadline: (time, today, passed) =>
          passed
            ? `${time}に期限が過ぎました。採用すると、次の同じ曜日から変わります。`
            : `${today ? "今日" : "明日"}の${time}`,
        oven: "オーブン",
        ovenLoad: (name, batches, minutes) =>
          `${name} · ${batches}回、${minutes}分`,
        byHand: "手作業で焼成: オーブンの時間なし",
        noOvenTime: (reason) => `オーブンの時間なし: ${reason}`,
        why: "理由",
        noSuggestion: "この曜日の提案はありません。",
        chart: (count, weekday) => `直近${count}回の${weekday}`,
        chartLabel: (count, weekday) =>
          `直近${count}回の${weekday}の販売数と売り逃し、その日の目安`,
        sold: "販売数",
        lost: "売り切れ後の売り逃し",
        dayLevel: "その日の目安",
        suggested: "提案の目安",
        dayLine: (day, sold, at, lost, left, level) =>
          [
            `${day}: ${sold}個販売`,
            ...(at === null ? [] : [`${at}に売り切れ`]),
            ...(lost === 0 ? [] : [`約${lost}個の売り逃し`]),
            ...(left === 0 ? [] : [`${left}個残り`]),
            `目安${level}個`,
          ].join("、"),
        paidOff: "採用した変更の成果",
      },
    },
    sellOuts: {
      title: "売り切れと廃棄",
      loading: "売り切れを読み込み中",
      failed: "売り切れの情報を読み込めませんでした。",
      noMenu:
        "カフェのメニューが公開されていないため、売り切れはまだありません。",
      totals: (lost, waste) => `売り逃した利益 ${lost} · 廃棄 ${waste}`,
      totalsPieces: (lost, waste) =>
        `売り切れ後に売り逃した数 約${lost}個 · 廃棄 ${waste}個`,
      noMoney:
        "金額で見るには、コストと利益率でレシピの原価を入力してください。",
      none: "売り切れも廃棄もありません",
      noneDetail:
        "売り切れたとき、レジでお客様が欲しいと言ったとき、閉店時に廃棄したときに、商品がここに表示されます。",
      table: "過去7日間の売り切れと廃棄",
      column: {
        product: "商品",
        soldOut: "売り切れ",
        asks: "希望",
        lost: "売り逃し",
        waste: "廃棄",
      },
      asksOnly: "希望あり（売り切れ記録なし）",
      until: (from, to) => `${from}–${to}`,
      allDay: (from) => `${from}から閉店まで`,
      pieces: (count) => `${count}個`,
      averageCost: "店の平均原価",
      closeDay: "閉店処理",
      closeDayTitle: "閉店処理",
      closeDayIntro:
        "店頭に残った商品を廃棄します。廃棄した数は、在庫の調整と同じく廃棄として記録されます。",
      left: (name, count) => `${name} · 残り${count}個`,
      discard: (count) => `${count}個を廃棄`,
      keep: "残す",
      nothingLeft: "店頭に残っている商品はありません。",
      discarded: (name, count) => `${name}を${count}個廃棄しました。`,
      leftoversStep: "残り",
      cashStep: "現金",
      summaryStep: "集計",
      startFloat: "開店時の釣り銭",
      startFloatHint:
        "初めての閉店処理です。開店時にレジにあった現金を入力してください。",
      counted: "レジで数えた現金",
      paidOut: "レジから支払った現金",
      paidOutHint:
        "たとえばスーパーで買った牛乳です。そのレシートはレジから追加してください。",
      nextFloat: "明日の釣り銭",
      expected: (amount) => `レジには${amount}あるはずです。`,
      short: (amount) => `${amount}不足しています。`,
      over: (amount) => `${amount}多くあります。`,
      matches: "現金は合っています。",
      toSafe: (amount) => `${amount}を金庫に移します。`,
      fromSafe: (amount) => `${amount}を金庫から出します。`,
      sales: "売上",
      amount: "金額",
      tax: "消費税",
      refunds: "返金",
      paidWith: "支払方法",
      saleRow: (channel, rate) => `${channel} ${rate}%`,
      exportRow: (channel) => `${channel}・輸出`,
      channels: {
        counter: "店頭",
        online: "通販",
        marketplace: "モール",
        agent: "エージェント",
      },
      tenders: {
        cash: "現金",
        bank_transfer: "銀行振込",
        stored_value: "ギフトカード・クレジット",
        provider: "カードなどの決済",
      },
      noSales: "今日の売上はまだありません。",
      exceptions: (count) =>
        `${count}件の注文はこの集計に入っていません。帳簿で確認できます。`,
      closeTheDay: "閉店処理をする",
      closing: "処理中…",
      closed: (time) => `${time}に閉店処理をしました。帳簿に記帳されます。`,
      hoursMissing:
        "先に営業時間を設定してください。一日の区切りは営業時間のタイムゾーンで決まります。",
      openHours: "営業時間とシフトを開く",
      notConnected: "先に店のレジをつないでください。",
      changed: "売上か返金が入りました。新しい金額でもう一度数えてください。",
      dayFailed: "この日を読み込めませんでした。",
      counterFailed: "店頭の在庫を読み込めませんでした。",
    },
    levels: {
      add: "商品を追加",
      none: "焼く商品がまだありません",
      addThenBake:
        "日持ちしない商品を、目安（店頭に置きたい個数）と一緒に追加してください。追加すると、「今日」のタブに焼く個数が表示されます。",
      adminAddsThenBake:
        "日持ちしない商品とその目安（店頭に置きたい個数）は管理者が追加します。追加されると、「今日」のタブに焼く個数が表示されます。",
      open: (name) => `${name}の目安`,
    },
    authority: {
      title: "権限",
      none: "デバイスのページにゲートウェイがあるキッチンが、ここに表示されます。",
      list: "各キッチンの権限",
      of: (location) => `${location}の権限`,
      mode: {
        shadow: "シャドー: 監視のみ",
        approval: "承認: タスクを送信",
      },
    },
    proposals: {
      title: "提案",
      table: "焼成の提案",
      none: "提案はありません",
      opens: "店頭在庫が目安を下回ると、提案が作られます。",
      state: {
        waiting: "待機中",
        open: "判断待ち",
        approved: "承認済み",
        rejected: "却下",
        ended: "焼成済み",
      },
    },
    column: {
      product: "商品",
      pieces: "個数",
      mouldGroups: "型のグループ",
      oven: "オーブン",
      state: "状態",
      proposed: "提案日時",
    },
    none: "なし",
    noWorkflow: "ワークフローなし",
    noRevision: "適用済みの版がありません",
    revision: (title, revision) => `${title}、第${revision}版`,
    byHand: "人の手で",
    byRobots: (location) => `ロボット（${location}）`,
    robotsOfKitchen: "キッチンのロボット",
    levelDrawer: {
      add: "商品を追加",
      save: "目安を保存",
      product: "商品",
      levelPieces: "目安（店頭に置きたい個数）",
      groupPieces: "1グループの個数",
      trayPieces: "1トレイの個数",
      bakedBy: "焼成担当",
      workflow: "レシピのワークフロー",
      location: "キッチンの場所",
      level: "目安",
      mouldGroup: "型のグループ",
      tray: "トレイ",
      recipe: "レシピ",
      pieces: (count) => `${count}個`,
      decideBy: "決定の期限（任意）",
      decideOn: "決定する日",
      dayBefore: "前日",
      sameDay: "当日",
      decideAt: (time, dayBefore) => `${dayBefore ? "前日" : "当日"}の${time}`,
      noDeadline: "期限なし",
      limit: "1日の最大個数（任意）",
      limitShort: "1日の最大個数",
      noLimit: "上限なし",
      limitInvalid: "個数を整数で入力するか、空欄にしてください。",
      dayLevels: "曜日ごとの目安",
      otherDays: (pieces) => `ほかの曜日: ${pieces}個`,
      dayLevel: (day, pieces, from) =>
        from === null
          ? `${day}: ${pieces}個`
          : `${day}: ${from}から${pieces}個`,
    },
    proposalDrawer: {
      title: "焼成の提案",
      named: (pieces, product) => `${product} ${pieces}個`,
      reject: "却下",
      approve: "焼成を承認",
      state: "状態",
      quantity: "数量",
      inGroups: (pieces, groups, perGroup) =>
        `${pieces}個（${perGroup}個 × ${groups}グループ）`,
      recipe: "レシピ",
      oven: "オーブン",
      noOven: (location) =>
        `${location}にオーブンがありません。デバイスのページで、焼成機能のあるオーブンを登録してください。`,
      ovenAt: (oven, location) => `${location}の${oven}`,
      counter: "店頭在庫",
      ofLevel: (available, level) => `目安${level}個のうち${available}個`,
      proposedBy: "提案者",
      fromStock: "Kiji Pantry（店頭在庫から）",
      fromChat: "Portal のチャットエージェント（担当者の依頼）",
      decision: "判断",
      decided: (approved, slack, role) =>
        `${role}のメンバーが${slack ? "Slack" : "Portal"}で${
          approved ? "承認" : "却下"
        }しました`,
      reason: "理由",
      rejectReason: "却下の理由",
    },
    tab: {
      stale: (time) =>
        `Pantry から応答がありません。この数字は${time}時点のものです。`,
      readOnly:
        "あなたのロールは焼成を閲覧できます。記録はオペレーター、管理者、オーナーが行います。",
      rows: "今日の焼成",
      bakedToday: "今日焼いたもの",
      onCounter: (pieces) => `店頭に${pieces}個`,
      proposed: (pieces) =>
        `${pieces}個の焼成が提案されています。先に判断してください。`,
      approved: (pieces) =>
        `${pieces}個の焼成は承認済みです。終わるまでお待ちください。`,
      saving: "保存中…",
      baked: "焼成完了",
      todo: (trays, minutes, counter, level) =>
        `${trays}${minutes === null ? "" : `、焼成${minutes}分`}。${
          counter === null ? "" : `${counter}、`
        }目安${level}個。`,
      trays: (trays, perTray) => `${perTray}個 × ${trays}トレイ`,
      enough: (counter, level) =>
        `${counter === null ? "" : `${counter}、`}目安${level}個。足りています。`,
      uncounted: (level) =>
        `目安${level}個。店頭在庫がまだ数えられていません。先に商品ページで数えてください。`,
      notSaved: "未保存",
      withWaste: (words, wasted) =>
        `${words}${wasted === 0 ? "" : `、${wasted}個を廃棄`}`,
      openProposal: "提案を開く",
      tryAgainFor: (name) => `再試行: ${name}`,
      bakedPieces: (pieces, name) => `${name}を${pieces}個焼成完了`,
      bakeTrayOf: (name) => `${name}を1トレイ焼く`,
      bakeTray: "1トレイ焼く",
      goodPieces: (name) => `個（${name}の良品）`,
      oneLess: (name) => `${name}を1個減らす`,
      oneMore: (name) => `${name}を1個増やす`,
      undoFor: (name) => `${name}を元に戻す`,
      undo: "元に戻す",
      bakedAt: (name, time) => `${time}に焼いた${name}`,
      recipeCard: "レシピカード",
      recipeCardOf: (name, pieces) => `（${name}、${pieces}個分）`,
    },
    unknownEnd:
      "保存されたかどうか、Pantry ではまだ確認できません。再試行しても1回だけ記録されます。",
    notSavedTryAgain: "変更は保存されませんでした。もう一度お試しください。",
    run: {
      reading: "焼成の実行を読み込み中です。",
      failed: "焼成の実行を読み込めませんでした。",
      shadowRun: "シャドー実行",
      bakeRun: "焼成",
      shadowNote:
        "シャドーモード: Kiji Pantry はデバイスに何も送らず、在庫も変えません。コボットの各動作を計画と照合します。",
      notStarted: (message) => `実行が開始されませんでした: ${message}`,
      overBake: (step, grace, late) =>
        `焼きすぎの危険: 焼成の終了から${grace}秒以内に${step}が始まりませんでした。${late}秒遅れました。`,
      settled: "対応済みの保留",
      hold: {
        failed_attempt: "タスクの失敗",
        result_unknown: "結果不明",
        stale_evidence: "拒否された報告",
        evidence_lost: "報告の途絶",
        device_fault: "デバイスの故障",
        device_not_ready: "デバイスの準備未完了",
        dispatch_unsent: "タスクの未送信",
        dispatch_refused: "タスクの送信拒否",
        device_revoked: "デバイスのアクセス取り消し",
        engine_stop: "エンジンの停止",
      },
      stopped: "停止",
      continued: "続行",
      groupWas: (seen) => `。型のグループ: ${seen}`,
      stopWatching: "監視を停止",
      start: "実行を開始",
      pause: "一時停止",
      resume: "再開",
      continue: "確認済み、続行",
      whereGroup: "型のグループはどこにありますか?",
      recordStop: "記録して実行を停止",
      stop: "実行を停止",
      goodPieces: "型から外した後の良品の個数",
      addToCounter: "店頭在庫に追加",
      checked: (pieces, receipt) =>
        `良品${pieces}個が店頭在庫に入りました（受領 ${receipt}）。`,
      tasks: "タスク",
      taskGraph: "タスクの流れ",
      timeline: "タイムライン",
      lanes: "各デバイスの予定と実測のタスク",
      plannedTitle: (task) => `${task}（予定）`,
      plannedSpan: (start, end) => `予定 ${start}秒〜${end}秒`,
      observedSpan: (start, end) =>
        `実測 ${start}秒〜${end === null ? "現在" : `${end}秒`}`,
      planned: "予定",
      observed: "実測",
      seconds: (value) => `${value}秒`,
      noTime: "まだ時間がありません",
      moves: "観測した動作",
      noMove: "コボットの動作はまだありません。",
      moveOn: (move, source) => `${source}の${move}`,
      notInPlan: "計画にありません",
      plannedFor: (source) => `（${source}の予定）`,
      difference: (task, start, end) => `${task}: 開始 ${start}、終了 ${end}`,
      notSeen: (keys) => `未観測: ${keys}。`,
      groups: "型のグループ",
      group: (group) => `グループ ${group}`,
      shelf: (station, shelf) => `${station}、${shelf}段目`,
      onTool: (source) => `${source}のツール上`,
      unknownPlace: "不明: 人が確認してください",
      task: {
        planned: "予定",
        ready: "次",
        dispatched: "送信済み",
        accepted: "受付済み",
        running: "実行中",
        completed: "完了",
        rejected: "拒否",
        failed: "失敗",
      },
      seen: {
        source: "元の棚",
        tool: "コボットのツール上",
        destination: "移動先の棚",
        lost: "行方不明",
      },
      station: {
        cold_rack: "冷蔵ラック",
        oven: "オーブン",
        cooling_rack: "冷却ラック",
      },
    },
  },
});

export type BakesText = (typeof BAKES_MESSAGES)["en"];
