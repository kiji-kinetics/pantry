async function served(page, reset) {
  return page.evaluate(
    async (method) => {
      const response = await fetch("/__served", { method });
      if (!response.ok)
        throw new Error(
          `/__served answered ${response.status}: serve the built Portal with serve-portal-assets.mjs.`,
        );
      return response.json();
    },
    reset ? "POST" : "GET",
  );
}

async function timedJob(page, label) {
  const status = page.locator("#status");
  const before = await status.innerText();
  await status.evaluate((node) => {
    const changes = [];
    globalThis.visitChanges = changes;
    globalThis.visitObserver?.disconnect();
    globalThis.visitObserver = new MutationObserver(() =>
      changes.push([performance.now(), node.textContent ?? ""]),
    );
    globalThis.visitObserver.observe(node, {
      childList: true,
      characterData: true,
      subtree: true,
    });
  });
  const button = page.getByRole("button", { name: label, exact: true });
  await button.evaluate((node) =>
    node.addEventListener(
      "click",
      () => {
        globalThis.visitClick = performance.now();
      },
      { once: true },
    ),
  );
  await button.click();
  await page.waitForFunction(
    (previous) => {
      const text = document.getElementById("status")?.textContent ?? "";
      return /^Completed job \d+\.$/u.test(text) && text !== previous;
    },
    before,
    { timeout: 125000 },
  );
  const { click, changes } = await page.evaluate(() => ({
    click: globalThis.visitClick,
    changes: globalThis.visitChanges,
  }));
  const simulating = changes.find(([, text]) =>
    text.startsWith("Simulating job"),
  );
  const completed = changes.findLast(([, text]) =>
    /^Completed job \d+\.$/u.test(text),
  );
  return {
    label,
    startMs: Math.round(simulating[0] - click),
    resultMs: Math.round(completed[0] - click),
  };
}

async function visit(page, url) {
  await served(page, true);
  const opened = Date.now();
  await page.goto(url);
  await page.locator("#status").waitFor();
  const readyMs = Date.now() - opened;
  const jobs = [
    await timedJob(page, "Warm both boilers"),
    await timedJob(page, "Advance 20 seconds"),
  ];
  return { readyMs, jobs, served: await served(page, false) };
}

async function continueSavedRun(page, path) {
  await served(page, true);
  const opened = Date.now();
  await page.locator("#open-run").setInputFiles(path);
  await page
    .locator("#status")
    .filter({ hasText: "Saved rehearsal restored." })
    .waitFor({ timeout: 125000 });
  const restoredMs = Date.now() - opened;
  const job = await timedJob(page, "Advance 20 seconds");
  const { physicsFiles } = await served(page, false);
  const bundles = [
    ...new Set(
      Object.keys(physicsFiles)
        .map((path) => /\/bundles\/([0-9a-f]{64})\//u.exec(path)?.[1])
        .filter(Boolean),
    ),
  ];
  return { restoredMs, job, bundles };
}

async function verifyEngineVisitsBrowser(page) {
  const url = page.url();
  const first = await visit(page, url);
  const second = await visit(page, url);
  if (first.served.physicsBytes === 0)
    throw new Error("The first visit fetched no engine file.");
  if (
    new URL(url).searchParams.get("expect") === "immutable" &&
    second.served.physicsRequests !== 0
  )
    throw new Error(
      `The second visit sent ${second.served.physicsRequests} engine requests.`,
    );
  const saved = new URL(url).searchParams.get("savedRun");
  const retained = saved === null ? null : await continueSavedRun(page, saved);
  if (retained !== null && retained.bundles.length === 0)
    throw new Error("The saved run fetched no bundle of its own.");
  await page.screenshot({ path: "engine-visits.png" });
  return {
    result: "passed",
    hasWebGL: Boolean(
      await page.evaluate(() =>
        document.createElement("canvas").getContext("webgl2"),
      ),
    ),
    first,
    second,
    retained,
  };
}
