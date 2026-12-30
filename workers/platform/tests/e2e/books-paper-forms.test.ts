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
  booksPaperBlanks,
  booksPaperKey,
  booksPaperLayoutOf,
  booksPaperMarks,
  type BooksPaperLayout,
  type BooksPaperPeriod,
} from "@kiji-kinetics/area-books-contract/ui/tax-paper";
import type {
  BooksReturnBox,
  BooksReturnForm,
  BooksReturnView,
} from "@kiji-kinetics/area-books-contract/ui/tax-return";
import {
  fillBooksPaper,
  reopenBooksPaper,
} from "@kiji-kinetics/area-books/ui/features/books/paper-pdf";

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

const PERIODS = {
  consumption: { firstDay: "2026-04-01", lastDay: "2027-03-31" },
  one: { firstDay: "2026-04-01", lastDay: "2026-06-30" },
  two: { firstDay: "2026-07-01", lastDay: "2027-06-30" },
} as const satisfies Record<string, BooksPaperPeriod>;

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

function withBoxes(
  form: BooksReturnForm,
  values: Readonly<Record<string, Partial<BooksReturnBox>>>,
): BooksReturnForm {
  for (const box of Object.keys(values))
    expect(
      form.boxes.some((each) => each.box === box),
      `${form.code} ${box}`,
    ).toBe(true);
  return {
    ...form,
    boxes: form.boxes.map((each) => ({ ...each, ...values[each.box] })),
  };
}

function boxMarks(
  layout: BooksPaperLayout,
  form: BooksReturnForm,
  box: string,
) {
  const one = form.boxes.find((each) => each.box === box)!;
  const marks = booksPaperMarks(layout, { ...form, boxes: [one] });
  return {
    text: marks.marks.flatMap((mark) =>
      mark.kind === "text" ? [mark.text] : [],
    ),
    triangles: marks.marks.filter((mark) => mark.kind === "triangle").length,
    hand: marks.hand.map((each) => each.box),
  };
}

function latin1(bytes: Uint8Array): string {
  let text = "";
  for (let at = 0; at < bytes.length; at += 0x8000)
    text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return text;
}

function checkCrossReferences(bytes: Uint8Array, name: string): number {
  const text = latin1(bytes);
  const tail = /startxref\s+(\d+)\s+%%EOF\s*$/u.exec(text);
  expect(tail, `${name} ends with startxref`).not.toBeNull();
  const at = Number(tail![1]);
  expect(text.startsWith("xref", at), `${name} startxref ${at}`).toBe(true);
  const trailer = text.indexOf("trailer", at);
  const lines = text
    .slice(at + "xref".length, trailer)
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line !== "");
  let number = 0;
  let inUse = 0;
  for (const line of lines) {
    const section = /^(\d+) (\d+)$/u.exec(line);
    if (section !== null) {
      number = Number(section[1]);
      continue;
    }
    const entry = /^(\d{10}) (\d{5}) ([nf])$/u.exec(line);
    expect(entry, `${name} xref line "${line}"`).not.toBeNull();
    if (entry![3] === "n") {
      const offset = Number(entry![1]);
      const header = `${number} ${Number(entry![2])} obj`;
      expect(
        text.startsWith(header, offset),
        `${name} object ${number} at ${offset}`,
      ).toBe(true);
      inUse += 1;
    }
    number += 1;
  }
  const size = /\/Size\s+(\d+)/u.exec(text.slice(trailer));
  expect(Number(size?.[1]), `${name} /Size`).toBe(number);
  return inUse;
}

class FakeTaxOffice {
  readonly calls: string[] = [];
  private readonly prints = new Map<string, Uint8Array>();

  constructor(
    blanks: ReadonlyMap<string, Uint8Array>,
    layouts: readonly BooksPaperLayout[],
  ) {
    for (const { url } of booksPaperBlanks())
      this.prints.set(
        url,
        blanks.get(url) ??
          standIn(layouts.filter((layout) => layout.pdfUrl === url)),
      );
  }

