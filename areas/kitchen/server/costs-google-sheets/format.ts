import type { CostsGoogleSheetTab, CostsGoogleSheetWorkbook } from "./workbook";

type RgbColor = Readonly<{ red: number; green: number; blue: number }>;

const COLOR_TITLE_BG: RgbColor = hex("#0F172A");
const COLOR_HEADER_BG: RgbColor = hex("#1E293B");
const COLOR_SUBTITLE_BG: RgbColor = hex("#F8FAFC");
const COLOR_INPUT_BG: RgbColor = hex("#EFF6FF");
const COLOR_INPUT_FG: RgbColor = hex("#1D4ED8");
const COLOR_TOTAL_BG: RgbColor = hex("#F1F5F9");
const COLOR_KPI_BG: RgbColor = hex("#F0FDF4");
const COLOR_KPI_FG: RgbColor = hex("#166534");
const COLOR_MUTED_FG: RgbColor = hex("#64748B");
const COLOR_WHITE: RgbColor = hex("#FFFFFF");
const COLOR_SUBHEADER_BG: RgbColor = hex("#F1F5F9");
const COLOR_SUBHEADER_FG: RgbColor = hex("#334155");
const COLOR_BORDER: RgbColor = hex("#CBD5E1");
const COLOR_BORDER_DARK: RgbColor = hex("#334155");

function hex(code: string): RgbColor {
  const clean = code.replace("#", "");
  return {
    red: Number.parseInt(clean.slice(0, 2), 16) / 255,
    green: Number.parseInt(clean.slice(2, 4), 16) / 255,
    blue: Number.parseInt(clean.slice(4, 6), 16) / 255,
  };
}

function gridRange(
  sheetId: number,
  startRowIndex: number,
  endRowIndex: number,
  startColumnIndex: number,
  endColumnIndex: number,
) {
  return {
    sheetId,
    startRowIndex,
    endRowIndex,
    startColumnIndex,
    endColumnIndex,
  };
}

function repeatCell(
  range: ReturnType<typeof gridRange>,
  userEnteredFormat: Record<string, unknown>,
  fields: string,
) {
  return {
    repeatCell: {
      range,
      cell: { userEnteredFormat },
      fields: `userEnteredFormat(${fields})`,
    },
  };
}

function numFmt(
  range: ReturnType<typeof gridRange>,
  type: "CURRENCY" | "PERCENT" | "NUMBER",
  pattern: string,
) {
  return repeatCell(range, { numberFormat: { type, pattern } }, "numberFormat");
}

function inputStyle(range: ReturnType<typeof gridRange>) {
  return repeatCell(
    range,
    {
      backgroundColor: COLOR_INPUT_BG,
      textFormat: { foregroundColor: COLOR_INPUT_FG, bold: false },
    },
    "backgroundColor,textFormat.foregroundColor",
  );
}

function mutedIdStyle(sheetId: number, endRow: number, colIndex = 0) {
  return repeatCell(
    gridRange(sheetId, 4, endRow, colIndex, colIndex + 1),
    { textFormat: { foregroundColor: COLOR_MUTED_FG, fontSize: 9 } },
    "textFormat",
  );
}

function finishTableTab(
  requests: Record<string, unknown>[],
  sheetId: number,
  totalRowIndex: number,
  colCount: number,
): void {
  requests.push(
    repeatCell(
      gridRange(sheetId, totalRowIndex, totalRowIndex + 1, 0, colCount),
      {
        backgroundColor: COLOR_TOTAL_BG,
        textFormat: { bold: true },
        borders: {
          top: { style: "SOLID_MEDIUM", color: COLOR_BORDER_DARK },
        },
      },
      "backgroundColor,textFormat.bold,borders.top",
    ),
  );
  requests.push({
    autoResizeDimensions: {
      dimensions: {
        sheetId,
        dimension: "COLUMNS",
        startIndex: 0,
        endIndex: colCount,
      },
    },
  });
}

