import type {
  BooksPaperField,
  BooksPaperLayout,
  BooksPaperPlace,
} from "./tax-paper.ts";

const FORMS =
  "https://www.nta.go.jp/taxes/tetsuzuki/shinsei/annai/hojin/shinkoku/itiran2026/pdf";
const READ_ON = "2026-12-14";
const FOR_PERIODS = { endsFrom: "2026-04-01" } as const;

type Fields = Record<string, readonly BooksPaperField[]>;

type Spot = readonly [box: string, right: number, baseline: number];

function line(
  page: number,
  size: number,
  right: number,
  baseline: number,
): BooksPaperPlace {
  return { kind: "line", page, right, baseline, size };
}

function amounts(
  page: number,
  size: number,
  spots: readonly Spot[],
  sign: "drawn" | "printed" = "drawn",
): Fields {
  return Object.fromEntries(
    spots.map(([box, right, baseline]) => {
      const place = line(page, size, right, baseline);
      const field: BooksPaperField =
        sign === "drawn"
          ? { value: "amount", place }
          : { value: "amount", place, negative: "printed" };
      return [box, [field]];
    }),
  );
}

function yearDigits(
  page: number,
  size: number,
  pitch: number,
  baselines: readonly [first: number, last: number],
  centres: readonly [year: number, month: number, day: number],
): BooksPaperField[] {
  return baselines.flatMap((baseline, end) =>
    centres.map((centre, index) => ({
      value: "digits" as const,
      run: end * 3 + index,
      place: {
        kind: "cells" as const,
        page,
        right: centre + pitch,
        baseline,
        pitch,
        count: 2,
        size,
      },
    })),
  );
}

function headYear(
  page: number,
  baselines: readonly [first: number, last: number],
  centres: readonly [year: number, month: number, day: number],
): BooksPaperField[] {
  return yearDigits(page, 28, 15.6, baselines, centres);
}

const CORPORATE_1: BooksPaperLayout = {
  code: "corporate_1",
  pdfUrl: `${FORMS}/01-01-a.pdf`,
  pdfSha256: "f72212f6ea52b81566a81cc5af510897e38d5a45002d26ff539aaef7ad3b8b63",
  readOn: READ_ON,
  forPeriods: FOR_PERIODS,
  boxes: {
    事業年度: [
      ...yearDigits(0, 41.4, 23, [2357, 2259], [445.5, 625.5, 789.5]),
      ...headYear(1, [3248, 3210], [1593.5, 1665.5, 1737]),
      ...headYear(2, [3207, 3168], [1427.5, 1496.5, 1566]),
    ],
    ...amounts(0, 41.4, [
      ["1", 1181, 2157],
      ["2", 1181, 2086],
      ["9", 1181, 1510],
      ["12", 1181, 1290],
      ["13", 1181, 1219],
      ["14", 1181, 1151],
      ["15", 1181, 1084],
      ["28", 1181, 1006],
      ["30", 1181, 858],
      ["31", 1181, 778],
      ["34", 1181, 556],
      ["38", 1181, 259],
      ["39", 1181, 188],
      ["40", 1181, 118],
      ["42", 2412, 933],
      ["43", 2412, 817],
      ["16", 2412, 2157],
      ["18", 2412, 2016],
      ["19", 2412, 1945],
      ["20", 2412, 1872],
      ["21", 2412, 1799],
      ["22", 2412, 1728],
      ["24", 2412, 1486],
      ["26", 2412, 1184],
      ["27", 2412, 1093],
    ]),
    ...amounts(1, 41.4, [
      ["45", 1240.5, 3081],
      ["47", 1240.5, 2854],
      ["49", 1240.5, 2594],
      ["50", 1240.5, 2486],
      ["53", 1240.5, 2136],
      ["57", 1240.5, 1648],
      ["58", 1240.5, 1543],
      ["59", 1240.5, 1438],
      ["61", 2387.5, 2976],
      ["62", 2387.5, 2820],
      ["67", 2387.5, 2208],
      ["68", 2387.5, 2049],
    ]),
    ...amounts(2, 30.6, [
      ["74", 1238.5, 2940],
      ["76", 1238.5, 2590],
      ["80", 1238.5, 2327],
      ["77", 2300, 2940],
      ["79", 2300, 2590],
      ["82", 2300, 2327],
    ]),
  },
};

const CORPORATE_4: BooksPaperLayout = {
  code: "corporate_4",
  pdfUrl: `${FORMS}/04-k.pdf`,
  pdfSha256: "86eaee4558de5c6c0ef06ad98e7d74ddd504ab7c4bd771c1a0c5dcb1c94fb9aa",
  readOn: READ_ON,
  forPeriods: FOR_PERIODS,
  boxes: {
    事業年度: headYear(0, [3401, 3367], [1495, 1587.5, 1680]),
    ...amounts(0, 36, [
      ["1①", 1439, 3180],
      ["1②", 1868, 3180],
      ["2①", 1439, 3097],
      ["3①", 1439, 3042],
      ["4①", 1439, 2987],
      ["6①", 1439, 2877],
      ["7①", 1439, 2822],
      ["8①", 1439, 2767],
      ["11①", 1439, 2356],
      ["13①", 1439, 2219],
      ["18①", 1439, 1944],
      ["19①", 1439, 1889],
      ["22①", 1439, 1531],
      ["23①", 1439, 1422],
      ["26①", 1439, 1203],
      ["29①", 1439, 1066],
      ["34①", 1439, 819],
      ["39①", 1439, 600],
      ["43①", 1439, 381],
      ["45①", 1439, 217],
      ["52①", 1439, 53],
    ]),
    ...amounts(0, 36, [["44①", 1439, 299]], "printed"),
  },
};

