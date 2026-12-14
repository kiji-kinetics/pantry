// The places of the boxes of the consumption tax return (Plan 113 phase 7):
// 第一表 and 第二表 of each method, and the schedules 付表1-3, 2-3, 4-3 and
// 5-3, on the blank forms of the tax office. The page
// 「消費税及び地方消費税の申告書・添付書類等」 of the tax office
// (https://www.nta.go.jp/taxes/tetsuzuki/shinsei/shinkoku/shohi/06.htm,
// read on 14 December 2026) holds the forms of a tax period that ends from
// 1 October 2023. It gives 第一表 and 第二表 「令和８年９月30日以前に開始した
// 課税期間用」, which these layouts measure, and a new print 「令和８年10月１日
// 以後に開始する課税期間用」 (with the 3割特例 line), which has no layout yet;
// it gives one print of each schedule for both. See tax-paper.ts for the
// units.
//
// Each number below is a pixel of the page rendered at 300 dpi (`pdftoppm
// -r 300`), from the top left; `amount` turns it into points. Each box of
// these forms is a free field, with no cell for each digit: an amount ends
// at the right of its box, or before the zeros that the form prints, on the
// middle of the box. The forms ask for a minus sign on a refund.
import type {
  BooksPaperField,
  BooksPaperLayout,
  BooksPaperMethod,
} from "./tax-paper.ts";
import { circled } from "./tax-return.ts";

const FORMS = "https://www.nta.go.jp/law/tsutatsu/kobetsu/kansetsu/951225/pdf";
const READ_ON = "2026-12-14";
/** The schedules: one print for each period on the page. */
const SCHEDULE_PERIODS = { endsFrom: "2023-10-01" } as const;
/** 第一表 and 第二表: the print of a period that starts before 1 October 2026. */
const SHEET_PERIODS = {
  endsFrom: "2023-10-01",
  startsBefore: "2026-10-01",
} as const;
/** The pages are A4: 595.22 × 842 points. */
const PAGE_HEIGHT = 842;
const PX = 72 / 300;
/** The size of the digits on 第一表 and 第二表, and on the schedules. */
const SHEET_SIZE = 12;
const SCHEDULE_SIZE = 10;

type Boxes = Record<string, readonly BooksPaperField[]>;
type More = Readonly<{
  page?: number;
  zeros?: number;
  negative?: "minus";
}>;

const points = (value: number) => Math.round(value * 100) / 100;

/** One amount that ends at `right` on the middle of its box: pixels at 300 dpi. */
function amount(
  right: number,
  middle: number,
  size: number,
  more: More = {},
): readonly BooksPaperField[] {
  const { page = 0, ...field } = more;
  return [
    {
      value: "amount",
      place: {
        kind: "line",
        page,
        right: points(right * PX),
        // The digits stand a little above the middle, as the printed zeros do.
        baseline: points(PAGE_HEIGHT - middle * PX - 0.3 * size),
        size,
      },
      ...field,
    },
  ];
}

/**
 * The boxes `<id>A`, `<id>B` and `<id>C` of a row of a schedule: one column
 * for each rate and their sum. `middles` holds the middle of the box in each
 * column, null for a column that the row lacks.
 */
function row(
  id: string,
  middles: readonly [number | null, number | null, number | null],
  rights: readonly [number, number, number],
  more: More = {},
): Boxes {
  const boxes: Boxes = {};
  (["A", "B", "C"] as const).forEach((column, index) => {
    const middle = middles[index];
    if (middle !== null && middle !== undefined)
      boxes[`${id}${column}`] = amount(
        rights[index]!,
        middle,
        SCHEDULE_SIZE,
        more,
      );
  });
  return boxes;
}

/** The box `<id>C` of a row that has only the sum. */
function total(id: string, middle: number, right: number, more: More = {}) {
  return { [`${id}C`]: amount(right, middle, SCHEDULE_SIZE, more) };
}

/** The PDF of a print: its file and its SHA-256. */
type Blank = readonly [file: string, sha256: string];

