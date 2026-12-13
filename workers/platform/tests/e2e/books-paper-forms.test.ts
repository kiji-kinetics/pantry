// Plan 113 phase 7 (proof 6): the paper route of the returns. The returns are
// those of the worked journeys: the consumption tax of the general and of the
// simplified method (books-consumption-tax.test.ts) and the two business
// years of the company (books-company-return.test.ts). They come from the
// same calculations with the same totals of the books, and give the same
// worked numbers. For each form with a layout, each box of the return has its
// place on the blank form, and the digits on the paper, with the zeros that
// the form prints, read as the amount. The route `…/books/paper/<key>`
// answers the blank PDF of each form from a fake tax office that records each
// call; a second read of a form comes from the cache, and an operator, an
// unknown key and an address in the key get nothing. The journey fills each
// form with the code of the page and writes the PDFs to output/plan-113/paper/.
//
// The fake answers the real blank forms when they are in
// output/plan-113/paper/blank/ (`node scripts/books-paper-preview.mjs
// --blanks`), and a plain page of the same size when they are not; then
// `node scripts/books-paper-preview.mjs` renders the filled forms to PNG.
import { env, exports } from "cloudflare:workers";
import { expect, it, vi } from "vitest";
import { decodeBase64 } from "@kiji-kinetics/std";
import { consumptionReturn } from "@kiji-kinetics/area-books-contract/ui/consumption-tax";
import {
  COMPANY_CARRY_NONE,
  companyReturn,
  type CompanyYearInputs,
} from "@kiji-kinetics/area-books-contract/ui/company-return";
import {
  booksPaperKey,
  booksPaperLayoutOf,
  booksPaperMarks,
  booksPaperPdfUrls,
  type BooksPaperLayout,
} from "@kiji-kinetics/area-books-contract/ui/tax-paper";
import type { BooksReturnView } from "@kiji-kinetics/area-books-contract/ui/tax-return";
import { fillBooksPaper } from "@kiji-kinetics/area-books/ui/features/books/paper-pdf";

import { writeArtifact } from "./bake-support";
import { commerceHeaders } from "./commerce-support";
import { controlBase } from "./device-fleet-support";
import {
  installMemoryFixture,
  joinMember,
  type Member,
  type MemoryFixture,
} from "./memory-support";

type Blank = Readonly<{ url: string; base64: string }>;
const blankFiles = import.meta.glob<Blank>(
  "../../../../output/plan-113/paper/blank/*.json",
  { import: "default" },
);

/** The totals of one rate, as the books of the consumption journey give them. */
function rate(
  totals: Partial<Parameters<typeof consumptionReturn>[0]["reduced"]>,
) {
  return {
    sales: 0,
    salesReturns: 0,
    purchases: 0,
    purchaseReturns: 0,
    transitional: [],
    badDebts: 0,
    ...totals,
  };
}

/** The consumption tax returns of the two worked examples of the tax agency. */
function consumptionReturns() {
  const period = {
    year: "2026-04",
    firstMonth: "2026-04",
    months: 12,
    dueDate: "2027-05-31",
  };
  const general = consumptionReturn({
    ...period,
    method: "standard",
    reduced: rate({
      sales: 203_878_000,
      salesReturns: 4_521_120,
      purchases: 98_628_000,
      purchaseReturns: 6_410_000,
      // With no qualified invoice: 80% to 30 September 2026, then 70%.
      transitional: [
        { creditPercent: 80, purchases: 19_000_000, returns: 1_560_000 },
        { creditPercent: 70, purchases: 2_000_000, returns: 0 },
      ],
    }),
    standard: rate({
      sales: 135_400_000,
      salesReturns: 4_400_005,
      purchases: 72_730_000,
      purchaseReturns: 3_700_000,
      transitional: [
        { creditPercent: 80, purchases: 21_000_000, returns: 3_200_000 },
        { creditPercent: 70, purchases: 2_000_000, returns: 0 },
      ],
      badDebts: 1_230_000,
    }),
    exportSales: 11_000_000,
    nonTaxableSales: 7_000_000,
    interimNational: 5_460_300,
    interimLocal: 1_540_000,
    classes: [],
  });
  // The counter sells goods that the shop bought (the second kind); the
  // other channel is a café (the fourth kind).
  const simplified = consumptionReturn({
    ...period,
    method: "simplified",
    reduced: rate({ sales: 19_192_000, salesReturns: 1_250_000 }),
    standard: rate({
      sales: 7_712_000 + 3_804_000,
      salesReturns: 456_000 + 300_000,
      badDebts: 560_000,
    }),
    exportSales: 1_100_000,
    nonTaxableSales: 0,
    interimNational: 0,
    interimLocal: 0,
    classes: [
      {
        businessClass: 2,
        reduced: { sales: 19_192_000, returns: 1_250_000 },
        standard: { sales: 7_712_000, returns: 456_000 },
      },
      {
        businessClass: 4,
        reduced: { sales: 0, returns: 0 },
        standard: { sales: 3_804_000, returns: 300_000 },
      },
    ],
  });
  return { general, simplified };
}

