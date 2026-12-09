// Page helpers of the Playwright browser journeys. Each one takes the page or
// a locator and uses the Portal control as a person does, or waits for a
// state that a person sees.
//
// A run-code journey cannot import a module. browser-acceptance.mjs puts the
// source of these functions in front of each bakery journey (see
// `pageHelperSource`), so the journey calls them as its own helpers. A Node
// script imports them, and a bundled journey bundles them. Keep each function
// self-contained: it has no imports and calls no other helper.

// The time limit of a Playwright action, a screenshot and a wait that gives
// none (Playwright's default is 30 s). browser-acceptance.mjs gives it to the
// page of each journey. A click waits for two stable frames and a screenshot
// for one; under SwiftShader on a 4-vCPU CI runner one frame of a Kitchen
// scene took 6 to 25 s (CI run 45043765222: a click 30.9 s, a screenshot
// 30.0 s, and a screenshot that failed at 30 s). A journey does not lower it:
// the steps that pass in 15 s on a Mac took 100 to 600 s on a runner (CI runs
// of 2026-12-07). `run-journeys.mjs --check` refuses a lower default.
export const JOURNEY_WAIT_MS = 120000;

// The Portal Select (foundation/ui/select.tsx) is a button with role
// combobox that opens a listbox popup. Choose by { value }, { label } or
// { index }. { values } sets the items of a multiple Select, then Escape
// closes its popup.
//
// A choice of few options can show as cards (foundation/ui/choice-cards.tsx):
// a radiogroup of native radios. The same { value }, { label } or { index }
// picks a card, and its label is the full name of the option.
export async function chooseOption(page, trigger, choice) {
  if ((await trigger.getAttribute("role")) === "radiogroup") {
    if ("values" in choice) {
      throw new Error("Choice cards take one value.");
    }
    const radio =
      "value" in choice
        ? trigger.locator(
            `input[type="radio"][value=${JSON.stringify(String(choice.value))}]`,
          )
        : "label" in choice
          ? trigger.getByRole("radio", { name: choice.label, exact: true })
          : trigger.locator('input[type="radio"]').nth(choice.index);
    await radio.check();
    return;
  }
  await trigger.click();
  const popup = page.locator(".pantry-select-popup[data-open]");
  await popup.waitFor();
  const items = popup.locator(".pantry-select-item");
  if ("values" in choice) {
    const wanted = choice.values.map(String);
    for (const item of await items.all()) {
      const chosen = wanted.includes(await item.getAttribute("data-value"));
      const selected = (await item.getAttribute("aria-selected")) === "true";
      if (chosen !== selected) {
        await item.click();
      }
    }
    await page.keyboard.press("Escape");
  } else if ("value" in choice) {
    await popup
      .locator(
        `.pantry-select-item[data-value=${JSON.stringify(String(choice.value))}]`,
      )
      .click();
  } else if ("label" in choice) {
    await popup
      .getByRole("option", { name: choice.label, exact: true })
      .click();
  } else {
    await items.nth(choice.index).click();
  }
  await popup.waitFor({ state: "hidden" });
}

// The items of a Portal Select, read from its open popup, which Escape then
// closes. Choice cards give the same items from their radios.
async function selectItems(page, trigger) {
  if ((await trigger.getAttribute("role")) === "radiogroup") {
    return trigger
      .locator('input[type="radio"]')
      .evaluateAll(function readChoiceCards(radios) {
        return radios.map(function readChoiceCard(radio) {
          const card = radio.closest("label");
          return {
            value: radio.value,
            label: (radio.getAttribute("aria-label") ?? card.textContent)
              .replace(/\s+/g, " ")
              .trim(),
            disabled: radio.disabled,
            selected: radio.checked,
          };
        });
      });
  }
  await trigger.click();
  const popup = page.locator(".pantry-select-popup[data-open]");
  await popup.waitFor();
  const items = await popup
    .locator(".pantry-select-item")
    .evaluateAll(function readSelectItems(nodes) {
      return nodes.map(function readSelectItem(node) {
        return {
          value: node.getAttribute("data-value"),
          label: node.textContent.replace(/\s+/g, " ").trim(),
          disabled: node.hasAttribute("data-disabled"),
          selected: node.getAttribute("aria-selected") === "true",
        };
      });
    });
  await page.keyboard.press("Escape");
  await popup.waitFor({ state: "hidden" });
  return items;
}

// The form value of a Portal Select. Base UI keeps it in a hidden input that
// it renders after the Select's parts. Choice cards give the value of the
// chosen radio.
function selectValue(trigger) {
  return trigger.evaluate(function hiddenSelectValue(button) {
    if (button.getAttribute("role") === "radiogroup") {
      return button.querySelector('input[type="radio"]:checked')?.value ?? "";
    }
    for (let node = button; node !== null; node = node.parentElement) {
      for (
        let next = node.nextElementSibling;
        next !== null;
        next = next.nextElementSibling
      ) {
        if (
          next instanceof HTMLInputElement &&
          next.getAttribute("aria-hidden") === "true"
        ) {
          return next.value;
        }
      }
    }
    throw new Error("A Portal Select has no hidden input.");
  });
}

// Waits until `predicate(arg)` is true in a page with a production run. The
// wait has no time limit of its own: it fails when the run's "Simulation
// seconds" and "Execution status" stay the same for `stallMs`. A slower
// runner only makes the wait longer; the journey's run.timeoutMs bounds it.
// CI run 45043765222 drew one frame in about 25 s and ran 1.26 times slower
// than the two runs before it, so fixed run waits of 120 s and 720 s failed
// on runs that completed a few seconds later.
async function waitForRunState(
  page,
  predicate,
  arg = null,
  { polling, stallMs = 180000 } = {},
) {
  function runProgress() {
    const read = (label) =>
      document.querySelector(`[aria-label="${label}"]`)?.textContent ?? "-";
    return `${read("Simulation seconds")} s, ${read("Execution status")}`;
  }
  const options =
    polling === undefined
      ? { timeout: stallMs }
      : { timeout: stallMs, polling };
  let last = await page.evaluate(runProgress);
  for (;;) {
    try {
      return await page.waitForFunction(predicate, arg, options);
    } catch (error) {
      if (error?.name !== "TimeoutError") throw error;
      const now = await page.evaluate(runProgress);
      if (now === last)
        throw new Error(
          `${predicate.name} stayed false and the run did not move for ${stallMs / 1000} s (${now}).`,
        );
      last = now;
    }
  }
}

// In the page: the production run has completed.
function runCompleted() {
  return (
    document.querySelector('[aria-label="Execution status"]')?.textContent ===
    "completed"
  );
}

/** The source of the page helpers, for a journey that cannot import them. */
export function pageHelperSource() {
  return [chooseOption, selectItems, selectValue, waitForRunState, runCompleted]
    .map(String)
    .join("\n\n");
}