/** 第一表 and 第二表, with a print for each method. */
function sheet(
  code: string,
  [file, sha256]: Blank,
  boxes: Boxes,
  method: BooksPaperMethod,
): BooksPaperLayout {
  return {
    code,
    method,
    pdfUrl: `${FORMS}/${file}`,
    pdfSha256: sha256,
    readOn: READ_ON,
    forPeriods: SHEET_PERIODS,
    boxes,
  };
}

function schedule(
  code: string,
  [file, sha256]: Blank,
  boxes: Boxes,
): BooksPaperLayout {
  return {
    code,
    pdfUrl: `${FORMS}/${file}`,
    pdfSha256: sha256,
    readOn: READ_ON,
    forPeriods: SCHEDULE_PERIODS,
    boxes,
  };
}

/**
 * 第一表: the same grid in both prints. ③ is 控除過大調整税額 in the print of
 * the standard method and 貸倒回収に係る消費税額 in the simplified one; ⑮ and
 * ⑯ differ in the same way.
 */
function firstSheet(): Boxes {
  const middles = [
    1460, 1534, 1607, 1681, 1754, 1827, 1900, 1974, 2047, 2121, 2194, 2268,
    2341, 2415, 2488, 2562, 2684, 2758, 2831, 2905, 2978, 3052, 3125, 3199,
    3272, 3395,
  ];
  // The form prints 000 after ① and 00 after the amounts in hundreds.
  const hundreds = new Set([9, 10, 11, 12, 14, 18, 20, 21, 22, 23, 25]);
  const boxes: Boxes = {};
  middles.forEach((middle, index) => {
    const number = index + 1;
    boxes[circled(number)] =
      number === 1
        ? amount(1296, middle, SHEET_SIZE, { zeros: 3 })
        : hundreds.has(number)
          ? amount(1330, middle, SHEET_SIZE, { zeros: 2 })
          : amount(1399, middle, SHEET_SIZE, {
              ...(number === 26 ? { negative: "minus" as const } : {}),
            });
  });
  return boxes;
}

/** 第二表: the same grid in both prints. ⑳ to ㉓ take a minus sign on a refund. */
function secondSheet(): Boxes {
  const rows: readonly (readonly [string, number])[] = [
    ["②", 1521],
    ["③", 1594],
    ["④", 1668],
    ["⑤", 1741],
    ["⑥", 1814],
    ["⑦", 1887],
    ["⑧", 1961],
    ["⑨", 2034],
    ["⑩", 2108],
    ["⑪", 2267],
    ["⑫", 2352],
    ["⑬", 2425],
    ["⑭", 2499],
    ["⑮", 2572],
    ["⑯", 2646],
    ["⑰", 2805],
    ["⑱", 2890],
    ["⑲", 2963],
  ];
  const refunds: readonly (readonly [string, number])[] = [
    ["⑳", 3110],
    ["㉑", 3184],
    ["㉒", 3257],
    ["㉓", 3331],
  ];
  return {
    "①": amount(2155, 1349, SHEET_SIZE, { zeros: 3 }),
    ...Object.fromEntries(
      rows.map(([id, middle]) => [id, amount(2231, middle, SHEET_SIZE)]),
    ),
    ...Object.fromEntries(
      refunds.map(([id, middle]) => [
        id,
        amount(2231, middle, SHEET_SIZE, { negative: "minus" }),
      ]),
    ),
  };
}

/** 付表1-3: the columns A, B and C, and the result in C from ⑧ down. */
function scheduleOneThree(): Boxes {
  const rights = [1269, 1794, 2319] as const;
  return {
    ...row("①", [555, 555, 555], [1220, 1745, 2270], { zeros: 3 }),
    ...row("①-1", [719, 719, 719], rights),
    ...row("①-2", [null, 901, 882], rights),
    ...row("②", [1054, 1054, 1054], rights),
    ...row("③", [1218, 1218, 1218], rights),
    ...row("④", [1383, 1383, 1383], rights),
    ...row("⑤", [1524, 1524, 1547], rights),
    ...row("⑤-1", [1688, 1688, 1711], rights),
    ...row("⑤-2", [null, 1875, 1875], rights),
    ...row("⑥", [2016, 2016, 2040], rights),
    ...row("⑦", [2181, 2181, 2204], rights),
    ...total("⑧", 2369, 2319),
    ...total("⑨", 2533, 2287, { zeros: 2 }),
    ...total("⑩", 2736, 2319),
    ...total("⑪", 2929, 2287, { zeros: 2 }),
    ...total("⑫", 3122, 2319),
    ...total("⑬", 3315, 2287, { zeros: 2 }),
  };
}

