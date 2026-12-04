import type {
  BakeProposalView,
  BakeRunSeen,
  BakeRunTaskView,
} from "@kiji-kinetics/kitchen-control-api";
import { defineMessages } from "@kiji-kinetics/std/language";

/*
 * The text of the Bakes page (Plan 101): the views, the Bake tab, the stock
 * levels, the robot bakes, the proposal drawer and the bake run. Product
 * names, kitchen locations, oven names and the Platform's reasons are data.
 * Times and dates come from `Intl` in the Portal's language.
 */

function minutesEnglish(count: number): string {
  return count === 1 ? "1 minute" : `${count} minutes`;
}

export const BAKES_MESSAGES = defineMessages({
  en: {
    loading: "Loading bakes",
    failed: "The bakes could not be read.",
    views: "Bakes views",
    view: {
      bake: "Bake",
      levels: "Stock levels",
      sellOuts: "Sell-outs",
      robots: "Robot bakes",
    },
    sellOuts: {
      title: "Last 7 days",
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
    },
    levels: {
      title: "Stock levels",
      add: "Add level",
      none: "No stock levels",
      addEach: "Add a level for each fresh product.",
      adminSets: "An admin sets the level of each fresh product.",
      set: "Set stock levels",
      setThenBake:
        "Set a level for each fresh product. Then this page shows how many to bake.",
      adminSetsThenBake:
        "An admin sets the level of each fresh product. Then this page shows how many to bake.",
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
      level: "Level",
      counter: "Counter stock",
      perTray: "Pieces per tray",
      recipe: "Recipe",
      bakedBy: "Baked by",
      pieces: "Pieces",
      mouldGroups: "Mould groups",
      oven: "Oven",
      state: "State",
      proposed: "Proposed",
    },
    notCounted: "Not counted",
    none: "None",
    noWorkflow: "No workflow",
    noRevision: "No applied revision",
    revision: (title: string, revision: number) =>
      `${title}, revision ${revision}`,
    byHand: "A person, by hand",
    byRobots: (location: string) => `Robots, ${location}`,
    robotsOfKitchen: "The robots of a kitchen",
    levelDrawer: {
      add: "Add stock level",
      save: "Save level",
      product: "Product",
      levelPieces: "Level in pieces",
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
      todo: (trays: string, minutes: number | null, counter: string | null) =>
        `${trays}${
          minutes === null ? "" : `, bakes ${minutesEnglish(minutes)}`
        }. ${counter ?? ""}.`,
      trays: (trays: number, perTray: number) =>
        trays === 1 ? `1 tray of ${perTray}` : `${trays} trays of ${perTray}`,
      enough: (counter: string | null, level: number) =>
        `${counter ?? ""}, level ${level}. Enough.`,
      uncounted:
        "The counter stock is not counted. Count it on the Stock page first.",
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
      bake: "焼成",
      levels: "店頭在庫の目安",
      sellOuts: "売り切れ",
      robots: "ロボット焼成",
    },
    sellOuts: {
      title: "過去7日間",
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
    },
    levels: {
      title: "店頭在庫の目安",
      add: "目安を追加",
      none: "目安がありません",
      addEach: "日持ちしない商品ごとに目安を追加してください。",
      adminSets: "日持ちしない商品の目安は管理者が設定します。",
      set: "目安を設定",
      setThenBake:
        "日持ちしない商品ごとに目安を設定してください。設定すると、このページに焼く個数が表示されます。",
      adminSetsThenBake:
        "日持ちしない商品の目安は管理者が設定します。設定されると、このページに焼く個数が表示されます。",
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
      level: "目安",
      counter: "店頭在庫",
      perTray: "1トレイの個数",
      recipe: "レシピ",
      bakedBy: "焼成担当",
      pieces: "個数",
      mouldGroups: "型のグループ",
      oven: "オーブン",
      state: "状態",
      proposed: "提案日時",
    },
    notCounted: "未計数",
    none: "なし",
    noWorkflow: "ワークフローなし",
    noRevision: "適用済みの版がありません",
    revision: (title, revision) => `${title}、第${revision}版`,
    byHand: "人の手で",
    byRobots: (location) => `ロボット（${location}）`,
    robotsOfKitchen: "キッチンのロボット",
    levelDrawer: {
      add: "店頭在庫の目安を追加",
      save: "目安を保存",
      product: "商品",
      levelPieces: "目安の個数",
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
      todo: (trays, minutes, counter) =>
        `${trays}${minutes === null ? "" : `、焼成${minutes}分`}。${
          counter === null ? "" : `${counter}。`
        }`,
      trays: (trays, perTray) => `${perTray}個 × ${trays}トレイ`,
      enough: (counter, level) =>
        `${counter === null ? "" : `${counter}、`}目安${level}個。足りています。`,
      uncounted:
        "店頭在庫がまだ数えられていません。先に在庫ページで数えてください。",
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