/**
 * The two business years of the company journey: three months with a loss
 * and the per-capita tax as the provision, then a year with a profit of
 * 10,800,000, a rise of director pay and entertainment above the limit.
 */
function companyReturns() {
  const none = {
    corporate: 0,
    localCorporate: 0,
    defence: 0,
    inhabitant: 0,
    enterprise: 0,
  };
  const company = {
    capital: 10_000_000,
    interim: none,
    withheldIncomeTax: 0,
    depreciationExcess: 0,
    entertainmentDining: 0,
    assets: [],
  } satisfies Partial<CompanyYearInputs>;
  const one = companyReturn(
    {
      ...company,
      year: "2025-07",
      firstMonth: "2026-04",
      lastMonth: "2026-06",
      months: 3,
      revenue: 3_000_000,
      netIncome: -317_500,
      incomeTaxesExpense: 17_500,
      provisionAdded: 17_500,
      provisionPaid: 0,
      provisionOpening: 0,
      provisionClosing: 17_500,
      retainedOpening: 0,
      retainedClosing: -317_500,
      directorPayExcess: 0,
      entertainment: 0,
    },
    COMPANY_CARRY_NONE,
  );
  const two = companyReturn(
    {
      ...company,
      year: "2026-07",
      firstMonth: "2026-07",
      lastMonth: "2027-06",
      months: 12,
      revenue: 34_000_000,
      netIncome: 10_800_000,
      incomeTaxesExpense: 0,
      provisionAdded: 0,
      provisionPaid: 17_500,
      provisionOpening: 17_500,
      provisionClosing: 0,
      retainedOpening: -317_500,
      retainedClosing: 10_482_500,
      directorPayExcess: 200_000,
      entertainment: 8_500_000,
    },
    one.carry,
  );
  return { one, two };
}

function totals(view: BooksReturnView) {
  return Object.fromEntries(
    view.totals.map((each) => [each.code, each.amount]),
  );
}

/**
 * The tax office as the Worker reaches it: it records each call and answers
 * the blank form, the real one when the journey has it.
 */
class FakeTaxOffice {
  readonly calls: string[] = [];
  readonly answers = new Map<string, Uint8Array>();

  constructor(
    private readonly blanks: ReadonlyMap<string, Uint8Array>,
    private readonly layouts: readonly BooksPaperLayout[],
  ) {}

  owns(url: string): boolean {
    return booksPaperPdfUrls().includes(url);
  }

  answer(url: string): Response {
    this.calls.push(url);
    const bytes =
      this.answers.get(url) ??
      this.blanks.get(url) ??
      standIn(this.layouts.filter((layout) => layout.pdfUrl === url));
    this.answers.set(url, bytes);
    return new Response(new Uint8Array(bytes), {
      headers: { "content-type": "application/pdf" },
    });
  }
}

/**
 * A plain PDF with a page for each page of a form whose blank the journey
 * lacks: A4, or the size of the scans of the tax office when a place lies
 * outside A4.
 */