  owns(url: string): boolean {
    return this.prints.has(url);
  }

  print(url: string): Uint8Array {
    return this.prints.get(url)!;
  }

  replace(url: string, bytes: Uint8Array): void {
    this.prints.set(url, bytes);
  }

  answer(url: string): Response {
    this.calls.push(url);
    return new Response(new Uint8Array(this.print(url)), {
      headers: { "content-type": "application/pdf" },
    });
  }
}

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
  "places every box of each return on the blank form of its tax period, draws no part of a value, refuses a changed blank, and fills each form into a PDF that opens",
  { timeout: 300_000 },
  async (): Promise<void> => {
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
    const returns: readonly (readonly [
      string,
      BooksReturnView,
      BooksPaperPeriod,
    ])[] = [
      ["consumption-general", general, PERIODS.consumption],
      ["consumption-simplified", simplified, PERIODS.consumption],
      ["corporate-2025-07", one.corporate, PERIODS.one],
      ["local-2025-07", one.local, PERIODS.one],
      ["corporate-2026-07", two.corporate, PERIODS.two],
      ["local-2026-07", two.local, PERIODS.two],
    ];

    const forms = returns.flatMap(([name, view, period]) =>
      view.forms.map((form) => ({
        name,
        form,
        layout: booksPaperLayoutOf(view, form, period),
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
        const single = boxMarks(layout, form, box.box);
        if (single.hand.length > 0) continue;
        const digits = single.text.join("").replace(/^-/u, "");
        const zeros = field.zeros ?? 0;
        expect(
          Number(`${digits || "0"}${"0".repeat(zeros)}`),
          `${name} ${form.code} ${box.box}`,
        ).toBe(Math.abs(box.amount));
        if (box.amount < 0)
          expect(
            field.negative === "printed" ||
              single.text.join("").startsWith("-") ||
              single.triangles > 0,
            `${name} ${form.code} ${box.box} is negative`,
          ).toBe(true);
      }
    }

    const keysFor = (view: BooksReturnView, period: BooksPaperPeriod) =>
      Object.fromEntries(
        view.forms.map((form) => {
          const layout = booksPaperLayoutOf(view, form, period);
          return [form.code, layout && booksPaperKey(layout)];
        }),
      );
    const periods = {
      straddling: keysFor(general, PERIODS.consumption),
      fromOctober2026: keysFor(general, {
        firstDay: "2026-10-01",
        lastDay: "2027-09-30",
      }),
      endedSeptember2023: keysFor(general, {
        firstDay: "2022-10-01",
        lastDay: "2023-09-30",
      }),
      corporateEndedMarch2026: keysFor(two.corporate, {
        firstDay: "2025-04-01",
        lastDay: "2026-03-31",
      }),
      tokyoEndedMarch2026: keysFor(two.local, {
        firstDay: "2025-04-01",
        lastDay: "2026-03-31",
      }),
    };
    expect(periods.straddling).toMatchObject({
      consumption_1: "consumption_1-standard",
      consumption_2: "consumption_2-standard",
      consumption_schedule_1_3: "consumption_schedule_1_3",
    });
    expect(periods.fromOctober2026).toMatchObject({
      consumption_1: undefined,
      consumption_2: undefined,
      consumption_schedule_1_3: "consumption_schedule_1_3",
      consumption_schedule_2_3: "consumption_schedule_2_3",
    });
    const laidCodes = (keys: Readonly<Record<string, string | undefined>>) =>
      Object.entries(keys).flatMap(([code, key]) =>
        key === undefined ? [] : [code],
      );
    expect(laidCodes(periods.endedSeptember2023)).toEqual([]);
    expect(laidCodes(periods.corporateEndedMarch2026)).toEqual([
      "corporate_special_measures",
    ]);
    expect(laidCodes(periods.tokyoEndedMarch2026)).toEqual(["local_tokyo_6"]);

    const tokyo = laid.find(
      (each) =>
        each.name === "local-2026-07" && each.form.code === "local_tokyo_6",
    )!;
    const tokyoLong = withBoxes(tokyo.form, {
      "⑬": { amount: 1_234_567_890_123_400 },
      "(63)": { amount: -12_345_678_901_234 },
      "①": { amount: 99_999_999_999_999 },
      事業年度: { text: "令和8年7月1日～令和9年6月30日（第2期）" },
    });
    const refused = {
      "⑬": boxMarks(tokyo.layout, tokyoLong, "⑬"),
      "(63)": boxMarks(tokyo.layout, tokyoLong, "(63)"),
      事業年度: boxMarks(tokyo.layout, tokyoLong, "事業年度"),
    };
    for (const [box, marks] of Object.entries(refused))
      expect(marks, box).toEqual({ text: [], triangles: 0, hand: [box] });
    expect(boxMarks(tokyo.layout, tokyoLong, "①")).toEqual({
      text: [..."99999999999999"],
      triangles: 0,
      hand: [],
    });

    const fiveOne = laid.find(
      (each) =>
        each.name === "corporate-2026-07" && each.form.code === "corporate_5_1",
    )!;
    const unpaid = fiveOne.form.boxes.find((each) => each.box === "27④")!;
    expect(unpaid.amount).toBe(-(1_942_400 + 200_000));
    const fiveOneRefund = withBoxes(fiveOne.form, {
      "27③確定": { amount: 120_000 },
    });
    expect(boxMarks(fiveOne.layout, fiveOneRefund, "27③確定")).toEqual({
      text: [],
      triangles: 0,
      hand: ["27③確定"],
    });
    expect(boxMarks(fiveOne.layout, fiveOneRefund, "27④")).toEqual({
      text: ["2142400"],
      triangles: 0,
      hand: [],
    });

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
    const changedAnswer = async (response: Response, form: string) => {
      expect(response.status, form).toBe(502);
      expect(await response.json()).toEqual({
        ok: false,
        error: "books_paper_changed",
        form,
      });
    };
    try {
      for (const { url } of booksPaperBlanks())
        await caches.default.delete(url);
      const first = laid.find(
        (each) => booksPaperKey(each.layout) === "consumption_1-standard",
      )!;
      const firstUrl = first.layout.pdfUrl;
      const answered = await paperBlank(
        fixture,
        admin,
        "consumption_1-standard",
      );
      expect(office.calls).toEqual([firstUrl]);
      if (blanks.has(firstUrl)) {
        expect(answered.status).toBe(200);
        expect(answered.headers.get("content-type")).toBe("application/pdf");
        const bytes = new Uint8Array(await answered.arrayBuffer());
        expect(bytes).toEqual(office.print(firstUrl));
        const again = await paperBlank(
          fixture,
          admin,
          "consumption_1-standard",
        );
        expect(new Uint8Array(await again.arrayBuffer())).toEqual(bytes);
        expect(office.calls).toHaveLength(1);
      } else {
        await changedAnswer(answered, "consumption_1");
      }
      const calls = office.calls.length;
      for (const [person, key] of [
        [operator, "consumption_1-standard"],
        [admin, "consumption_9"],
        [admin, encodeURIComponent("https://example.com/form.pdf")],
        [admin, encodeURIComponent("../../years")],
      ] as const)
        expect((await paperBlank(fixture, person, key)).status, key).toBe(404);
      expect(office.calls).toHaveLength(calls);

      const fiveOneUrl = fiveOne.layout.pdfUrl;
      const measuredFiveOne = office.print(fiveOneUrl);
      const newPrint = new Uint8Array([
        ...measuredFiveOne,
        ...new TextEncoder().encode("%a new print\n"),
      ]);
      office.replace(fiveOneUrl, newPrint);
      for (let read = 1; read <= 2; read += 1) {
        await changedAnswer(
          await paperBlank(fixture, admin, "corporate_5_1"),
          "corporate_5_1",
        );
        expect(office.calls.filter((url) => url === fiveOneUrl)).toHaveLength(
          read,
        );
      }
      expect(await caches.default.match(fiveOneUrl)).toBeUndefined();
      office.replace(fiveOneUrl, measuredFiveOne);
      await caches.default.put(
        fiveOneUrl,
        new Response(newPrint, {
          headers: { "cache-control": "public, max-age=86400" },
        }),
      );
      const fromOffice = await paperBlank(fixture, admin, "corporate_5_1");
      expect(office.calls.filter((url) => url === fiveOneUrl)).toHaveLength(3);
      if (blanks.has(fiveOneUrl)) {
        expect(fromOffice.status).toBe(200);
        expect(new Uint8Array(await fromOffice.arrayBuffer())).toEqual(
          measuredFiveOne,
        );
      } else await changedAnswer(fromOffice, "corporate_5_1");

      const toFill = [
        ...laid,
        { ...tokyo, name: "too-long", form: tokyoLong },
        { ...fiveOne, name: "refund", form: fiveOneRefund },
      ];
      const fillCalls = office.calls.length;
      const filled: unknown[] = [];
      const handOf: Record<string, string[]> = {};
      for (const { name, form, layout } of toFill) {
        const key = booksPaperKey(layout);
        const real = blanks.has(layout.pdfUrl);
        const route = await paperBlank(fixture, admin, key);
        let blank: Uint8Array;
        if (real) {
          expect(route.status, key).toBe(200);
          blank = new Uint8Array(await route.arrayBuffer());
        } else {
          await changedAnswer(route, layout.code);
          blank = office.print(layout.pdfUrl);
        }
        const fill = await fillBooksPaper(blank, layout, form);
        const file = `${name}-${form.code.replaceAll("_", "-")}.pdf`;
        const marks = booksPaperMarks(layout, form);
        expect(
          fill.hand.map((box) => box.box),
          file,
        ).toEqual(marks.hand.map((box) => box.box));
        const reopened = await reopenBooksPaper(fill.bytes);
        expect(reopened.encrypted, file).toBe(
          latin1(blank).includes("/Encrypt"),
        );
        const objects = checkCrossReferences(fill.bytes, file);
        handOf[name] = fill.hand.map((box) => box.box);
        const written = await env.JOURNEY_ARTIFACTS.fetch(
          `http://artifacts/plan-113/paper/${file}`,
          { method: "PUT", body: fill.bytes },
        );
        expect(written.status, file).toBe(200);
        filled.push({
          file,
          key,
          pdfUrl: layout.pdfUrl,
          pdfSha256: layout.pdfSha256,
          blank: real ? "tax office" : "stand-in page",
          readOn: layout.readOn,
          boxes: form.boxes.length,
          hand: fill.hand.map((box) => box.box),
          drawn: marks.marks.flatMap((mark) =>
            mark.kind === "text" ? [mark.text] : [],
          ),
          pages: reopened.pages,
          encrypted: reopened.encrypted,
          objects,
        });
      }
      expect(handOf["too-long"]).toEqual(
        expect.arrayContaining(["事業年度", "⑬", "(63)"]),
      );
      expect(handOf["too-long"]).not.toContain("①");
      expect(handOf.refund).toEqual(["27③確定"]);
      const newCalls = office.calls
        .slice(fillCalls)
        .filter((url) => blanks.has(url));
      expect(new Set(newCalls).size).toBe(newCalls.length);
      await writeArtifact("plan-113/paper/books-paper-forms.json", {
        blanks: blanks.size > 0 ? "tax office" : "stand-in pages",
        filled,
        withoutLayout,
        periods,
        refused: { ...refused, "27③確定": "hand" },
        officeCalls: office.calls,
      });
    } finally {
      network.mockRestore();
    }
  },
);
