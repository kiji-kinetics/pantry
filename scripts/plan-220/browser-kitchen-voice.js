async (page) => {
  const URL = "http://127.0.0.1:3198/home-preview.html?view=kitchen";
  const ARTIFACTS = JOURNEY_ARTIFACTS;
  const SPEECH = JOURNEY_SPEECH;
  const words = (en) => ({ en, ja: en });
  const decision = (order, title, minutes) => ({
    kind: "operation",
    id: `dec_${String(order).padStart(32, "0")}`,
    operation: `journey.step_${order}`,
    title: words(title),
    facts: [{ label: words("Code"), before: null, after: "MATCHA20" }],
    level: 2,
    digest: `digest_${order}`,
    caseId: null,
    createdAt: Date.now() - order * 1_000,
    expiresAt: Date.now() + minutes * 60_000,
  });
  const discount = decision(1, "Create a discount", 10);
  const second = decision(2, "Change the shop hours", 20);

  let waiting = [];
  const sent = [];
  const sockets = new Set();
  const signal = () => {
    for (const socket of sockets)
      socket.send(JSON.stringify({ kind: "decisions_changed" }));
  };
  const context = page.context();
  const json = (route, body) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  await context.routeWebSocket(/\/decisions\/socket$/u, (socket) => {
    sockets.add(socket);
    socket.onClose(() => sockets.delete(socket));
  });
  await context.route(/\/decisions$/u, (route) =>
    json(route, { decisions: waiting }),
  );
  await context.route(/\/operation-decisions\/[^/]+\/allow$/u, (route) => {
    const [, id] = /\/operation-decisions\/([^/]+)\/allow$/u.exec(
      route.request().url(),
    );
    sent.push({ id, ...route.request().postDataJSON() });
    waiting = waiting.filter((each) => each.id !== id);
    return json(route, { ok: true, said: words("The discount works now.") });
  });
  await context.addInitScript((speech) => {
    const network = window.fetch.bind(window);
    let preview = network;
    globalThis.journeyChats = 0;
    globalThis.journeyTranscriptions = 0;
    globalThis.journeySaid = [];
    Object.defineProperty(window, "fetch", {
      configurable: true,
      get: () => (input, init) => {
        const url = String(input instanceof Request ? input.url : input);
        if (/\/chat$/u.test(url) && init?.method === "POST")
          globalThis.journeyChats += 1;
        if (/\/voice\/transcriptions$/u.test(url))
          globalThis.journeyTranscriptions += 1;
        return /\/decisions$|\/operation-decisions\//u.test(url)
          ? network(input, init)
          : preview(input, init);
      },
      set: (next) => {
        preview = next;
      },
    });
    speechSynthesis.speak = (utterance) => {
      const text = utterance.text.trim();
      if (text !== "") globalThis.journeySaid.push(text);
    };
    navigator.permissions.query = async () => ({ state: "granted" });
    globalThis.journeySilent = true;
    navigator.mediaDevices.getUserMedia = async () => {
      if (globalThis.journeySilent) return new Promise(() => undefined);
      const audio = new AudioContext();
      const microphone = audio.createMediaStreamDestination();
      const bytes = Uint8Array.from(atob(speech), (each) => each.charCodeAt(0));
      const buffer = await audio.decodeAudioData(bytes.buffer);
      globalThis.journeySpeak = async () => {
        await audio.resume();
        const source = audio.createBufferSource();
        source.buffer = buffer;
        source.connect(microphone);
        source.start();
        await new Promise((resolve) => {
          source.onended = resolve;
        });
      };
      return microphone.stream;
    };
  }, SPEECH);

  const errors = [];
  const proved = [];
  const check = (condition, message) => {
    if (!condition)
      throw new Error(`${message} [errors: ${errors.join(" | ")}]`);
    proved.push(message);
  };
  page.setDefaultTimeout(10_000);
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.setViewportSize({ width: 1194, height: 834 });
  const wall = page.locator(".kitchen-mode");
  const button = (name) => wall.getByRole("button", { name, exact: true });
  const view = (name) =>
    page
      .locator(`.kitchen-mode[data-view="${name}"]`)
      .waitFor({ timeout: 15_000 });
  const bar = (state) =>
    page
      .locator(`.kitchen-mode-voice[data-state="${state}"]`)
      .waitFor({ timeout: 15_000 });
  const read = (name) => page.evaluate((key) => globalThis[key], name);
  const headline = () => wall.locator("h1").innerText();
  const press = async () => {
    const box = await wall.locator(".kitchen-mode-talk").boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
  };
  const say = async (text) => {
    await page.evaluate((each) => {
      globalThis.previewSpeech = each;
    }, text);
    await bar("listening");
    await press();
    await bar("capturing");
    await page.evaluate(() => globalThis.journeySpeak());
  };
  const shot = async (name) => {
    await page.evaluate(() => {
      document.documentElement.dataset.pantryTheme = "paper";
      document.documentElement.dataset.portalTheme = "light";
    });
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${ARTIFACTS}/${name}.png` });
  };

  await page.goto(URL);
  await view("quiet");
  await bar("off");
  check(
    (await wall.innerText()).includes("Voice is off."),
    "with voice off, the bar says so, and the screen works by tap",
  );
  await shot("voice-1-off");
  await wall.locator(".kitchen-mode-talk").click();
  await page.getByRole("button", { name: "Turn on", exact: true }).click();
  await bar("starting");
  await bar("blocked");
  check(
    (await wall.innerText()).includes("The microphone gives no answer."),
    "a microphone that gives no answer does not hold the bar: it says so after 8 seconds",
  );
  await page.evaluate(() => {
    globalThis.journeySilent = false;
  });
  await wall.locator(".kitchen-mode-talk").click();
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await bar("listening");
  check(
    (await wall.innerText()).includes(
      "Say \u201cHey Sous Chef\u201d, or hold the button.",
    ),
    "voice turns on from the wall, and the bar says how to speak",
  );
  await shot("voice-2-listening");

  await press();
  await page.waitForTimeout(60);
  await page.mouse.up();
  await wall.getByText("Hold the button while you speak.").waitFor();
  check(
    (await read("journeyTranscriptions")) === 0,
    "a short tap sends no audio, and the bar says to hold the button",
  );

  await say("What should I bake?");
  await shot("voice-3-capturing");
  check(
    (await wall.innerText()).includes("Listening. Release to send."),
    "while the button is down, the bar says that it listens",
  );
  const released = Date.now();
  await page.mouse.up();
  await view("spoken");
  const shownAfter = Date.now() - released;
  check(
    (await wall.innerText()).includes("\u201cWhat should I bake?\u201d"),
    `the screen shows what the person said (${shownAfter} ms after the release)`,
  );
  await wall.getByText("Sous Chef answers").waitFor({ timeout: 15_000 });
  await button("Done").waitFor({ timeout: 15_000 });
  const answer = await headline();
  check(
    answer.endsWith("The rest is in the chat.") &&
      !/(?:^|\s)-\s|\s:/u.test(answer) &&
      (await read("journeyChats")) === 1,
    `the first sentences of the answer fill the screen (${answer})`,
  );
  check(
    (await read("journeySaid")).join(" ") === answer,
    "the Portal says the words that the screen shows",
  );
  check(
    (await page.locator(".kitchen-mode").count()) === 1 &&
      (await page.locator(".chat-page").count()) === 0,
    "the chat does not open",
  );
  await shot("voice-4-answer");
  await button("Done").click();
  await view("quiet");
  proved.push("Done goes back to the shop");

  waiting = [discount];
  signal();
  await view("decision");
  await wall.getByText("confirm change three five seven").waitFor();
  check(
    (await wall.innerText()).includes(
      'Or say "Hey Sous Chef", then confirm change three five seven',
    ),
    "the phrase of the decision stands under its buttons",
  );
  await shot("voice-5-phrase");
  await say("Confirm change three five nine.");
  await page.mouse.up();
  await wall.getByText("That did not match. The card stays open.").waitFor();
  check(
    sent.length === 0 && (await headline()) === "Create a discount",
    "a wrong phrase changes nothing, and the decision stays on the screen",
  );
  await shot("voice-6-no-match");

  await say("What should I bake?");
  await page.mouse.up();
  await view("spoken");
  await button("Done").waitFor({ timeout: 15_000 });
  proved.push("a question covers a decision that waited before it");
  waiting = [discount, second];
  signal();
  await wall.getByText("Change the shop hours").waitFor();
  check(
    (await page.locator('.kitchen-mode[data-view="decision"]').count()) === 1,
    "a decision that comes after the question covers the answer",
  );
  waiting = [discount];
  signal();
  await view("spoken");
  const answered = Date.now();
  await page
    .locator('.kitchen-mode[data-view="decision"]')
    .waitFor({ timeout: 25_000 });
  const returned = Math.round((Date.now() - answered) / 1_000);
  check(
    returned >= 18 && returned <= 22,
    `with no touch and no voice, the answer goes away (${returned} s)`,
  );

  await wall.getByText("confirm change three five seven").waitFor();
  await say("Confirm change three five seven.");
  await page.mouse.up();
  await view("outcome");
  check(
    sent.length === 1 &&
      sent[0].id === discount.id &&
      sent[0].digest === "digest_1" &&
      sent[0].phrase === true &&
      (await headline()) === "The discount works now.",
    `the right phrase allows this card, as a spoken answer (${JSON.stringify(sent[0])})`,
  );
  await button("Back to the shop").click();
  await view("quiet");

  await say("Stop.");
  waiting = [discount];
  signal();
  await view("decision");
  check(
    (await page
      .locator('.kitchen-mode-voice[data-state="capturing"]')
      .count()) === 1,
    "a decision that arrives does not end the speech of the person",
  );
  await page.mouse.up();
  await bar("listening");
  check(
    (await read("journeyChats")) === 2 && sent.length === 1,
    "a stop with nothing to stop sends no message and no answer",
  );
  waiting = [];
  signal();
  await view("quiet");

  await page.setViewportSize({ width: 320, height: 690 });
  check(
    await wall.evaluate((node) => node.scrollWidth <= node.clientWidth),
    "at 320 px the voice bar is not cut",
  );
  const onPhone = await wall.locator(".kitchen-mode-talk").boundingBox();
  check(
    onPhone.y >= 0 && onPhone.y + onPhone.height <= 690,
    "at 320 px the microphone button is in view with no scroll",
  );
  await shot("voice-7-phone");

  check(errors.length === 0, `no page error ${errors.join(" | ")}`);
  return { result: "passed", proved, sent };
};
