// The shop of the 100 change requests (Plan 200, section 9.4), with no model.
// The live journey `chat-change-requests-live` costs money, and a request can
// only be right when the shop holds what it names. This journey opens the
// same shop and proves that: each tool of a request is a tool of today, the
// menu draft has the items that the requests rename, describe and remove, the
// shop has the board that a request deletes, and the steps that the requests
// of 31 December 2026 added work in this shop as a person makes them on the
// page: a product goes off sale, a person joins the roster, a sale at the
// counter is paid in cash, a board is made and one is deleted. The requests
// stay 100, half in English and half in Japanese.
import { expect, it } from "vitest";

import { writeArtifact } from "./bake-support";
import { readMenuDraftAs } from "./cafe-menu-journey-support";
import { openChangeShop } from "./change-requests/trade-shop";
import { BOARD, DRAFT_ITEMS } from "./change-requests/trade";
import { controlBase } from "./device-fleet-support";
import { installMemoryFixture } from "./memory-support";
import { operate } from "./operation-support";
import { readOnPage } from "./read-journey-support";
import { TOOLS } from "../../src/agent-tools/registry";

const JAPANESE = /[\u3040-\u30ff\u4e00-\u9fff]/u;

it(
  "holds each record that the 100 change requests name, and makes the changes of the newest requests as a person does on the page",
  { timeout: 420_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, organisationId } = fixture;
    const { requests, boardId } = await openChangeShop(fixture);
    const all = Object.entries(requests).flatMap(([group, list]) =>
      list.map((request, index) => ({
        id: `${group}.${String(index + 1)}`,
        ...request,
      })),
    );

    // 1. 100 requests, half in Japanese. Each tool of a request is a tool of
    //    today.
    expect(all).toHaveLength(100);
    expect(all.filter(({ text }) => JAPANESE.test(text))).toHaveLength(50);
    const names = new Set(TOOLS.map((tool) => String(tool.name)));
    const tools = [
      ...new Set(
        all.flatMap(({ expected }) =>
          expected.kind === "change" ? expected.tools : [],
        ),
      ),
    ];
    expect(tools.filter((tool) => !names.has(tool))).toEqual([]);

    // 2. The menu draft has the items of the four draft requests.
    const base = controlBase(organisationId);
    const draft = (await readMenuDraftAs(base, owner.session)).draft;
    const item = (name: string) => {
      const found = draft.items.find((each) => each.displayName === name);
      if (found === undefined) throw new Error(`No ${name} in the draft`);
      return found;
    };
    for (const [productId, name] of DRAFT_ITEMS)
      expect(item(name)).toMatchObject({ productId });
    const products = await readOnPage(owner, "inventory.read", {
      show: "products",
      search: null,
    });
    const sold = JSON.stringify(products.body);
    for (const [productId] of DRAFT_ITEMS) expect(sold).toContain(productId);

    // 3. The steps of the newest requests, as the owner makes them on a page.
    const done: Record<string, unknown> = {};
    const step = async (
      operation: string,
      input: unknown,
    ): Promise<Readonly<Record<string, unknown>>> => {
      const answer = await operate(fixture, owner, operation, input);
      expect(
        answer.status,
        `${operation}: ${JSON.stringify(answer.body)}`,
      ).toBe(200);
      const { outcome } = answer.body as {
        outcome: Readonly<Record<string, unknown>>;
      };
      done[operation] = outcome;
      return outcome;
    };
    // The four draft requests in one list, as one press of the page.
    const edited = await step("menu_draft.edit", {
      edits: [
        {
          kind: "rename_item",
          itemId: item("Espresso").id,
          title: "Single espresso",
        },
        {
          kind: "describe_item",
          itemId: item("Ginger latte").id,
          description: "生姜とはちみつ入り",
        },
        { kind: "add_section", title: "季節限定" },
        { kind: "remove_item", itemId: item("Ginger citrus financier").id },
      ],
    });
    expect(edited).toMatchObject({ changed: true });
    const after = (await readMenuDraftAs(base, owner.session)).draft;
    expect(after.items.map((each) => each.displayName).sort()).toEqual([
      "Ginger latte",
      "Single espresso",
    ]);
    expect(after.sections.map((each) => each.title)).toContain("季節限定");

    // A product goes off sale, and comes back.
    const espresso = DRAFT_ITEMS[0][0];
    expect(
      await step("product.status_set", {
        productId: espresso,
        status: "archived",
        expectedProductRevision: null,
      }),
    ).toMatchObject({ status: "archived", replaced: "active" });
    await step("product.status_set", {
      productId: espresso,
      status: "active",
      expectedProductRevision: null,
    });

    // A new person of the roster.
    await step("roster.people_set", {
      people: [
        {
          personId: null,
          before: null,
          after: { name: "Ken", role: "販売", archived: false },
        },
      ],
    });

    // Two Maple financiers at the counter, paid in cash: the server reads
    // the total and gives the change.
    const checkoutId = `checkout_counter_${crypto.randomUUID().slice(0, 12)}`;
    const opened = await step("counter_sale.open", {
      pantryLocationId: null,
      checkoutId,
      tender: "cash",
      lines: [
        {
          kind: "catalog",
          variantId: "variant_patisserie_financier_maple",
          quantity: 2,
        },
      ],
    });
    const total = Number(
      (
        opened.counterSale as {
          quote: { amount: { amountMinor: number } } | null;
        }
      ).quote?.amount.amountMinor,
    );
    expect(total).toBeGreaterThan(0);
    const paid = await step("counter_sale.cash", {
      checkoutId,
      cashReceivedMinor: total + 500,
      quoteDigest: null,
    });
    expect(JSON.stringify(paid)).toContain('"changeDueMinor":500');

    // A new board, and the board of the shop goes away.
    await step("menu_board.create", {
      title: "Winter specials",
      layout: "three_columns",
      start: "template",
    });
    expect(
      await step("menu_board.archive", { boardId, archived: true }),
    ).toMatchObject({ archived: true, changed: true });

    await writeArtifact("plan-200/change-requests-shop.json", {
      requests: all.length,
      japanese: all.filter(({ text }) => JAPANESE.test(text)).length,
      kinds: {
        change: all.filter(({ expected }) => expected.kind === "change").length,
        noTool: all.filter(
          ({ expected }) =>
            expected.kind === "nothing" && expected.why === "no_tool",
        ).length,
        unclear: all.filter(
          ({ expected }) =>
            expected.kind === "nothing" && expected.why === "unclear",
        ).length,
        question: all.filter(
          ({ expected }) =>
            expected.kind === "nothing" && expected.why === "question",
        ).length,
        refused: all.filter(({ expected }) => expected.kind === "refused")
          .length,
      },
      tools,
      board: BOARD,
      done,
    });
  },
);