function standIn(layouts: readonly BooksPaperLayout[]): Uint8Array {
  const places = layouts.flatMap((layout) =>
    Object.values(layout.boxes).flatMap((fields) =>
      fields.flatMap((field) => ("place" in field ? [field.place] : [])),
    ),
  );
  const pages = Math.max(0, ...places.map((place) => place.page)) + 1;
  const scan = places.some(
    (place) => place.right > 600 || place.baseline > 850,
  );
  const size = scan ? "2481 3508" : "595.22 842";
  const kids = Array.from({ length: pages }, (_, page) => `${page + 3} 0 R`);
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${pages} /MediaBox [0 0 ${size}] >>`,
    ...kids.map(() => "<< /Type /Page /Parent 2 0 R >>"),
  ];
  let text = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const at = text.length;
    text += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return at;
  });
  const xref = text.length;
  text += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets)
    text += `${String(offset).padStart(10, "0")} 00000 n \n`;
  text += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(text);
}

async function realBlanks(): Promise<ReadonlyMap<string, Uint8Array>> {
  const blanks = new Map<string, Uint8Array>();
  for (const load of Object.values(blankFiles)) {
    const blank = await load();
    const bytes = decodeBase64(blank.base64);
    if (bytes === null)
      throw new Error(`The blank of ${blank.url} is not base64`);
    blanks.set(blank.url, bytes);
  }
  return blanks;
}

function paperBlank(
  fixture: MemoryFixture,
  person: Member,
  key: string,
): Promise<Response> {
  return exports.default.fetch(
    `${controlBase(fixture.organisationId)}/books/paper/${key}`,
    { headers: commerceHeaders(person.session) },
  );
}

it(
  "places every box of each return on the blank form of the tax office, reads each blank once a day through the paper route, and fills each form with the worked numbers",
  { timeout: 300_000 },
  async (): Promise<void> => {
    // 1. The returns of the worked journeys, with their worked totals.
    const { general, simplified } = consumptionReturns();
    const { one, two } = companyReturns();
    expect(totals(general)).toEqual({
      consumption_national: 3_040_800,
      consumption_local: 857_700,
      consumption_total: 3_898_500,
    });
    expect(totals(simplified)).toMatchObject({ consumption_total: 410_500 });
    expect(totals(two.corporate)).toEqual({
      corporate: 1_942_400,
      local_corporate: 200_000,
      defence: 0,
    });
    expect(totals(two.local)).toEqual({
      inhabitant: 205_900,
      enterprise: 789_100,
    });
    const returns: readonly (readonly [string, BooksReturnView])[] = [
      ["consumption-general", general],
      ["consumption-simplified", simplified],
      ["corporate-2025-07", one.corporate],
      ["local-2025-07", one.local],
      ["corporate-2026-07", two.corporate],
      ["local-2026-07", two.local],
    ];

    // 2. Each box of a form with a layout has its place, and its digits
    //    with the printed zeros read as its amount.
    const forms = returns.flatMap(([name, view]) =>
      view.forms.map((form) => ({
        name,
        form,
        layout: booksPaperLayoutOf(view, form),
      })),
    );
    const withoutLayout = [
      ...new Set(
        forms
          .filter((each) => each.layout === undefined)
          .map((each) => each.form.code),
      ),
    ];
    const laid = forms.flatMap(({ name, form, layout }) =>
      layout === undefined ? [] : [{ name, form, layout }],
    );
    expect(laid.length).toBeGreaterThan(0);
    for (const { name, form, layout } of laid) {
      const marks = booksPaperMarks(layout, form);
      expect(marks.missing, `${name} ${form.code}`).toEqual([]);
      for (const box of form.boxes) {
        const field = layout.boxes[box.box]?.find(
          (each) => each.value === "amount",
        );
        if (box.amount === null || field?.value !== "amount") continue;
        const single = booksPaperMarks(layout, { ...form, boxes: [box] });
        if (single.hand.length > 0) continue;
        const drawn = single.marks.flatMap((mark) =>
          mark.kind === "text" ? [mark.text] : [],
        );
        const digits = drawn.join("").replace(/^-/u, "");
        const zeros = field.zeros ?? 0;
        expect(
          Number(`${digits || "0"}${"0".repeat(zeros)}`),
          `${name} ${form.code} ${box.box}`,
        ).toBe(Math.abs(box.amount));
        if (box.amount < 0)
          expect(
            drawn.join("").startsWith("-") ||
              single.marks.some((mark) => mark.kind === "triangle"),
            `${name} ${form.code} ${box.box} is negative`,
          ).toBe(true);
      }
    }

    // 3. The paper route answers the blank of the tax office, and nothing
    //    else, through a fake that records each call.
    const fixture = await installMemoryFixture();
    const admin = fixture.reviewer;
    const operator = await joinMember(
      fixture.organisationId,
      "paper-register",
      "operator",
    );
    const blanks = await realBlanks();
    const office = new FakeTaxOffice(
      blanks,
      laid.map((each) => each.layout),
    );
    const passThrough = globalThis.fetch;
    const network = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation((input, init) => {
        const url = input instanceof Request ? input.url : String(input);
        return office.owns(url)
          ? Promise.resolve(office.answer(url))
          : passThrough(input, init);
      });
    try {
      for (const url of booksPaperPdfUrls()) await caches.default.delete(url);
      const first = laid.find(
        (each) => booksPaperKey(each.layout) === "consumption_1-standard",
      )!;
      const answered = await paperBlank(
        fixture,
        admin,
        "consumption_1-standard",
      );
      expect(answered.status).toBe(200);
      expect(answered.headers.get("content-type")).toBe("application/pdf");
      const bytes = new Uint8Array(await answered.arrayBuffer());
      expect(bytes).toEqual(office.answers.get(first.layout.pdfUrl));
      expect(office.calls).toEqual([first.layout.pdfUrl]);
      // The second read of the day comes from the cache.
      const again = await paperBlank(fixture, admin, "consumption_1-standard");
      expect(new Uint8Array(await again.arrayBuffer())).toEqual(bytes);
      expect(office.calls).toHaveLength(1);
      // An operator, an unknown form and an address in the key get nothing.
      for (const [person, key] of [
        [operator, "consumption_1-standard"],
        [admin, "consumption_9"],
        [admin, encodeURIComponent("https://example.com/form.pdf")],
        [admin, encodeURIComponent("../../years")],
      ] as const)
        expect((await paperBlank(fixture, person, key)).status, key).toBe(404);
      expect(office.calls).toHaveLength(1);

      // 4. The page's fill of each form, on the blank that the route gives;
      //    the fill refuses a mark off its page.
      const filled: unknown[] = [];
      for (const { name, form, layout } of laid) {
        const key = booksPaperKey(layout);
        const blank = await paperBlank(fixture, admin, key);
        expect(blank.status, key).toBe(200);
        const fill = await fillBooksPaper(
          await blank.arrayBuffer(),
          layout,
          form,
        );
        const file = `${name}-${form.code.replaceAll("_", "-")}.pdf`;
        const written = await env.JOURNEY_ARTIFACTS.fetch(
          `http://artifacts/plan-113/paper/${file}`,
          { method: "PUT", body: fill.bytes },
        );
        expect(written.status, file).toBe(200);
        filled.push({
          file,
          key,
          pdfUrl: layout.pdfUrl,
          readOn: layout.readOn,
          boxes: form.boxes.length,
          hand: fill.hand.map((box) => box.box),
        });
      }
      // The Worker asked the tax office once for each blank.
      expect(new Set(office.calls).size).toBe(office.calls.length);
      await writeArtifact("plan-113/paper/books-paper-forms.json", {
        blanks: blanks.size > 0 ? "tax office" : "stand-in pages",
        filled,
        withoutLayout,
        officeCalls: office.calls,
      });
    } finally {
      network.mockRestore();
    }
  },
);
