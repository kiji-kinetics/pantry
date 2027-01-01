async (page) => {
  const URL = "http://127.0.0.1:3198/home-preview.html?view=kitchen";
  const ARTIFACTS = JOURNEY_ARTIFACTS;
  const SPEECH = JOURNEY_SPEECH;
  const words = (en, ja = en) => ({ en, ja });
  const decision = (order, title, minutes) => ({
    kind: "operation",
    id: `dec_${String(order).padStart(32, "0")}`,
    operation: `journey.step_${order}`,
    title,
    facts: [
      { label: words("Code", "コード"), before: null, after: "MATCHA20" },
      { label: words("Ends", "終了"), before: "18:00", after: "15:00" },
    ],
    level: 2,
    spokenYes: "shop",
    heardBy: "shop",
    digest: `digest_${order}`,
    caseId: null,
    createdAt: Date.now() - order * 1_000,
    expiresAt: Date.now() + minutes * 60_000,
  });
  const discount = decision(1, words("Create a discount", "割引を作成"), 10);
  const second = decision(2, words("Change the shop hours"), 20);
  const hours = {
    kind: "card",
    source: "operation",
    id: `dec_${"7".repeat(32)}`,
    digest: "7".repeat(64),
    phrase: "confirm change nine nine five",
  };
  const turn = (say, speech = say, waiting = null, changed = false) => ({
    ok: true,
    heard: true,
    say,
    speech,
    changed,
    waiting,
  });
  const turns = [];
  const turnAnswer = ({ text, waiting, askedLast }) => {
    if (/^we close at 3 on sunday/iu.test(text))
      return turn(
        "Change the opening hours. Sunday: 10:00–15:00. To confirm, say: confirm change nine nine five.",
        undefined,
        hours,
      );
    if (waiting?.id === hours.id && /^cancel$/iu.test(text))
      return turn(
        askedLast ? "I did not do it. Nothing changed." : "Not asked.",
      );
    return { ok: true, heard: false };
  };

  let waiting = [];
  const sent = [];
  const refused = [];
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
  await context.route(/\/operation-decisions\/[^/]+\/refuse$/u, (route) => {
    refused.push(route.request().postDataJSON());
    waiting = [];
    return json(route, { ok: true });
  });
  await context.route(/\/voice\/turns$/u, (route) => {
    const asked = route.request().postDataJSON();
    turns.push(asked);
    return json(route, turnAnswer(asked));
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
        return /\/decisions$|\/operation-decisions\/|\/voice\/turns$/u.test(url)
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
  const hears = (sentence) =>
    page
      .waitForFunction((each) => {
        const at = globalThis.journeySaid.indexOf(each);
        if (at < 0) return false;
        globalThis.journeySaid.splice(0, at + 1);
        return true;
      }, sentence)
      .catch(async () => {
        const said = (await read("journeySaid")).slice(-3);
        throw new Error(
          `Pantry did not say "${sentence}", but ${JSON.stringify(said)}`,
        );
      });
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
  await hears(
    "Create a discount. Code: MATCHA20. Ends: 3 PM instead of 6 PM. To confirm, say: confirm change three five seven.",
  );
  proved.push(
    "Pantry reads the decision aloud: what changes, the values and the phrase",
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

  waiting = [{ ...discount, digest: "digest_no" }];
  signal();
  await view("decision");
  await wall.getByText("confirm change three five seven").waitFor();
  await say("No.");
  await page.mouse.up();
  await hears("I did not do it. Nothing changed.");
  check(
    refused.length === 1 && refused[0].digest === "digest_no",
    `a spoken no refuses the decision that Pantry read last (${JSON.stringify(refused[0])})`,
  );
  await view("quiet");

  await say("We close at 3 on Sunday.");
  await page.mouse.up();
  await hears(
    "Change the opening hours. Sunday: 10 AM to 3 PM. To confirm, say: confirm change nine nine five.",
  );
  await say("Cancel.");
  await page.mouse.up();
  await hears("I did not do it. Nothing changed.");
  const [close, cancel] = turns.slice(-2);
  check(
    close.waiting === null &&
      cancel.waiting.phrase === hours.phrase &&
      cancel.askedLast === true &&
      cancel.hearers === "shop" &&
      (await read("journeyChats")) === 2,
    "a short sentence changes the hours after a yes, and the word cancel ends the question without the chat",
  );

  await page.evaluate(() => {
    for (const key of Object.keys(localStorage))
      if (key.startsWith("pantry.voice.on."))
        localStorage.setItem(
          key.replace("pantry.voice.on.", "pantry.voice.language."),
          "ja",
        );
  });
  waiting = [{ ...discount, digest: "digest_ja" }];
  signal();
  await view("decision");
  await wall.getByText("変更を確認 3 5 7").waitFor();
  await shot("voice-8-japanese");
  await hears(
    "割引を作成。コード、MATCHA20。終了、15時。変更前は18時。確認するには「変更を確認 3 5 7」と言ってください。",
  );
  await say("変更を確認、三、五、七です。");
  await page.mouse.up();
  await view("outcome");
  check(
    sent.at(-1).digest === "digest_ja" && sent.at(-1).hearers === "shop",
    "in Japanese, Pantry reads the values and the phrase, and the phrase allows the card",
  );
  await button("Back to the shop").click();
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
