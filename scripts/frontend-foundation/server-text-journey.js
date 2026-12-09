// The sentences that the server words (Plan 101): Today shows them in the
// language of its person. The journey runs on the Portal fixture, whose
// control API answers from the browser. It gives the home read two rows with
// the server's own English sentences: a workspace that has no Slack, and a
// refund that waits for a review. A person who chose 日本語 reads both rows
// and their actions in Japanese; a person who chose English reads the
// sentences as the server sent them. Then the commerce engine refuses an
// approval with a control error code, and the review shows the Portal's
// sentence of the code in each language. The screenshots are the evidence, in
// output/portal-japanese.
async function serverTextJourney(page) {
  const currentUrl = page.url();
  const originEnd = currentUrl.indexOf("/", currentUrl.indexOf("://") + 3);
  const origin = originEnd === -1 ? currentUrl : currentUrl.slice(0, originEnd);
  const artifacts = "output/portal-japanese";
  const organisationId = "organisation_browser";
  const today = `${origin}/portal/cafe-browser-lab/main?p21_auth=1`;
  const problems = [];
  const checks = [];
  const expect = (condition, message) => {
    if (condition) checks.push(message);
    else problems.push(message);
  };
  const json = (route, body) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(body),
    });

  // The sentences of areas/organisation/server/control/routes/workspace.ts.
  const home = {
    ok: true,
    schemaVersion: "pantry.home.v1",
    generatedAt: 1_800_000_000_000,
    home: {
      workspace: {
        organisationId,
        name: "Café browser lab",
        lifecycle: "active",
        environment: "development",
      },
      attention: [
        {
          kind: "governed_action",
          urgency: "high",
          status: "awaiting_review",
          title: "Refund customer order",
          reason: "A governed change is waiting for review.",
          resource: { kind: "customer_order", label: "Customer order" },
          observedAt: "2026-08-11T00:00:00.000Z",
          assignee: { kind: "unassigned" },
          nextAction: {
            kind: "review_operations",
            label: "Review change",
            destination: { kind: "operations" },
          },
        },
      ],
      today: [],
      blockers: [
        {
          kind: "authentication",
          title: "Slack is not connected",
          reason: "Connect Slack to receive requests and team updates.",
          consequence: "Kiji Pantry cannot send updates to your team.",
          observedAt: null,
          nextAction: {
            kind: "manage_workspace",
            label: "Connect Slack",
            destination: { kind: "integrations" },
          },
        },
      ],
      permissions: {
        role: "owner",
        canApproveCommerceActions: true,
        canConfigureIntegrations: true,
        canManageWorkspace: true,
      },
      availableActions: [],
      sourceObservations: [],
    },
  };
  let language = "ja";
  const homeRoute = `**/v1/control/organisations/${organisationId}/home`;
  const languageRoute = "**/v1/control/user/preferences/language";
  const approvalRoute =
    /\/commerce\/actions\/action_plan21_approval\/approval$/u;
  await page.route(homeRoute, (route) => json(route, home));
  await page.route(languageRoute, (route) =>
    route.request().method() === "GET"
      ? json(route, {
          userId: "user_00000000-0000-4000-8000-000000000001",
          area: "language",
          schemaVersion: 1,
          revision: 1,
          updatedAt: 1792717200000,
          values: { language },
        })
      : route.fallback(),
  );

  const shows = (text) =>
    page
      .getByText(text, { exact: false })
      .first()
      .waitFor({ timeout: 10_000 })
      .then(
        () => true,
        () => false,
      );
  const action = (name) =>
    page
      .getByRole("link", { name, exact: true })
      .first()
      .isVisible()
      .catch(() => false);
  const open = async (url = today) => {
    // A new document: the Portal reads the preference and the home again.
    await page.evaluate(() => {
      for (const key of Object.keys(localStorage))
        if (
          key.startsWith("pantry:preferences:") ||
          key === "pantry:portal-language"
        )
          localStorage.removeItem(key);
    });
    await page.goto(url);
  };

  try {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await open();
    for (const sentence of [
      "Slack が接続されていません",
      "依頼やチームへのお知らせを受け取るには、Slack を接続してください。",
      "Kiji Pantry からチームにお知らせを送れません。",
      "お客様の注文を返金",
      "承認が必要な変更が確認を待っています。",
    ])
      expect(await shows(sentence), `Today in Japanese shows: ${sentence}`);
    expect(
      await action("Slack を接続"),
      "The action of the Slack row is Slack を接続.",
    );
    expect(
      !(await page
        .getByText("Slack is not connected")
        .first()
        .isVisible()
        .catch(() => false)),
      "Today in Japanese does not show the English sentence of the Slack row.",
    );
    await page.screenshot({
      path: `${artifacts}/desktop-ja-today-server-rows.png`,
      animations: "disabled",
    });

    language = "en";
    await open();
    for (const sentence of [
      "Slack is not connected",
      "Connect Slack to receive requests and team updates. Kiji Pantry cannot send updates to your team.",
      "Refund customer order",
      "A governed change is waiting for review.",
    ])
      expect(await shows(sentence), `Today in English shows: ${sentence}`);
    expect(
      await action("Connect Slack"),
      "The action of the Slack row is Connect Slack.",
    );
    await page.screenshot({
      path: `${artifacts}/desktop-en-today-server-rows.png`,
      animations: "disabled",
    });

    // A control error code (`CONTROL_ERROR_TEXTS`): the commerce engine
    // refuses an approval because the record changed. The Portal words the
    // code in its person's language.
    const review = `${today}&commerceAction=action_plan21_approval`;
    const refusals = {
      ja: {
        approve: "承認して適用",
        sentence:
          "この販売の記録は別のセッションで変更されました。最新の値を確認してから、もう一度お試しください。",
      },
      en: {
        approve: "Approve and apply",
        sentence:
          "This commerce record changed in another session. Review the latest value before retrying.",
      },
    };
    // A change sends the CSRF cookie of a signed-in session.
    await page
      .context()
      .addCookies([
        { name: "pantry_csrf", value: "csrf_server_text", url: origin },
      ]);
    await page.route(approvalRoute, (route) =>
      route.fulfill({
        status: 409,
        contentType: "application/json",
        body: JSON.stringify({ ok: false, error: "stale_resource_revision" }),
      }),
    );
    for (const next of ["ja", "en"]) {
      language = next;
      await open(review);
      const status = page.locator(".commerce-action-status");
      await status
        .getByRole("button", { name: refusals[next].approve, exact: true })
        .click();
      expect(
        await page
          .getByRole("alert")
          .filter({ hasText: refusals[next].sentence })
          .first()
          .waitFor({ timeout: 10_000 })
          .then(
            () => true,
            () => false,
          ),
        `A refused approval in ${next} shows: ${refusals[next].sentence}`,
      );
      if (next === "ja")
        await page.screenshot({
          path: `${artifacts}/desktop-ja-approval-control-error.png`,
          animations: "disabled",
        });
    }
  } finally {
    await page.unroute(homeRoute);
    await page.unroute(languageRoute);
    await page.unroute(approvalRoute);
    await page.context().clearCookies({ name: "pantry_csrf" });
  }

  return {
    status: problems.length === 0 ? "passed" : "failed",
    checks,
    problems,
  };
}
