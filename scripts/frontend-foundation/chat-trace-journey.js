async function verifyChatTraceJourney(page) {
  const origin = new URL(page.url()).origin;
  await page.goto(
    `${origin}/chat-preview.html?scenario=trace-execution&conversation=conv_00000000-0000-0000-0000-000000000001`,
  );
  await page.setViewportSize({ width: 1512, height: 1100 });
  await page.getByRole("link", { name: "Ask", exact: true }).click();
  await page.getByText("Inspecting shipment tools", { exact: true }).waitFor();
  // An approval that waits for a decision stays open in the chat.
  await page
    .getByLabel("Action approval", { exact: true })
    .getByText("JPY 8400", { exact: true })
    .waitFor();
  // So does a receipt whose outcome is unknown, with its receipt to reconcile.
  await page
    .getByLabel("Action receipt", { exact: true })
    .getByText("chat_receipt_preview_refund", { exact: true })
    .waitFor();
  if (
    await page
      .getByLabel("Action receipt", { exact: true })
      .locator('[data-status="running"]')
      .count()
  )
    throw new Error("An uncertain receipt was shown as active work.");
  // The turn's work is one line above its answer, closed until opened.
  const turn = page.locator(".chat-turn-activity");
  if ((await turn.count()) !== 1)
    throw new Error("A turn did not show exactly one activity line.");
  const line = turn.getByRole("button", { name: /^Working 1 step$/ });
  if ((await line.getAttribute("aria-expanded")) !== "false")
    throw new Error("The activity line opened by itself.");
  if (await page.getByText("Progress update", { exact: true }).isVisible())
    throw new Error("A progress row showed outside its activity line.");
  await line.click();
  await turn.getByRole("button", { name: /^Progress update$/ }).click();
  await turn.getByText("Checking the provider’s documentation.").waitFor();
  await turn.getByRole("button", { name: /^Shipping provider/ }).click();
  await turn
    .getByRole("button", { name: /^Read shipping documentation/ })
    .click();
  // The run record with its IDs is gone; Run details opens it on its page.
  if (await page.getByText("Tools and agent runs").count())
    throw new Error("The chat still shows the run record panel.");
  if (await page.getByText(/session_trace_preview|turn_trace_preview/).count())
    throw new Error("The chat shows a run identity.");
  const details = turn.getByRole("link", {
    name: "Run details, opens in a new tab",
  });
  await details.waitFor();
  if (
    !(await details.getAttribute("href"))?.includes("case=case_trace_preview")
  )
    throw new Error("Run details does not open the chat's Case.");
  // Usage shows when a person points at the time of an answer.
  if (await page.getByText(/^Usage · /).count())
    throw new Error("Usage shows as text under an answer.");
  const usage = await page
    .locator(".chat-assistant .chat-message-time")
    .first()
    .getAttribute("title");
  if (!usage?.includes("Usage · 12,273 input"))
    throw new Error("The time of an answer does not hold its usage.");
  await turn.screenshot({
    path: "output/playwright/trace-runtime/turn-activity.png",
    animations: "disabled",
  });
  await page
    .getByRole("button", { name: "Used 2 sources", exact: true })
    .click();
  await page
    .getByRole("link", { name: /Shipping documentation.*opens in a new tab/ })
    .waitFor();
  if (await page.locator('a[href^="javascript:"]').count())
    throw new Error("An unsafe source URL became a link.");
  await page
    .getByText("Prepare the kitchen handoff after the report.", { exact: true })
    .waitFor();
  await page.screenshot({
    path: "output/playwright/trace-runtime/connected-patterns.png",
    fullPage: true,
    animations: "disabled",
  });
  // The queue: its header closes the list to one line and opens it again.
  const queue = page.getByRole("region", { name: "Queued messages" });
  const queueHead = queue.getByRole("button", { name: /^2 queued/ });
  if ((await queueHead.getAttribute("aria-expanded")) !== "true")
    throw new Error("The queue did not start open.");
  await queueHead.click();
  await queue
    .getByText("Next: Prepare the kitchen handoff after the report.", {
      exact: true,
    })
    .waitFor();
  if (await queue.getByRole("listitem").count())
    throw new Error("The closed queue still lists its messages.");
  await queueHead.click();
  await queue.screenshot({
    path: "output/playwright/trace-runtime/queue.png",
    animations: "disabled",
  });
  // Edit takes a message out of the queue and into the message box.
  await queue
    .getByRole("button", {
      name: "Edit: Prepare the kitchen handoff after the report.",
      exact: true,
    })
    .click();
  await queue.getByRole("button", { name: /^1 queued/ }).waitFor();
  const composer = page.getByPlaceholder(/^Ask anything/);
  if (
    (await composer.inputValue()) !==
    "Prepare the kitchen handoff after the report."
  )
    throw new Error("Edit did not move the message into the message box.");
  await composer.fill("");
  // Remove takes the last message away, and the queue with it.
  await queue.getByRole("button", { name: /^Remove from the queue: / }).click();
  await queue.waitFor({ state: "detached" });
  await page.setViewportSize({ width: 390, height: 844 });
  if (await page.evaluate("document.documentElement.scrollWidth > innerWidth"))
    throw new Error("Chat activity overflows the mobile viewport.");
  await page.screenshot({
    path: "output/playwright/trace-runtime/mobile.png",
    animations: "disabled",
  });
  return {
    result: "passed",
    commerceReceipt: "passed",
    pendingApproval: "passed",
    oneLinePerTurn: "passed",
    nestedItems: "passed",
    runDetails: "passed",
    usageTooltip: "passed",
    progress: "passed",
    queuedInput: "passed",
    queueOpenClose: "passed",
    queueEdit: "passed",
    queueRemove: "passed",
    sources: "passed",
    mobile: "passed",
  };
}
