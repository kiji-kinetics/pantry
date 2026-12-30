async (page) => {
  const WORKER = "http://127.0.0.1:8881";
  const PORTAL = "http://127.0.0.1:3181";
  const MENU = "Add a Coffee section to the menu.";
  const AGAIN = "Please add the Coffee section again.";
  const ASKED =
    "Kiji Pantry asked you for approval in this chat. Ask me again after you allow it.";
  const ANSWER = "I added a Coffee section to the menu.";
  const fixtures = JOURNEY_FIXTURES;
  const artifacts = JOURNEY_ARTIFACTS;
  const checks = [];
  const captures = [];
  function check(name, passed, detail) {
    checks.push({ name, passed: Boolean(passed), detail });
    if (!passed) throw new Error(`${name}: ${JSON.stringify(detail ?? null)}`);
  }
  async function capture(name) {
    await page.screenshot({ path: `${artifacts}/${name}.png` });
    captures.push(`${name}.png`);
  }
  async function csrf() {
    const cookies = await page.context().cookies(WORKER);
    return cookies.find((cookie) => cookie.name === "pantry_csrf")?.value;
  }
  async function enableCapability(capabilityId) {
    const base = `${PORTAL}/v1/control/organisations/${fixtures.organisationId}/access-control`;
    const view = (await (await page.request.get(base)).json()).accessControl;
    const capability = view.capabilities.find(
      (candidate) => candidate.definition.capabilityId === capabilityId,
    );
    const response = await page.request.post(
      `${base}/capabilities/${capabilityId}`,
      {
        headers: {
          origin: PORTAL,
          "content-type": "application/json",
          "x-pantry-csrf": await csrf(),
          "idempotency-key": crypto.randomUUID(),
        },
        data: {
          expectedRevision: view.revision,
          capabilityRevision: capability.revision,
          capabilityVersion: 1,
          mode: "enabled",
        },
      },
    );
    check("The owner turned on menu editing", response.ok(), response.status());
  }
  async function ask(text) {
    await page
      .getByRole("button", { name: "Send message", exact: true })
      .waitFor({ timeout: 60_000 });
    const composer = page.getByPlaceholder(/^Ask anything/u);
    await composer.fill(text);
    await composer.press("Enter");
  }
  function sectionCount(count, target = page) {
    return target.getByText(`${count} sections · 0 items`, { exact: true });
  }
  async function mark(target) {
    await target.evaluate(() => {
      window.__menuJourneyMark = true;
    });
  }
  async function marked(target) {
    return target.evaluate(() => window.__menuJourneyMark === true);
  }
  async function openMenuItems() {
    const buttons = page.getByRole("button", { name: "Menu items", exact: true });
    for (const button of await buttons.all()) {
      const reachable = await button
        .click({ trial: true, timeout: 2_000 })
        .then(() => true, () => false);
      if (!reachable) continue;
      await button.click();
      return;
    }
    throw new Error("No Menu items button takes a click");
  }
  async function savedDraft() {
    const response = await page.request.get(
      `${PORTAL}/v1/control/organisations/${fixtures.organisationId}/collaboration/menu-draft`,
    );
    const body = await response.json().catch(() => null);
    const sections = body?.value?.draft?.sections ?? [];
    return {
      status: response.status(),
      sections: sections.length,
      coffee: sections.some((section) => section.title === "Coffee"),
    };
  }
  async function run() {
    const session = await page.request.post(`${WORKER}/test/session?user=Owner`);
    if (!session.ok()) throw new Error("Session failed for Owner");
    const owner = await session.json();
    await page.setViewportSize({ width: 1440, height: 900 });
    await enableCapability("commerce.menu_draft.edit");
    const address = `${PORTAL}/menu-chat-preview.html?organisation=${fixtures.organisationId}&preferenceUser=${owner.userId}`;
    const other = await page.context().newPage();
    await other.setViewportSize({ width: 1440, height: 900 });
    await other.goto(`${address}&tab=items`);
    await sectionCount(1, other).waitFor({ timeout: 60_000 });
    await page.goto(address);
    const start = await savedDraft();
    check(
      "The draft starts with one section",
      start.status === 200 && start.sections === 1 && !start.coffee,
      start,
    );
    await mark(page);
    await mark(other);
    await capture("10-menu-before");

    await ask(MENU);
    await page.getByText(ASKED, { exact: true }).waitFor({ timeout: 60_000 });
    const asked = await savedDraft();
    check(
      "The menu did not change before the approval",
      asked.status === 200 &&
        asked.sections === 1 &&
        !asked.coffee &&
        (await sectionCount(1, other).isVisible()),
      asked,
    );
    await capture("11-edit-asks");

    const prompt = page.getByRole("dialog", { name: "Sous Chef wants to do one step" });
    await prompt.waitFor({ timeout: 30_000 });
    check(
      "The prompt names the step",
      await prompt.getByText("Edit the shared menu draft", { exact: false }).first().isVisible(),
      await prompt.innerText(),
    );
    await capture("11b-prompt-in-chat");
    await prompt.getByRole("button", { name: "Allow", exact: true }).click();
    const allowed = page
      .locator(".prompt-toast")
      .filter({ hasText: "Request allowed" });
    await allowed.waitFor({ timeout: 15_000 });
    await prompt.waitFor({ state: "hidden", timeout: 10_000 });
    await capture("12-allowed");

    await ask(AGAIN);
    await sectionCount(2, other).waitFor({ timeout: 60_000 });
    check(
      "The open sheet shows the agent's section live",
      (await other.getByText("Coffee", { exact: true }).first().isVisible()) ||
        (await other.getByRole("textbox", { name: /Coffee/u }).first().isVisible()),
    );
    check("The page with the open sheet did not reload", await marked(other));
    await other.screenshot({ path: `${artifacts}/13a-section-live-on-open-sheet.png` });
    await page.getByText(ANSWER, { exact: true }).waitFor({ timeout: 60_000 });
    await openMenuItems();
    await sectionCount(2).waitFor({ timeout: 10_000 });
    check("The open page shows the agent's section", await page.getByRole("textbox", { name: /Coffee/u }).or(page.getByText("Coffee", { exact: true })).first().isVisible());
    check("The page did not reload", await marked(page));
    await capture("13-section-live");

    const saved = await (
      await page.request.get(
        `${PORTAL}/v1/control/organisations/${fixtures.organisationId}/collaboration/menu-draft`,
      )
    ).json();
    check(
      "The server's draft holds the agent's section",
      saved.value.draft.sections.some((section) => section.title === "Coffee"),
      saved.value.draft.sections,
    );
    await page.goto(`${PORTAL}/menu-card-preview.html`);
    await page.getByRole("heading", { name: "Publish café menu" }).waitFor({ timeout: 30_000 });
    const publication = page
      .locator(".commerce-action-status")
      .filter({ has: page.getByRole("heading", { name: "Publish café menu" }) });
    const card = await publication.innerText();
    check("The card names the new item", card.includes("Ginger milk tea (new)"), card);
    check("The card names the removed item", card.includes("Sesame cookie"), card);
    await publication.scrollIntoViewIfNeeded();
    await capture("14-approval-card");
    const model = await (await page.request.get(`${WORKER}/test/model`)).json();
    return {
      result: "passed",
      modelRequests: model.modelRequests.length,
      checks,
      captures,
    };
  }
  try {
    return await run();
  } catch (error) {
    await capture("failure").catch(() => undefined);
    return {
      result: "failed",
      error: String(error),
      pageText: (await page.locator("body").innerText().catch(() => "")).slice(-3_000),
      checks,
      captures,
    };
  }
};
