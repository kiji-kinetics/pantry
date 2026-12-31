const { chromium } = require("playwright");
const { execFileSync } = require("node:child_process");
const { mkdirSync, readFileSync, writeFileSync } = require("node:fs");
const { resolve } = require("node:path");

const out = resolve(__dirname, "../../output/guition/parity");
const native = resolve(out, "../shift/host/render");
const now = 1_800_000_000_000;
const url = new URL("/devices-preview.html?panel", process.argv[2]);

async function bind(page, widget) {
  const kind = await widget.getAttribute("data-kind");
  if (kind === "timer" || kind === "text") return;
  const humidity = (await widget.innerText()).includes("Humidity");
  await widget.click();
  await page.getByRole("combobox", { name: "Device", exact: true }).click();
  const device = kind === "status" ? /Tray cobot/ : /Kiji bench/;
  await page.getByRole("option", { name: device }).click();
  if (kind === "status") return;
  await page.getByRole("combobox", { name: "Property" }).click();
  await page
    .getByRole("option", { name: humidity ? /Humidity/ : /Temperature/ })
    .click();
}

async function prepare(page, name) {
  await page.clock.setFixedTime(now);
  await page.goto(url.href);
  await page.getByRole("button", { name: "Touchscreen designer" }).click();
  await page.getByRole("button", { name: "Templates", exact: true }).click();
  await page.getByRole("button", { name, exact: true }).click();
  const widgets = page.locator(".panel-screen .panel-widget");
  for (const widget of await widgets.all()) await bind(page, widget);
  await page.getByRole("textbox", { name: "Layout name" }).fill(name);
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await page.getByText(/Saved in Pantry v1/).waitFor();
  const saved = await page.evaluate(
    () => JSON.parse(sessionStorage.getItem("preview-layouts")).bench.widgets,
  );
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  return saved;
}

function fact(content, state) {
  if (content.kind === "timer" || content.kind === "text")
    return { kind: content.kind };
  if (content.kind === "status") return { kind: "state", state: "busy" };
  if (state === "Offline" || state === "Fault")
    return { kind: "state", state: state.toLowerCase() };
  if (state === "Stale")
    return { kind: "value", points: [{ at: now - 300000, value: 23.4 }] };
  const values =
    content.binding.name === "humidity"
      ? [64]
      : [22, 22.3, 22.1, 22.9, 23, 22.8, 23.4];
  if (state === "Alert triggered") values.push(6);
  if (state === "Within limit") values.push(4);
  const points = values.map((value, i) => ({
    at: now - (values.length - 1 - i) * 60000,
    value,
  }));
  return {
    kind: "value",
    points: content.kind === "trend" ? points : points.slice(-1),
  };
}

async function compare(canvas, reference) {
  const image = new Image();
  image.src = reference;
  await image.decode();
  if (
    canvas.width !== 480 ||
    canvas.height !== 480 ||
    image.width !== 480 ||
    image.height !== 480
  )
    throw new Error("Unexpected frame size");
  const surface = document.createElement("canvas");
  surface.width = surface.height = 480;
  const context = surface.getContext("2d");
  context.drawImage(image, 0, 0);
  const expected = new Uint32Array(
    context.getImageData(0, 0, 480, 480).data.buffer,
  );
  const actual = new Uint32Array(
    canvas.getContext("2d").getImageData(0, 0, 480, 480).data.buffer,
  );
  return {
    png: canvas.toDataURL().split(",")[1],
    differingPixels: actual.filter((v, i) => v !== expected[i]).length,
  };
}

async function capture(page, name, widgets, history, state, scenario) {
  const canvas = page.locator(".guition-preview canvas");
  await canvas.waitFor();
  if (scenario !== "Current data") {
    await page.getByRole("combobox", { name: "Preview state" }).click();
    await page.getByRole("option", { name: state, exact: true }).click();
  }
  const path = resolve(out, name + "-" + scenario.replaceAll(" ", "-"));
  const feed = {
    name,
    revision: 1,
    widgets,
    facts: widgets.map((widget) => fact(widget.content, state)),
  };
  writeFileSync(path + ".json", JSON.stringify(feed, null, 2));
  history.push(path + ".json");
  execFileSync(native, [...history, path + ".native.png"]);
  const reference =
    "data:image/png;base64," +
    readFileSync(path + ".native.png").toString("base64");
  const { png, differingPixels } = await canvas.evaluate(compare, reference);
  writeFileSync(path + ".png", Buffer.from(png, "base64"));
  return { name, scenario, differingPixels };
}

async function main() {
  mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ channel: "chrome" });
  const rows = [];
  try {
    for (const name of ["Bench", "Fermentation", "Refrigeration"]) {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 960 },
      });
      page.setDefaultTimeout(10000);
      const widgets = await prepare(page, name);
      for (const widget of widgets)
        if (widget.content.kind === "status") widget.label = "Tray cobot";
      const history = [];
      const cases = [
        ["Current data"],
        ["Offline"],
        ["Current data", "After reconnect"],
        ["Stale"],
        ["Current data", "Fresh sample"],
        ["Fault"],
      ];
      if (name === "Refrigeration")
        cases.push(
          ["Within limit"],
          ["Alert triggered"],
          ["Stale", "Stale after alert"],
        );
      cases.push(["Current data", "Recovered"]);
      for (const [state, scenario = state] of cases) {
        rows.push(await capture(page, name, widgets, history, state, scenario));
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
  writeFileSync(resolve(out, "comparison.json"), JSON.stringify(rows, null, 2));
  console.table(rows);
  if (rows.some((row) => row.differingPixels))
    throw new Error("Panel frames differ");
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
