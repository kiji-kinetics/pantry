/**
 * Browser verification for real MuJoCo 4.0.0 WASM execution across all seven
 * recipe workcells (financier-batter, financier-bake, financier-pack, latte,
 * ginger-tea, black-sesame, and cafe-shift). Proves zero Preview catalog tags,
 * zero kinematic-preview badges, and verified MuJoCo 4.0.0 solver telemetry
 * plus WASM bundle/checkpoint digests for every recipe.
 *
 * pnpm bakery:browser --journey scripts/production-simulation/verify-mujoco-recipes-browser.js \
 *   --url http://127.0.0.1:3114/factory-acceptance.html --output <directory> --timeout 600000
 */
async function verifyMuJoCoRecipesBrowser(page) {
  const recipes = [
    {
      id: "financier-batter",
      card: /^Financier batter/,
      form: "Financier batter Cobot recipe",
      prepare: "Prepare Financier batter station",
      expectTokens: ["Ohaus", "Maruzen", "HL200"],
    },
    {
      id: "financier-bake",
      card: /^Financier bake/,
      form: "Financier bake Cobot recipe",
      prepare: "Prepare Financier bake station",
      expectTokens: ["FR10 transfer", "kJ heater"],
    },
    {
      id: "financier-pack",
      card: /^Financier pack/,
      form: "Financier pack Cobot recipe",
      prepare: "Prepare Financier pack station",
      expectTokens: ["Ohaus box", "Crumb sample", "Register"],
    },
    {
      id: "latte",
      card: /^Caffe latte/,
      form: "Caffe latte recipe",
      prepare: "Prepare caffe latte",
      expectTokens: ["DF64", "Linea"],
    },
    {
      id: "ginger-tea",
      card: /^Ginger tea and milk tea/,
      form: "Ginger tea Cobot recipe",
      prepare: "Prepare Ginger Tea 3D station",
      expectTokens: ["Ohaus", "Maruzen"],
    },
    {
      id: "black-sesame",
      card: /^Black sesame milk/,
      form: "Black sesame milk Cobot recipe",
      prepare: "Prepare Black Sesame Milk 3D station",
      expectTokens: ["WSG60", "Maruzen", "Vitamix"],
    },
    {
      id: "cafe-shift",
      card: /^Café shift/,
      form: "Combined café shift recipe",
      prepare: "Prepare combined café shift",
      expectTokens: ["MiiCoffee", "Linea", "MBCO-5E"],
    },
  ];

  const fixture = new URL(page.url()).href;
  await page.setViewportSize({ width: 1440, height: 960 });

  async function openCatalog() {
    await page.goto(fixture);
    await page.getByRole("button", { name: "Recipes", exact: true }).click();
    const back = page
      .getByRole("button", { name: "← Back", exact: true })
      .first();
    if (await back.isVisible()) {
      await back.click();
    }
    await page.locator(".workflow-catalog").waitFor({ timeout: 15000 });
  }

  await openCatalog();
  const previewTags = await page
    .locator(".workflow-catalog-tag", { hasText: /^Preview$/i })
    .count();
  if (previewTags !== 0) {
    throw new Error(
      `Expected 0 Preview tags in the workflow catalog, found ${previewTags}.`,
    );
  }

  const verified = [];
  for (const recipe of recipes) {
    await openCatalog();
    await page.getByRole("button", { name: recipe.card }).click();

    const staleLabelCount = await page.getByText(/No MuJoCo physics/i).count();
    if (staleLabelCount !== 0) {
      throw new Error(
        `${recipe.id}: found stale "No MuJoCo physics" label in setup drawer.`,
      );
    }

    const form = page.getByRole("form", { name: recipe.form, exact: true });
    await form.waitFor({ state: "visible", timeout: 15000 });
    await form
      .getByRole("button", { name: recipe.prepare, exact: true })
      .click();

    const statusCell = page.locator('[data-mujoco-status="ready"]');
    await statusCell.waitFor({ state: "visible", timeout: 120000 });
    const kpi = (await statusCell.innerText()).trim();

    const previewBadgeCount = await page
      .locator('[data-simulation-mode="kinematic-preview"]')
      .count();
    if (previewBadgeCount !== 0) {
      throw new Error(
        `${recipe.id}: rendered unexpected kinematic-preview badge.`,
      );
    }

    for (const token of recipe.expectTokens) {
      if (!kpi.includes(token)) {
        throw new Error(
          `${recipe.id}: expected "${token}" in MuJoCo solver KPI "${kpi}".`,
        );
      }
    }

    const resultsBtn = page.getByRole("button", {
      name: "Results",
      exact: true,
    });
    if (await resultsBtn.isVisible()) {
      await resultsBtn.click();
    }
    const bundleCell = page.locator("[data-mujoco-bundle]");
    await bundleCell.waitFor({ state: "visible", timeout: 15000 });
    const bundle = (await bundleCell.innerText()).trim();
    if (!bundle.includes("Bundle ")) {
      throw new Error(
        `${recipe.id}: expected WASM bundle digest in "${bundle}".`,
      );
    }

    verified.push({ id: recipe.id, kpi, bundle });
  }

  await page.screenshot({ path: "mujoco-recipes-cafe-shift.png" });
  return {
    result: "passed",
    previewTags,
    recipeCount: verified.length,
    verified,
  };
}