/** 付表2-3: the ratio of ① to ⑧ in C, the input tax from ⑨ in each column. */
function scheduleTwoThree(): Boxes {
  const rights = [1499, 1873, 2247] as const;
  return {
    ...row("①", [516, 516, 516], rights),
    ...total("②", 599, 2247),
    ...total("③", 688, 2247),
    // ④ and ⑦ have a thick border.
    ...total("④", 805, 2245),
    ...total("⑤", 890, 2247),
    ...total("⑥", 981, 2247),
    ...total("⑦", 1100, 2245),
    // The ratio is a percent with no fraction: its digits go before the
    // printed %.
    "⑧C": [
      {
        value: "digits",
        run: 0,
        place: {
          kind: "line",
          page: 0,
          right: points(2111 * PX),
          baseline: points(PAGE_HEIGHT - 1184 * PX - 0.3 * SCHEDULE_SIZE),
          size: SCHEDULE_SIZE,
        },
      },
    ],
    ...row("⑨", [1277, 1277, 1277], rights),
    ...row("⑩", [1370, 1370, 1370], rights),
    ...row("⑪", [1463, 1463, 1463], rights),
    ...row("⑫", [1556, 1556, 1556], rights),
    ...row("⑬", [null, 1676, 1676], rights),
    ...row("⑭", [null, 1787, 1766], rights),
    ...row("⑮", [1867, 1867, 1867], rights),
    ...row("⑯", [1977, 1977, 1977], rights),
    ...row("⑰", [2092, 2092, 2092], rights),
    ...row("⑱", [2200, 2200, 2200], rights),
    ...row("⑲", [2302, 2302, 2302], rights),
    ...row("⑳", [2395, 2395, 2395], rights),
    ...row("㉑", [2497, 2497, 2497], rights),
    ...row("㉒", [2598, 2598, 2598], rights),
    ...row("㉓", [2699, 2699, 2699], rights),
    ...row("㉔", [2810, 2810, 2810], rights),
    ...row("㉕", [2921, 2921, 2921], rights),
    ...row("㉖", [3051, 3051, 3032], rights),
    ...row("㉗", [3162, 3162, 3143], rights),
    ...row("㉘", [3268, 3268, 3250], rights),
  };
}

/** 付表4-3: as 付表1-3, for the simplified method. */
function scheduleFourThree(): Boxes {
  const rights = [1229, 1747, 2265] as const;
  return {
    ...row("①", [694, 694, 694], [1181, 1700, 2218], { zeros: 3 }),
    ...row("①-1", [878, 878, 878], rights),
    ...row("②", [1073, 1073, 1073], rights),
    ...row("③", [1247, 1247, 1264], rights),
    ...row("④", [1438, 1438, 1455], rights),
    ...row("⑤", [1632, 1632, 1652], rights),
    ...row("⑥", [1801, 1801, 1823], rights),
    ...row("⑦", [1984, 1984, 2007], rights),
    ...total("⑧", 2180, 2265),
    ...total("⑨", 2341, 2234, { zeros: 2 }),
    ...total("⑩", 2526, 2265),
    ...total("⑪", 2714, 2234, { zeros: 2 }),
    ...total("⑫", 2902, 2265),
    ...total("⑬", 3090, 2234, { zeros: 2 }),
  };
}

/**
 * 付表5-3: the first page holds the basis, the rule of one kind of business
 * and the sales and taxes of each kind; the second page the special rules
 * of 75% and the chosen credit.
 */
