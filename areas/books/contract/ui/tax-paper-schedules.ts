// The places of the boxes of the other corporate schedules (別表十五, 十六(一), (二), (六), (七), (八), the 適用額明細書) and the Tokyo return 第六号様式 on the blank forms of the tax office
// (Plan 113 phase 7). See tax-paper.ts for the units.
//
// The national forms are scans of 2481 × 3508 points (one point is one
// pixel at 300 dpi); the Tokyo form is 590.4 × 828 points. The forms of the
// tax agency print free fields: an amount ends a little before the right
// line of its field, in the middle of the row. A date has a cell for the era
// (元号) and a pair of digit cells for the year, the month and the day; the
// person writes the era, so a date box is also in the hand list. A sheet
// with one column for each asset names the boxes of column n `<box>-n`; the
// columns of one sheet are equal, so each sheet is the first column and the
// offset of each other column. The positions were measured on the scans with
// the lines of each cell, and checked with the marks drawn on the forms.
import type {
  BooksPaperField,
  BooksPaperLayout,
  BooksPaperPlace,
} from "./tax-paper.ts";
import { circled } from "./tax-return.ts";

const READ_ON = "2026-12-14";
/** Each form here is a PDF of one page. */
const PAGE = 0;
const NTA_2026 =
  "https://www.nta.go.jp/taxes/tetsuzuki/shinsei/annai/hojin/shinkoku/itiran2026/pdf";
/** The page of these forms: 「令和８年４月１日以後終了事業年度分」. */
const NTA_2026_PERIODS = { endsFrom: "2026-04-01" } as const;

type Fields = readonly BooksPaperField[];

function line(right: number, baseline: number, size: number): BooksPaperPlace {
  return { kind: "line", page: PAGE, right, baseline, size };
}

function cells(
  right: number,
  baseline: number,
  pitch: number,
  count: number,
  size: number,
): BooksPaperPlace {
  return { kind: "cells", page: PAGE, right, baseline, pitch, count, size };
}

const amount = (place: BooksPaperPlace): Fields => [{ value: "amount", place }];
const text = (place: BooksPaperPlace): Fields => [{ value: "text", place }];
const HAND: Fields = [{ value: "hand" }];

/** The year, the month and (when the form has it) the day of a date. */
type DateCells = Readonly<{
  /** The right edge of the pair of cells of each part. */
  rights: readonly number[];
  /** The width of one of the two cells of a part. */
  pitch: number;
  baseline: number;
}>;

/**
 * The digits of a date of 令和 in its cells: the runs of the text from
 * `firstRun` (令和8年4月1日 gives 8, 4 and 1).
 */
function dateCells(
  date: DateCells,
  offset: number,
  size: number,
  firstRun = 0,
): BooksPaperField[] {
  return date.rights.map((right, index) => ({
    value: "digits",
    run: firstRun + index,
    place: cells(right + offset, date.baseline, date.pitch, 2, size),
  }));
}

/** The boxes of each row for each column: `<box>-1`, `<box>-2`, … */
function byColumn(
  count: number,
  boxesOf: (index: number) => Readonly<Record<string, Fields>>,
): Record<string, Fields> {
  return Object.fromEntries(
    Array.from({ length: count }, (_, index) =>
      Object.entries(boxesOf(index)).map(
        ([box, fields]) => [`${box}-${index + 1}`, fields] as const,
      ),
    ).flat(),
  );
}

/** The same place in each row: box → baseline. */
function rows(
  baselines: Readonly<Record<string, number>>,
  fieldsOf: (baseline: number) => Fields,
): Record<string, Fields> {
  return Object.fromEntries(
    Object.entries(baselines).map(([box, baseline]) => [
      box,
      fieldsOf(baseline),
    ]),
  );
}

/** 別表十六(一) and (二): five columns, each with the same rows. */
type AssetSheet = Readonly<{
  /** The offset of each column from the first. */
  columns: readonly number[];
  /** The right end of the text in a field of the first column. */
  right: number;
  /** 取得年月日 (4) and 事業の用に供した年月 (5). */
  acquired: DateCells;
  inUse: DateCells;
  /** 耐用年数 (6): the end of its field before the printed 年. */
  life: Readonly<{ right: number; baseline: number }>;
  /** The rows of amounts and of rates (text such as 0.100): box → baseline. */
  amounts: Readonly<Record<string, number>>;
  rates: Readonly<Record<string, number>>;
}>;

/** The offsets of the five columns of 別表十六(一), (六) and (八) from the first. */
const FIVE_COLUMNS = [0, 325, 650, 974.5, 1299];

