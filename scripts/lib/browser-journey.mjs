export const JOURNEY_WAIT_MS = 120000;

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

function runCompleted() {
  return (
    document.querySelector('[aria-label="Execution status"]')?.textContent ===
    "completed"
  );
}

export function pageHelperSource() {
  return [chooseOption, selectItems, selectValue, waitForRunState, runCompleted]
    .map(String)
    .join("\n\n");
}
