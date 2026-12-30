const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const [mac, ...tests] = process.argv.slice(2);
const PAGE = "https://pantry-voice-path-test.n6378056.workers.dev/?mac=";

(async () => {
  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--disable-features=LocalNetworkAccessChecks"],
  });
  const page = await browser.newPage();
  await page.goto(PAGE + encodeURIComponent(mac));
  for (const test of tests) {
    await page.click(`button[data-test=${test}]`);
    await page.waitForFunction(() => document.querySelector("#out").textContent.length > 0, null, { timeout: 300000 });
    const report = JSON.parse(await page.textContent("#out"));
    console.log(test, JSON.stringify({ ...report.result, failure: report.failure, saved: report.saved }));
    await page.waitForFunction(() => !document.querySelector("button").disabled);
    await page.evaluate(() => {
      document.querySelector("#out").textContent = "";
    });
  }
  await browser.close();
})();