function scheduleFiveThree(): Boxes {
  const first = [1315, 1765, 2307] as const;
  // From ⑥ to ⑫, the column of the shares of the sales narrows C.
  const kinds = [1315, 1765, 2140] as const;
  const second = [1573, 1948, 2323] as const;
  const page = { page: 1 };
  const kindRows = ["⑦", "⑧", "⑨", "⑩", "⑪", "⑫"].map((id, index) =>
    row(
      id,
      [1655 + 117 * index, 1655 + 117 * index, 1674 + 117 * index],
      kinds,
    ),
  );
  const taxRows = ["⑭", "⑮", "⑯", "⑰", "⑱", "⑲"].map((id, index) =>
    row(
      id,
      [2629 + 117 * index, 2629 + 117 * index, 2629 + 117 * index],
      first,
    ),
  );
  const pairRows = [
    "㉓",
    "㉔",
    "㉕",
    "㉖",
    "㉗",
    "㉘",
    "㉙",
    "㉚",
    "㉛",
    "㉜",
    "㉝",
    "㉞",
    "㉟",
    "㊱",
  ].map((id, index) => {
    const middle = 1376 + 117 * index;
    return row(id, [middle, middle, middle], second, page);
  });
  return {
    ...row("①", [582, 582, 582], first),
    ...row("②", [699, 699, 699], first),
    ...row("③", [816, 816, 816], first),
    ...row("④", [914, 914, 914], first),
    ...row("⑤", [1206, 1206, 1206], first),
    ...row("⑥", [1547, 1547, 1547], kinds),
    ...Object.assign({}, ...kindRows),
    ...row("⑬", [2521, 2521, 2521], first),
    ...Object.assign({}, ...taxRows),
    ...row("⑳", [577, 577, 577], second, page),
    ...row("㉑", [996, 996, 996], second, page),
    ...row("㉒", [1278, 1278, 1278], second, page),
    ...Object.assign({}, ...pairRows),
    ...row("㊲", [3179, 3179, 3179], second, page),
  };
}

export const CONSUMPTION_PAPER: readonly BooksPaperLayout[] = [
  sheet(
    "consumption_1",
    [
      "youshiki_003.pdf",
      "b511f580f2ca618f19342f680ffde4416ad74568ffab8e9ba6b26624e3df81a0",
    ],
    firstSheet(),
    "standard",
  ),
  sheet(
    "consumption_1",
    [
      "youshiki_008.pdf",
      "92c4b9425e1118b279d42dd25930db3061121173180924bdc31370ab0145ac63",
    ],
    firstSheet(),
    "simplified",
  ),
  sheet(
    "consumption_2",
    [
      "youshiki_005.pdf",
      "08c8f8ee83e781b3e8e7a649a3109d5041e256e80fbe02f79755c79f960bd766",
    ],
    secondSheet(),
    "standard",
  ),
  sheet(
    "consumption_2",
    [
      "youshiki_010.pdf",
      "b4e106b17b53e75a065bd5db905907a0ba3c42d54f5f8959ca0f75ac2284acd3",
    ],
    secondSheet(),
    "simplified",
  ),
  schedule(
    "consumption_schedule_1_3",
    [
      "youshiki_024.pdf",
      "07c048e127e8a9d92f01e8adda77f27785e5aa76d576fbfc116288c21affaa20",
    ],
    scheduleOneThree(),
  ),
  schedule(
    "consumption_schedule_2_3",
    [
      "youshiki_026.pdf",
      "e042d265d387ed1c307ac85efc194439862298716b94d9ab5a1edade88080095",
    ],
    scheduleTwoThree(),
  ),
  schedule(
    "consumption_schedule_4_3",
    [
      "youshiki_027.pdf",
      "c95cb1f00aa26d549045ef379b5cd8a69f659e47e66a5a2925841e3f05d9f20b",
    ],
    scheduleFourThree(),
  ),
  schedule(
    "consumption_schedule_5_3",
    [
      "youshiki_028.pdf",
      "97ffba792382e908bb983f586276c956fc7ce120744525fe4aedd04a54c19e09",
    ],
    scheduleFiveThree(),
  ),
];