/** The digits of the sheets of the write-off, in rows of about 45 points. */
const ASSET_SIZE = 32;

function assetSheet(sheet: AssetSheet): Record<string, Fields> {
  return byColumn(sheet.columns.length, (index) => {
    const offset = sheet.columns[index]!;
    const right = sheet.right + offset;
    return {
      "1": HAND,
      "3": HAND,
      "4": [...dateCells(sheet.acquired, offset, ASSET_SIZE), ...HAND],
      "5": [...dateCells(sheet.inUse, offset, ASSET_SIZE), ...HAND],
      "6": [
        {
          value: "digits",
          run: 0,
          place: line(
            sheet.life.right + offset,
            sheet.life.baseline,
            ASSET_SIZE,
          ),
        },
      ],
      ...rows(sheet.amounts, (baseline) =>
        amount(line(right, baseline, ASSET_SIZE)),
      ),
      ...rows(sheet.rates, (baseline) =>
        text(line(right, baseline, ASSET_SIZE)),
      ),
    };
  });
}

/**
 * The digits of the free fields of about 100 points or more: 11 digits fit
 * in a column of 別表十六, which is 263 points wide.
 */
const LARGE_SIZE = 40;

/** A row of the detail of 別表十五: 支出額 (6), 差引 (8), 接待飲食費 (9). */
function entertainmentRow(row: string, baseline: number) {
  const at = (right: number) => amount(line(right, baseline, LARGE_SIZE));
  return {
    [`6-${row}`]: at(1092),
    [`8-${row}`]: at(1912),
    [`9-${row}`]: at(2322),
  };
}

const ENTERTAINMENT: BooksPaperLayout = {
  code: "corporate_15",
  pdfUrl: `${NTA_2026}/15.pdf`,
  pdfSha256: "aa7b1f747e2efe0462d314a69468d238fce669952b577ddf0da5544df9b91665",
  readOn: READ_ON,
  forPeriods: NTA_2026_PERIODS,
  boxes: {
    ...rows({ "1": 3072.5, "2": 2905, "3": 2688.5 }, (baseline) =>
      amount(line(1187, baseline, LARGE_SIZE)),
    ),
    ...rows({ "4": 3024.5, "5": 2727.5 }, (baseline) =>
      amount(line(2322, baseline, LARGE_SIZE)),
    ),
    // The first row of the detail prints 交際費; 計 is the last row.
    ...entertainmentRow("交際費", 2136),
    ...entertainmentRow("計", 133),
  },
};

const STRAIGHT_LINE: BooksPaperLayout = {
  code: "corporate_16_1",
  pdfUrl: `${NTA_2026}/16(1).pdf`,
  pdfSha256: "230d0672428fefbe54e6956322cea912a8d4a8812395cf567fa020a2fbee7af7",
  readOn: READ_ON,
  forPeriods: NTA_2026_PERIODS,
  boxes: assetSheet({
    columns: FIVE_COLUMNS,
    right: 1078,
    acquired: { rights: [973.5, 1032.5, 1091.5], pitch: 29.5, baseline: 2961 },
    inUse: { rights: [1002.5, 1091.5], pitch: 44, baseline: 2880 },
    life: { right: 1019, baseline: 2822 },
    amounts: {
      "7": 2723,
      "9": 2572,
      "10": 2520,
      "13": 2305,
      "14": 2253,
      "16": 2102,
      "25": 1559,
      "27": 1443,
      "29": 1308,
      "30": 1250,
      "34": 901,
      "35": 843,
      "36": 785,
      "37": 727,
    },
    rates: { "26": 1501 },
  }),
};

const DECLINING_BALANCE: BooksPaperLayout = {
  code: "corporate_16_2",
  pdfUrl: `${NTA_2026}/16(2).pdf`,
  pdfSha256: "730c0d082d994cbbafb26135c77ee43de324b83d426ba9db19b62ef72d834df4",
  readOn: READ_ON,
  forPeriods: NTA_2026_PERIODS,
  boxes: assetSheet({
    columns: [0, 334, 666, 999, 1331],
    right: 1026,
    acquired: { rights: [917.5, 980.5, 1039.5], pitch: 30, baseline: 2980.5 },
    inUse: { rights: [949.5, 1039.5], pitch: 45, baseline: 2895.5 },
    life: { right: 967, baseline: 2844.5 },
    amounts: {
      "7": 2742.5,
      "9": 2640.5,
      "10": 2589.5,
      "13": 2385.5,
      "14": 2334.5,
      "16": 2181.5,
      "18": 2079.5,
      "26": 1620,
      "28": 1517.5,
      "29": 1466.5,
      "31": 1364.5,
      "33": 1228.5,
      "34": 1177.5,
      "38": 837.5,
      "39": 786.5,
      "40": 735.5,
      "41": 684.5,
    },
    rates: { "25": 1671, "27": 1568.5, "30": 1415.5 },
  }),
};