const CORPORATE_5_1: BooksPaperLayout = {
  code: "corporate_5_1",
  pdfUrl: `${FORMS}/05(01).pdf`,
  pdfSha256: "7f96a954dafbf1b2a372fded679dde7247ce05f2856ac35e1177ef14f9d3620b",
  readOn: READ_ON,
  forPeriods: FOR_PERIODS,
  boxes: {
    事業年度: headYear(0, [3299, 3265], [1449.5, 1532.5, 1616]),
    ...amounts(0, 36, [
      ["25①", 1222, 1141],
      ["25②", 1609, 1141],
      ["25③", 2003, 1125],
      ["25④", 2373, 1125],
      ["26①", 1222, 1065],
      ["26②", 1609, 1065],
      ["26③", 2003, 1065],
      ["26④", 2373, 1065],
      ["31①", 1222, 543],
      ["31④", 2373, 543],
      ["32①", 1222, 265],
      ["32④", 2373, 265],
      ["36①", 1222, 33],
      ["36④", 2373, 33],
    ]),
    ...amounts(
      0,
      36,
      [
        ["27①", 1222, 978],
        ["27②", 1609, 978],
        ["27③中間", 2003, 1007],
        ["27③確定", 2003, 949],
        ["27④", 2373, 978],
        ["29①", 1222, 746],
        ["29②", 1609, 746],
        ["29③中間", 2003, 775],
        ["29③確定", 2003, 717],
        ["29④", 2373, 746],
      ],
      "printed",
    ),
  },
};

const CORPORATE_5_2: BooksPaperLayout = {
  code: "corporate_5_2",
  pdfUrl: `${FORMS}/05(02).pdf`,
  pdfSha256: "f4d58b753fd91d945b82bcf6fa5bf7798ffc1bceccf099cdc07c6a2992552f60",
  readOn: READ_ON,
  forPeriods: FOR_PERIODS,
  boxes: {
    事業年度: headYear(0, [3385, 3351], [1388, 1476.5, 1565]),
    ...amounts(0, 36, [
      ["1①", 951, 3063],
      ["1③", 1483, 3063],
      ["1⑥", 2339, 3063],
      ["3②", 1217, 2891],
      ["3⑤", 2044, 2891],
      ["4②", 1217, 2829],
      ["4⑥", 2339, 2829],
      ["5①", 951, 2767],
      ["5②", 1217, 2767],
      ["5③", 1483, 2767],
      ["5⑤", 2044, 2767],
      ["5⑥", 2339, 2767],
      ["6①", 951, 2681],
      ["6③", 1483, 2681],
      ["6⑥", 2339, 2681],
      ["8②", 1217, 2509],
      ["8⑤", 2044, 2509],
      ["9②", 1217, 2447],
      ["9⑥", 2339, 2447],
      ["10①", 951, 2385],
      ["10②", 1217, 2385],
      ["10③", 1483, 2385],
      ["10⑤", 2044, 2385],
      ["10⑥", 2339, 2385],
      ["16②", 1217, 1917],
      ["16③", 1483, 1917],
      ["16⑥", 2339, 1917],
      ["18②", 1217, 1744],
      ["18⑤", 2044, 1744],
      ["19②", 1217, 1682],
      ["19③", 1483, 1682],
      ["19⑤", 2044, 1682],
      ["19⑥", 2339, 1682],
      ["30", 1217, 937],
      ["31", 1217, 875],
      ["33", 1217, 751],
      ["34", 1217, 689],
      ["35", 1217, 627],
      ["38", 2339, 813],
      ["40", 2339, 689],
      ["41", 2339, 627],
    ]),
  },
};

function lossRows(): Fields {
  const rows: Fields = {};
  for (let n = 1; n <= 9; n += 1) {
    const down = 110 * (n - 1);
    rows[`事業年度-${n}`] = yearDigits(
      0,
      36,
      20,
      [2771.4 - down, 2716.4 - down],
      [295, 383.5, 472],
    );
    Object.assign(
      rows,
      amounts(0, 41.4, [
        [`3-${n}`, 1483, 2742 - down],
        [`4-${n}`, 1926, 2742 - down],
        [`5-${n}`, 2368, 2742 - down],
      ]),
    );
  }
  for (const box of ["事業年度-10", "3-10", "4-10", "5-10"])
    rows[box] = [{ value: "hand" }];
  return rows;
}

const CORPORATE_7_1: BooksPaperLayout = {
  code: "corporate_7_1",
  pdfUrl: `${FORMS}/07(01).pdf`,
  pdfSha256: "350a72884421d284e2e4134b033fe6c3a295f968a0d1d4bba6d84d90a7901679",
  readOn: READ_ON,
  forPeriods: FOR_PERIODS,
  boxes: {
    事業年度: headYear(0, [3298, 3247], [1552.5, 1623.5, 1695]),
    ...lossRows(),
    ...amounts(0, 41.4, [
      ["1", 1365, 3130],
      ["2", 2368, 3130],
      ["3-計", 1483, 1763],
      ["4-計", 1926, 1763],
      ["5-計", 2368, 1763],
      ["当期分-欠損金額", 1483, 1675],
      ["当期分-青色欠損金額", 1483, 1588],
      ["5-当期分", 2368, 1588],
      ["5-合計", 2368, 1385],
    ]),
  },
};

export const CORPORATE_PAPER: readonly BooksPaperLayout[] = [
  CORPORATE_1,
  CORPORATE_4,
  CORPORATE_5_1,
  CORPORATE_5_2,
  CORPORATE_7_1,
];