function oneOfListValidation(
  range: ReturnType<typeof gridRange>,
  values: readonly string[],
) {
  return {
    setDataValidation: {
      range,
      rule: {
        condition: {
          type: "ONE_OF_LIST",
          values: values.map((userEnteredValue) => ({ userEnteredValue })),
        },
        strict: false,
        showCustomUi: true,
      },
    },
  };
}

/**
 * Builds Google Sheets API v4 `spreadsheets.batchUpdate` requests to style,
 * freeze, format, validate, and size every tab of a Costs & margins workbook.
 */
export function buildCostsGoogleSheetFormatRequests(
  workbook: CostsGoogleSheetWorkbook,
  sheetIdsByTab: Readonly<Record<CostsGoogleSheetTab, number>>,
): readonly Record<string, unknown>[] {
  const requests: Record<string, unknown>[] = [];
  const curFmt = workbook.currencyFormat;
  const pCount = workbook.counts.products;
  const cCount = workbook.counts.categories;
  const sCount = workbook.counts.supplies;
  const bCount = workbook.counts.bomLines;

  // Common banner/header/freeze styling per tab
  for (const tab of workbook.tabs) {
    const sheetId = sheetIdsByTab[tab.title];
    const colCount = tab.rows[3]?.length ?? tab.rows[0]?.length ?? 6;

    // Reset prior cell formatting so re-pushes never leave stale fills or borders
    requests.push({
      repeatCell: {
        range: { sheetId },
        cell: {},
        fields: "userEnteredFormat",
      },
    });

    requests.push({
      updateSheetProperties: {
        properties: {
          sheetId,
          gridProperties: {
            frozenRowCount: tab.frozenRows,
            frozenColumnCount: tab.frozenCols,
          },
        },
        fields:
          "gridProperties.frozenRowCount,gridProperties.frozenColumnCount",
      },
    });

    // Title row (row 0) — styled across all columns without merging over frozen cols
    requests.push(
      repeatCell(
        gridRange(sheetId, 0, 1, 0, colCount),
        {
          backgroundColor: COLOR_TITLE_BG,
          textFormat: {
            foregroundColor: COLOR_WHITE,
            bold: true,
            fontSize: 13,
          },
          verticalAlignment: "MIDDLE",
          wrapStrategy: "OVERFLOW_CELL",
        },
        "backgroundColor,textFormat,verticalAlignment,wrapStrategy",
      ),
    );
    requests.push({
      updateDimensionProperties: {
        range: { sheetId, dimension: "ROWS", startIndex: 0, endIndex: 1 },
        properties: { pixelSize: 34 },
        fields: "pixelSize",
      },
    });

    // Subtitle row (row 1)
    requests.push(
      repeatCell(
        gridRange(sheetId, 1, 2, 0, colCount),
        {
          backgroundColor: COLOR_SUBTITLE_BG,
          textFormat: {
            foregroundColor: COLOR_MUTED_FG,
            italic: true,
            fontSize: 9,
          },
          verticalAlignment: "MIDDLE",
          wrapStrategy: "OVERFLOW_CELL",
        },
        "backgroundColor,textFormat,verticalAlignment,wrapStrategy",
      ),
    );

    // Table header row (row 3)
    requests.push(
      repeatCell(
        gridRange(sheetId, 3, 4, 0, colCount),
        {
          backgroundColor: COLOR_HEADER_BG,
          textFormat: {
            foregroundColor: COLOR_WHITE,
            bold: true,
            fontSize: 10,
          },
          verticalAlignment: "MIDDLE",
          wrapStrategy: "WRAP",
        },
        "backgroundColor,textFormat,verticalAlignment,wrapStrategy",
      ),
    );
    requests.push({
      updateDimensionProperties: {
        range: { sheetId, dimension: "ROWS", startIndex: 3, endIndex: 4 },
        properties: { pixelSize: 32 },
        fields: "pixelSize",
      },
    });
  }

  // 0. Income_Statement (Executive P&L, Category Breakdown & Cash Bridge)
  {
    const id = sheetIdsByTab.Income_Statement;
    const catStartIdx = 33; // 0-indexed row 33 = 1-indexed row 34
    const catEndIdx = catStartIdx + cCount;
    const catTotIdx = catEndIdx;
    const cfHeaderIdx = catTotIdx + 2;

    // Move Income_Statement to tab index 0 so it opens first
    requests.push({
      updateSheetProperties: {
        properties: { sheetId: id, index: 0 },
        fields: "index",
      },
    });
    // Section subheaders: REVENUE (4), COGS (8), OPEX (15), MEMO (24)
    for (const rIdx of [4, 8, 15, 24]) {
      requests.push(
        repeatCell(
          gridRange(id, rIdx, rIdx + 1, 0, 7),
          {
            backgroundColor: COLOR_SUBHEADER_BG,
            textFormat: {
              foregroundColor: COLOR_SUBHEADER_FG,
              bold: true,
              fontSize: 9,
            },
          },
          "backgroundColor,textFormat",
        ),
      );
    }
    // Subtotals: Net Revenue (7), Total COGS (12), Gross Profit (13), Total OpEx (20)
    for (const rIdx of [7, 12, 13, 20]) {
      requests.push(
        repeatCell(
          gridRange(id, rIdx, rIdx + 1, 0, 7),
          {
            backgroundColor: COLOR_TOTAL_BG,
            textFormat: { bold: true },
            borders: { top: { style: "SOLID", color: COLOR_BORDER } },
          },
          "backgroundColor,textFormat.bold,borders.top",
        ),
      );
    }
    // Bottom line: Operating Income (21)
    requests.push(
      repeatCell(
        gridRange(id, 21, 22, 0, 7),
        {
          backgroundColor: COLOR_KPI_BG,
          textFormat: { foregroundColor: COLOR_KPI_FG, bold: true },
          borders: {
            top: { style: "SOLID_MEDIUM", color: COLOR_BORDER_DARK },
            bottom: { style: "DOUBLE", color: COLOR_BORDER_DARK },
          },
        },
        "backgroundColor,textFormat,borders.top,borders.bottom",
      ),
    );
    // Margin rows italic: Gross Margin % (14), Operating Margin % (22)
    for (const rIdx of [14, 22]) {
      requests.push(
        repeatCell(
          gridRange(id, rIdx, rIdx + 1, 0, 7),
          { textFormat: { italic: true, foregroundColor: COLOR_MUTED_FG } },
          "textFormat",
        ),
      );
      requests.push(numFmt(gridRange(id, rIdx, rIdx + 1, 1, 6), "PERCENT", "0.0%"));
    }
    // Currency formatting on P&L rows (rows 5..7, 9..13, 16..21)
    requests.push(numFmt(gridRange(id, 5, 8, 1, 6), "CURRENCY", curFmt));
    requests.push(numFmt(gridRange(id, 9, 14, 1, 6), "CURRENCY", curFmt));
    requests.push(numFmt(gridRange(id, 16, 22, 1, 6), "CURRENCY", curFmt));
    // % of Net Rev column G
    requests.push(numFmt(gridRange(id, 5, 22, 6, 7), "PERCENT", "0.0%"));
    // Unit Economics Memo rows (25..30)
    requests.push(numFmt(gridRange(id, 25, 26, 1, 6), "NUMBER", "#,##0"));
    requests.push(numFmt(gridRange(id, 26, 29, 1, 6), "CURRENCY", curFmt));
    requests.push(numFmt(gridRange(id, 29, 30, 1, 6), "NUMBER", "#,##0"));
    requests.push(numFmt(gridRange(id, 30, 31, 1, 6), "CURRENCY", curFmt));
    requests.push(numFmt(gridRange(id, 30, 31, 6, 7), "PERCENT", "0.0%"));

    // Category Breakdown header (row 32 = 1-indexed 33)
    requests.push(
      repeatCell(
        gridRange(id, 32, 33, 0, 7),
        {
          backgroundColor: COLOR_HEADER_BG,
          textFormat: { foregroundColor: COLOR_WHITE, bold: true, fontSize: 10 },
        },
        "backgroundColor,textFormat",
      ),
    );
    if (cCount > 0) {
      requests.push(numFmt(gridRange(id, catStartIdx, catTotIdx + 1, 1, 2), "NUMBER", "#,##0"));
      requests.push(numFmt(gridRange(id, catStartIdx, catTotIdx + 1, 2, 3), "NUMBER", "#,##0.0"));
      requests.push(numFmt(gridRange(id, catStartIdx, catTotIdx + 1, 3, 6), "CURRENCY", curFmt));
      requests.push(numFmt(gridRange(id, catStartIdx, catTotIdx + 1, 6, 7), "PERCENT", "0.0%"));
    }
    requests.push(
      repeatCell(
        gridRange(id, catTotIdx, catTotIdx + 1, 0, 7),
        {
          backgroundColor: COLOR_TOTAL_BG,
          textFormat: { bold: true },
          borders: { top: { style: "SOLID_MEDIUM", color: COLOR_BORDER_DARK } },
        },
        "backgroundColor,textFormat.bold,borders.top",
      ),
    );

    // 12w Cash Bridge & Supply Spend Breakdown headers
    requests.push(
      repeatCell(
        gridRange(id, cfHeaderIdx, cfHeaderIdx + 1, 0, 7),
        {
          backgroundColor: COLOR_HEADER_BG,
          textFormat: { foregroundColor: COLOR_WHITE, bold: true, fontSize: 10 },
        },
        "backgroundColor,textFormat",
      ),
    );
    requests.push(
      numFmt(gridRange(id, cfHeaderIdx + 1, cfHeaderIdx + 6, 1, 2), "CURRENCY", curFmt),
    );
    requests.push(
      numFmt(gridRange(id, cfHeaderIdx + 1, cfHeaderIdx + 6, 5, 6), "CURRENCY", curFmt),
    );
    requests.push(
      numFmt(gridRange(id, cfHeaderIdx + 1, cfHeaderIdx + 6, 6, 7), "PERCENT", "0.0%"),
    );
    requests.push(
      repeatCell(
        gridRange(id, cfHeaderIdx + 4, cfHeaderIdx + 5, 0, 7),
        {
          backgroundColor: COLOR_KPI_BG,
          textFormat: { foregroundColor: COLOR_KPI_FG, bold: true },
          borders: { top: { style: "SOLID", color: COLOR_BORDER_DARK } },
        },
        "backgroundColor,textFormat,borders.top",
      ),
    );
    // Right-align numeric column headers on P&L, Category Breakdown, and Cash/Supply bridge
    for (const rIdx of [3, 32]) {
      requests.push(
        repeatCell(
          gridRange(id, rIdx, rIdx + 1, 1, 7),
          { horizontalAlignment: "RIGHT" },
          "horizontalAlignment",
        ),
      );
    }
    requests.push(
      repeatCell(
        gridRange(id, cfHeaderIdx, cfHeaderIdx + 1, 1, 2),
        { horizontalAlignment: "RIGHT" },
        "horizontalAlignment",
      ),
    );
    requests.push(
      repeatCell(
        gridRange(id, cfHeaderIdx, cfHeaderIdx + 1, 5, 7),
        { horizontalAlignment: "RIGHT" },
        "horizontalAlignment",
      ),
    );
    const widths = [305, 130, 135, 140, 180, 155, 115];
    widths.forEach((px, col) => {
      requests.push({
        updateDimensionProperties: {
          range: { sheetId: id, dimension: "COLUMNS", startIndex: col, endIndex: col + 1 },
          properties: { pixelSize: px },
          fields: "pixelSize",
        },
      });
    });
  }

  // 1. Assumptions
  {
    const id = sheetIdsByTab.Assumptions;
    // Second section header row (row 14 = 1-indexed row 15) cols A..C
    requests.push(
      repeatCell(
        gridRange(id, 14, 15, 0, 3),
        {
          backgroundColor: COLOR_HEADER_BG,
          textFormat: {
            foregroundColor: COLOR_WHITE,
            bold: true,
            fontSize: 10,
          },
        },
        "backgroundColor,textFormat",
      ),
    );
    // Editable inputs B6:B13 & B16:B22
    requests.push(inputStyle(gridRange(id, 5, 13, 1, 2)));
    requests.push(inputStyle(gridRange(id, 15, 22, 1, 2)));
    // KPI summary highlight F5:F22
    requests.push(
      repeatCell(
        gridRange(id, 4, 22, 5, 6),
        {
          backgroundColor: COLOR_KPI_BG,
          textFormat: { foregroundColor: COLOR_KPI_FG, bold: true },
        },
        "backgroundColor,textFormat",
      ),
    );
    // Number formats on Assumptions inputs
    requests.push(numFmt(gridRange(id, 5, 7, 1, 2), "CURRENCY", curFmt));
    requests.push(numFmt(gridRange(id, 7, 8, 1, 2), "NUMBER", "#,##0"));
    requests.push(numFmt(gridRange(id, 8, 10, 1, 2), "PERCENT", "0.0%"));
    requests.push(numFmt(gridRange(id, 10, 11, 1, 2), "PERCENT", "0.00%"));
    requests.push(numFmt(gridRange(id, 11, 12, 1, 2), "PERCENT", "0.0%"));
    requests.push(numFmt(gridRange(id, 15, 16, 1, 2), "CURRENCY", curFmt));
    requests.push(numFmt(gridRange(id, 18, 19, 1, 2), "PERCENT", "0%"));
    requests.push(numFmt(gridRange(id, 19, 22, 1, 2), "CURRENCY", curFmt));
    // Number formats on Executive KPIs (Col F)
    requests.push(numFmt(gridRange(id, 4, 6, 5, 6), "NUMBER", "#,##0"));
    requests.push(numFmt(gridRange(id, 6, 9, 5, 6), "CURRENCY", curFmt));
    requests.push(numFmt(gridRange(id, 9, 10, 5, 6), "PERCENT", "0.0%"));
    requests.push(numFmt(gridRange(id, 10, 12, 5, 6), "CURRENCY", curFmt));
    requests.push(numFmt(gridRange(id, 12, 13, 5, 6), "PERCENT", "0.0%"));
    requests.push(numFmt(gridRange(id, 13, 14, 5, 6), "NUMBER", "#,##0"));
    requests.push(numFmt(gridRange(id, 14, 17, 5, 6), "CURRENCY", curFmt));
    requests.push(numFmt(gridRange(id, 17, 18, 5, 6), "NUMBER", "#,##0"));
    requests.push(numFmt(gridRange(id, 18, 22, 5, 6), "CURRENCY", curFmt));
    // Validations
    requests.push(
      oneOfListValidation(gridRange(id, 12, 13, 1, 2), ["TRUE", "FALSE"]),
    );
    requests.push(
      oneOfListValidation(gridRange(id, 16, 17, 1, 2), [
        "steady",
        "seasonal_holiday",
        "growth_ramp",
        "winter_dip",
        "custom",
      ]),
    );
    requests.push(
      oneOfListValidation(gridRange(id, 17, 18, 1, 2), [
        "cod",
        "net_15",
        "net_30",
      ]),
    );
    // Column widths
    const widths = [260, 150, 340, 28, 240, 160];
    widths.forEach((px, col) => {
      requests.push({
        updateDimensionProperties: {
          range: {
            sheetId: id,
            dimension: "COLUMNS",
            startIndex: col,
            endIndex: col + 1,
          },
          properties: { pixelSize: px },
          fields: "pixelSize",
        },
      });
    });
  }

  // 2. Menu
  {
    const id = sheetIdsByTab.Menu;
    const endRow = 4 + pCount;
    const totRow = endRow + 1;
    if (pCount > 0) {
      requests.push(mutedIdStyle(id, endRow));
      // Blue inputs: Spoil Override (G=6), Gross Price (I=8), COGS Override (K=10), Waste Override (M=12)
      requests.push(inputStyle(gridRange(id, 4, endRow, 6, 7)));
      requests.push(inputStyle(gridRange(id, 4, endRow, 8, 9)));
      requests.push(inputStyle(gridRange(id, 4, endRow, 10, 11)));
      requests.push(inputStyle(gridRange(id, 4, endRow, 12, 13)));
      requests.push(numFmt(gridRange(id, 4, totRow, 3, 4), "NUMBER", "#,##0"));
      requests.push(
        numFmt(gridRange(id, 4, totRow, 4, 6), "NUMBER", "#,##0.0"),
      );
      requests.push(numFmt(gridRange(id, 4, endRow, 6, 8), "PERCENT", "0.0%"));
      requests.push(
        numFmt(gridRange(id, 4, totRow, 8, 16), "CURRENCY", curFmt),
      );
      requests.push(
        numFmt(gridRange(id, 4, totRow, 16, 17), "PERCENT", "0.0%"),
      );
      requests.push(
        numFmt(gridRange(id, 4, totRow, 17, 19), "CURRENCY", curFmt),
      );
      requests.push(
        numFmt(gridRange(id, 4, totRow, 20, 30), "CURRENCY", curFmt),
      );
    }
    finishTableTab(requests, id, endRow, 30);
  }

  // 3. Weekly
  {
    const id = sheetIdsByTab.Weekly;
    const endRow = 4 + pCount;
    const totRow = endRow + 1;
    if (pCount > 0) {
      requests.push(mutedIdStyle(id, endRow));
      requests.push(inputStyle(gridRange(id, 4, endRow, 2, 9)));
      requests.push(numFmt(gridRange(id, 4, totRow, 2, 10), "NUMBER", "#,##0"));
      requests.push(
        numFmt(gridRange(id, 4, totRow, 10, 11), "NUMBER", "#,##0.0"),
      );
      requests.push(
        numFmt(gridRange(id, 4, totRow, 11, 12), "NUMBER", "#,##0"),
      );
      requests.push(
        numFmt(gridRange(id, 4, totRow, 12, 14), "CURRENCY", curFmt),
      );
    }
    finishTableTab(requests, id, endRow, 14);
  }

  // 4. Supplies
  {
    const id = sheetIdsByTab.Supplies;
    const endRow = 4 + sCount;
    const totRow = endRow + 1;
    if (sCount > 0) {
      requests.push(mutedIdStyle(id, endRow));
      requests.push(inputStyle(gridRange(id, 4, endRow, 5, 8)));
      requests.push(inputStyle(gridRange(id, 4, endRow, 10, 13)));
      requests.push(
        oneOfListValidation(gridRange(id, 4, endRow, 6, 7), [
          "gram",
          "kilogram",
          "milliliter",
          "liter",
          "each",
        ]),
      );
      requests.push(
        numFmt(gridRange(id, 4, endRow, 5, 6), "NUMBER", "#,##0.##"),
      );
      requests.push(numFmt(gridRange(id, 4, endRow, 7, 8), "CURRENCY", curFmt));
      requests.push(
        numFmt(gridRange(id, 4, endRow, 8, 9), "NUMBER", "#,##0.###"),
      );
      requests.push(
        numFmt(gridRange(id, 4, endRow, 9, 10), "NUMBER", "#,##0.000"),
      );
      requests.push(
        numFmt(gridRange(id, 4, endRow, 10, 12), "NUMBER", "#,##0.##"),
      );
      requests.push(
        numFmt(gridRange(id, 4, endRow, 12, 13), "CURRENCY", curFmt),
      );
      requests.push(
        numFmt(gridRange(id, 4, endRow, 13, 15), "NUMBER", "#,##0.0"),
      );
      requests.push(
        numFmt(gridRange(id, 4, endRow, 16, 17), "NUMBER", "#,##0.000"),
      );
      requests.push(
        numFmt(gridRange(id, 4, totRow, 17, 19), "CURRENCY", curFmt),
      );
    }
    finishTableTab(requests, id, endRow, 19);
  }

  // 5. BOM
  {
    const id = sheetIdsByTab.BOM;
    const endRow = 4 + bCount;
    if (bCount > 0) {
      requests.push(mutedIdStyle(id, endRow, 0));
      requests.push(mutedIdStyle(id, endRow, 2));
      requests.push(
        numFmt(gridRange(id, 4, endRow, 6, 7), "NUMBER", "#,##0.##"),
      );
      requests.push(numFmt(gridRange(id, 4, endRow, 8, 9), "NUMBER", "#,##0"));
      requests.push(
        numFmt(gridRange(id, 4, endRow, 9, 10), "NUMBER", "#,##0.###"),
      );
      requests.push(
        numFmt(gridRange(id, 4, endRow, 10, 11), "NUMBER", "#,##0.000"),
      );
      requests.push(
        numFmt(gridRange(id, 4, endRow, 11, 12), "NUMBER", "#,##0.0"),
      );
      requests.push(
        numFmt(gridRange(id, 4, endRow, 12, 13), "CURRENCY", curFmt),
      );
    }
    requests.push({
      autoResizeDimensions: {
        dimensions: {
          sheetId: id,
          dimension: "COLUMNS",
          startIndex: 0,
          endIndex: 13,
        },
      },
    });
  }

  // 6. Forecast_12w (12-Week Income Statement & Cash Flow Statement)
  {
    const id = sheetIdsByTab.Forecast_12w;
    // Editable W1..W12 Demand Index % (row 4 = 1-indexed row 5, cols B..M = 1..13)
    requests.push(inputStyle(gridRange(id, 4, 5, 1, 13)));
    requests.push(numFmt(gridRange(id, 4, 5, 1, 14), "PERCENT", "0%"));
    requests.push(numFmt(gridRange(id, 5, 6, 1, 14), "NUMBER", "#,##0"));
    requests.push(numFmt(gridRange(id, 6, 14, 1, 14), "CURRENCY", curFmt));
    requests.push(numFmt(gridRange(id, 14, 15, 1, 14), "PERCENT", "0.0%"));
    requests.push(numFmt(gridRange(id, 15, 21, 1, 14), "CURRENCY", curFmt));
    requests.push(numFmt(gridRange(id, 21, 22, 1, 14), "PERCENT", "0.0%"));
    requests.push(numFmt(gridRange(id, 6, 21, 14, 15), "PERCENT", "0.0%"));
    // Cash Flow section header (row 23 = 1-indexed row 24)
    requests.push(
      repeatCell(
        gridRange(id, 23, 24, 0, 15),
        {
          backgroundColor: COLOR_HEADER_BG,
          textFormat: {
            foregroundColor: COLOR_WHITE,
            bold: true,
            fontSize: 10,
          },
        },
        "backgroundColor,textFormat",
      ),
    );
    requests.push(numFmt(gridRange(id, 24, 32, 1, 14), "CURRENCY", curFmt));
    // Subtotals: Net Revenue (8), Total COGS (12), Gross Profit (13), Total OpEx (19), Net Op Cash (28), Net Change (30)
    for (const rowIdx of [8, 12, 13, 19, 28, 30]) {
      requests.push(
        repeatCell(
          gridRange(id, rowIdx, rowIdx + 1, 0, 15),
          {
            backgroundColor: COLOR_TOTAL_BG,
            textFormat: { bold: true },
            borders: { top: { style: "SOLID", color: COLOR_BORDER } },
          },
          "backgroundColor,textFormat.bold,borders.top",
        ),
      );
    }
    // Bottom lines: Operating Income (20) & Ending Bank Cash (31)
    for (const rowIdx of [20, 31]) {
      requests.push(
        repeatCell(
          gridRange(id, rowIdx, rowIdx + 1, 0, 15),
          {
            backgroundColor: COLOR_KPI_BG,
            textFormat: { foregroundColor: COLOR_KPI_FG, bold: true },
            borders: {
              top: { style: "SOLID_MEDIUM", color: COLOR_BORDER_DARK },
            },
          },
          "backgroundColor,textFormat,borders.top",
        ),
      );
    }
    // Bold Total column N (index 13)
    requests.push(
      repeatCell(
        gridRange(id, 4, 22, 13, 14),
        { textFormat: { bold: true } },
        "textFormat.bold",
      ),
    );
    requests.push(
      repeatCell(
        gridRange(id, 24, 32, 13, 14),
        { textFormat: { bold: true } },
        "textFormat.bold",
      ),
    );
    requests.push({
      autoResizeDimensions: {
        dimensions: {
          sheetId: id,
          dimension: "COLUMNS",
          startIndex: 0,
          endIndex: 15,
        },
      },
    });
  }

  return requests;
}