/** 別表十六(六): the deferred assets that go at once, part II (23 to 27). */
const DEFERRED: BooksPaperLayout = {
  code: "corporate_16_6",
  pdfUrl: `${NTA_2026}/16(6).pdf`,
  pdfSha256: "bde055c9896ea02bd7e62724688aa0e436dcc45a457c753e945e5ea25055fd94",
  readOn: READ_ON,
  forPeriods: NTA_2026_PERIODS,
  boxes: byColumn(FIVE_COLUMNS.length, (index) => {
    const right = 1072 + FIVE_COLUMNS[index]!;
    return {
      "23": HAND,
      ...rows({ "24": 383.5, "25": 278.5, "26": 173.5, "27": 68 }, (baseline) =>
        amount(line(right, baseline, LARGE_SIZE)),
      ),
    };
  }),
};

/** 別表十六(七): three blocks of five columns, and the total (8). */
const SMALL_ASSET_COLUMNS = [0, 368, 737, 1105, 1473];
const SMALL_ASSET_BLOCKS = [
  { inUse: 2653, cost: 2535.5, net: 2253.5 },
  { inUse: 1657.5, cost: 1539.5, net: 1257.5 },
  { inUse: 662, cost: 544.5, net: 262.5 },
];

const SMALL_ASSETS: BooksPaperLayout = {
  code: "corporate_16_7",
  pdfUrl: `${NTA_2026}/16(7).pdf`,
  pdfSha256: "9621725713546e40b8e0040362892017b1465c7f7759dde31cb1641fd580b045",
  readOn: READ_ON,
  forPeriods: NTA_2026_PERIODS,
  boxes: {
    ...byColumn(15, (index) => {
      const block = SMALL_ASSET_BLOCKS[Math.floor(index / 5)]!;
      const offset = SMALL_ASSET_COLUMNS[index % 5]!;
      return {
        "1": HAND,
        "3": HAND,
        "4": [
          ...dateCells(
            { rights: [844.5, 932.5], pitch: 44, baseline: block.inUse },
            offset,
            LARGE_SIZE,
          ),
          ...HAND,
        ],
        "5": amount(line(915 + offset, block.cost, LARGE_SIZE)),
        "7": amount(line(915 + offset, block.net, LARGE_SIZE)),
      };
    }),
    "8": amount(line(2384, 118.5, LARGE_SIZE)),
  },
};

/**
 * 別表十六(八): five columns with the dates of a past business year, and a
 * sixth printed 当期分 with no dates, which takes the year of the return.
 */
const THREE_YEAR_COLUMNS = [...FIVE_COLUMNS, 1594];

const THREE_YEAR: BooksPaperLayout = {
  code: "corporate_16_8",
  pdfUrl: `${NTA_2026}/16(8).pdf`,
  pdfSha256: "c1973ba95b1daff63d010c31d89a9557879f3d7f85ac51729811b999763eba03",
  readOn: READ_ON,
  forPeriods: NTA_2026_PERIODS,
  boxes: byColumn(THREE_YEAR_COLUMNS.length, (index) => {
    const offset = THREE_YEAR_COLUMNS[index]!;
    const right = 806 + offset;
    const dates = (baseline: number, firstRun: number) =>
      dateCells(
        { rights: [701.5, 760.5, 819.5], pitch: 29.5, baseline },
        offset,
        LARGE_SIZE,
        firstRun,
      );
    return {
      // The sixth column prints 当期分: its year needs no mark.
      "1": index < 5 ? [...dates(3035, 0), ...dates(2957, 3), ...HAND] : [],
      ...rows(
        { "2": 2820.5, "4": 2430.5, "5": 2235.5, "6": 2040.5, "7": 1845.5 },
        (baseline) => amount(line(right, baseline, LARGE_SIZE)),
      ),
      "3": text(line(right, 2625.5, LARGE_SIZE)),
    };
  }),
};

/**
 * 適用額明細書: one row for each measure. The article (第 条 第 項 第 号)
 * and the 区分番号 are in the hand list; the amount is in 適用額.
 */
const SPECIAL_MEASURES: BooksPaperLayout = {
  code: "corporate_special_measures",
  pdfUrl:
    "https://www.nta.go.jp/law/tsutatsu/kobetsu/hojin/010705/pdf/248-1-1.pdf",
  pdfSha256: "cfeda75c3614092e75f1bad5d7506985c262432ea6f4aed91ba7833812c90150",
  readOn: READ_ON,
  boxes: {
    第42条の3の2第1項第1号: [...amount(line(2341, 2421, LARGE_SIZE)), ...HAND],
    第67条の5第1項: [...amount(line(2341, 2311, LARGE_SIZE)), ...HAND],
  },
};

/**
 * 第六号様式: one cell for each digit, 9 points wide, 14 cells in a row.
 * Some rows print the zeros below their rounding unit (000 or 00) in their
 * last cells: the field skips them, and the digits end in the cell before,
 * at the size and on the baseline of the printed zeros.
 */
const TOKYO_SIZE = 7.5;
const TOKYO_PITCH = 9;
const tokyoCells =
  (right: number) =>
  (baseline: number, zeros = 0): Fields => [
    {
      value: "amount",
      zeros,
      place: cells(
        right - zeros * TOKYO_PITCH,
        baseline,
        TOKYO_PITCH,
        14 - zeros,
        TOKYO_SIZE,
      ),
    },
  ];
/** The inhabitant tax: ① to ㉗. */
const inhabitant = tokyoCells(575.875);
/** The business tax: the columns 課税標準 and 税額, and the left cells of ㊶ to (62). */
const taxBase = tokyoCells(215.875);
const taxAmount = tokyoCells(356.25);
const taxLeft = tokyoCells(190.75);

const TOKYO: BooksPaperLayout = {
  code: "local_tokyo_6",
  pdfUrl: "https://www.tax.metro.tokyo.lg.jp/documents/d/tax/04_6_1a",
  pdfSha256: "2df835ad919ff9c69fbd49af8454ab00b1ac6e1445963d899c9e5d69508821cd",
  readOn: READ_ON,
  boxes: {
    事業年度: dateCells(
      {
        rights: [68.25, 111.5, 154.625, 219.5, 262.625, 305.875],
        pitch: 14.375,
        baseline: 652,
      },
      0,
      12,
    ),
    [circled(1)]: inhabitant(619.625),
    [circled(5)]: inhabitant(556.625, 3),
    [circled(7)]: inhabitant(525.625),
    [circled(13)]: inhabitant(430.625, 2),
    [circled(14)]: inhabitant(414.875, 2),
    [circled(16)]: inhabitant(383.375, 2),
    [circled(17)]: text(cells(557.875, 367.625, TOKYO_PITCH, 2, TOKYO_SIZE)),
    [circled(18)]: inhabitant(350.375, 2),
    [circled(19)]: inhabitant(335.375, 2),
    [circled(20)]: inhabitant(320.375, 2),
    [circled(21)]: inhabitant(304.625, 2),
    [circled(23)]: inhabitant(273.125),
    [circled(24)]: inhabitant(255.125, 3),
    [circled(25)]: inhabitant(239.375),
    [circled(28)]: taxBase(618.25),
    [`${circled(29)}課税標準`]: taxBase(603.875, 3),
    [`${circled(29)}税額`]: taxAmount(602.375, 2),
    [`${circled(30)}課税標準`]: taxBase(588.125, 3),
    [`${circled(30)}税額`]: taxAmount(588.125, 2),
    [`${circled(31)}課税標準`]: taxBase(572.375, 3),
    [`${circled(31)}税額`]: taxAmount(572.375, 2),
    [`${circled(32)}課税標準`]: taxBase(556.625, 3),
    [`${circled(32)}税額`]: taxAmount(556.625, 2),
    [circled(40)]: taxAmount(430.625, 2),
    [circled(43)]: taxLeft(399.125, 2),
    [circled(44)]: taxAmount(399.125, 2),
    [circled(46)]: taxAmount(383.375, 2),
    [circled(47)]: taxLeft(367.625, 2),
    "(53)課税標準": taxBase(304.875, 2),
    "(53)税額": taxAmount(304.875, 2),
    "(55)": taxAmount(273.875, 2),
    "(57)": taxAmount(258.125, 2),
    "(58)": taxLeft(242.375, 2),
    "(60)": taxLeft(227.375, 2),
    "(63)": taxAmount(194.125),
    "(68)": taxAmount(116.375),
    "(69)": taxAmount(100.625),
    "(70)": taxAmount(82.625),
    // 還付請求: the interim taxes that the return gives back.
    [circled(72)]: inhabitant(188.875),
  },
};

export const SCHEDULE_PAPER: readonly BooksPaperLayout[] = [
  ENTERTAINMENT,
  STRAIGHT_LINE,
  DECLINING_BALANCE,
  DEFERRED,
  SMALL_ASSETS,
  THREE_YEAR,
  SPECIAL_MEASURES,
  TOKYO,
];
