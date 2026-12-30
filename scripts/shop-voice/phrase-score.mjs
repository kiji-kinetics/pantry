#!/usr/bin/env node
import { readFileSync } from "node:fs";

import { loadPortalVoice } from "./portal-voice.mjs";

const voice = await loadPortalVoice();

function outcome(row, names, engine) {
  const command = voice.readVoiceCommand(row.keptText, names);
  if (command.kind === "empty") return "dropped";
  if (command.kind === "stop") return "stop";
  const waiting = ["phrase", "near", "stop"].includes(row.set)
    ? [row.target]
    : [];
  if (voice.isVoiceConfirmationAttempt(command.text, waiting))
    return voice.normalizeVoicePhrase(command.text) ===
      voice.normalizeVoicePhrase(row.target)
      ? "matched"
      : "refused";
  return voice.soundsLikeStop(command.text, engine)
    ? "stop while a turn runs"
    : "to the agent";
}

function normalizeJapaneseVoicePhrase(text, particle) {
  const joined = voice
    .japaneseForm(text)
    .replaceAll(" ", "")
    .replace(new RegExp(voice.KANJI_NUMBER, "gu"), (number) =>
      String(voice.kanjiNumber(number)),
    );
  return particle === "optional" ? joined.replaceAll("を", "") : joined;
}

const JAPANESE_RULES = {
  'exact signs (the particle "を" must be heard)': (text) =>
    normalizeJapaneseVoicePhrase(text, "kept"),
  'the particle "を" is optional': (text) =>
    normalizeJapaneseVoicePhrase(text, "optional"),
};

function japaneseOutcome(row, names, normalize) {
  const command = voice.readVoiceCommand(row.keptText, names);
  if (command.kind === "empty") return "dropped";
  if (command.kind === "stop") return "stop";
  return normalize(command.text) === normalize(row.target)
    ? "matched"
    : "refused";
}

function japaneseMiss(row, normalize) {
  if (row.outcome !== "refused") return row.outcome;
  const [heard, wanted] = [row.keptText, row.target].map(normalize);
  const number = /\d+/u.exec(wanted)?.[0] ?? "";
  const words = (text) => text.replace(/\d+/gu, "#");
  const numberRight = (heard.match(/\d+/gu) ?? []).includes(number);
  const wordsRight = words(heard) === words(wanted);
  if (numberRight) return "the number is right, the words are not";
  return wordsRight
    ? "the words are right, the number is not"
    : "the words and the number are wrong";
}

const share = (count, of) =>
  `${count} of ${of}${of === 0 ? "" : ` (${((count / of) * 100).toFixed(1)}%)`}`;
const tally = (rows, key) => {
  const counts = new Map();
  for (const row of rows) {
    const name = key(row);
    const entry = counts.get(name) ?? { matched: 0, of: 0 };
    entry.of += 1;
    if (row.outcome === "matched") entry.matched += 1;
    counts.set(name, entry);
  }
  return [...counts].map(
    ([name, entry]) => `${name}: ${share(entry.matched, entry.of)}`,
  );
};

function reportJapanese(result, file) {
  const names = result.vocabulary.split(", ");
  console.log(`\n${result.engine}, language ${result.language} (${file})`);
  console.log(
    `  noise: ${result.noiseSource}; ${result.rows.length} clips; median ${median(result.rows.map((r) => r.seconds)).toFixed(2)} s for one clip`,
  );
  for (const [rule, normalize] of Object.entries(JAPANESE_RULES)) {
    console.log(`\n  RULE: ${rule}`);
    const rows = result.rows.map((row) => ({
      ...row,
      outcome: japaneseOutcome(row, names, normalize),
    }));
    for (const [form, title] of Object.entries(result.forms)) {
      const inForm = rows.filter((row) => row.form === form);
      const correct = inForm.filter((row) => row.set === "phrase");
      const near = inForm.filter((row) => row.set === "near");
      const matched = (set) =>
        set.filter((row) => row.outcome === "matched").length;
      console.log(`\n  Form ${form}: ${title}, as in "${correct[0]?.target}"`);
      console.log(
        `    correct phrases matched: ${share(matched(correct), correct.length)}`,
      );
      console.log(`      ${tally(correct, level).join("; ")}`);
      console.log(
        `      ${tally(
          correct.filter((row) => row.noise !== null),
          (row) => `${row.noise} at ${level(row)}`,
        ).join("; ")}`,
      );
      console.log(`      ${tally(correct, (row) => row.card).join("; ")}`);
      console.log(
        `      ${tally(correct, (row) => row.voice.split(" ")[0]).join("; ")}`,
      );
      const misses = {};
      const heard = {};
      for (const row of correct.filter((r) => r.outcome !== "matched")) {
        const miss = japaneseMiss(row, normalize);
        misses[miss] = (misses[miss] ?? 0) + 1;
        const key = `"${row.target}" -> "${row.keptText}"`;
        heard[key] = (heard[key] ?? 0) + 1;
      }
      for (const [miss, count] of Object.entries(misses))
        console.log(`      not matched, ${miss}: ${count}`);
      const forms = Object.entries(heard).sort((a, b) => b[1] - a[1]);
      for (const [key, count] of forms.slice(0, HEARD_LINES))
        console.log(`        ${count} x ${key}`);
      if (forms.length > HEARD_LINES)
        console.log(`        and ${forms.length - HEARD_LINES} other texts`);
      console.log(
        `    near misses matched: ${share(matched(near), near.length)}`,
      );
      console.log(`      ${tally(near, level).join("; ")}`);
      console.log(`      ${tally(near, (row) => row.kind).join("; ")}`);
      for (const row of near.filter((r) => r.outcome === "matched"))
        console.log(
          `      ACCEPTED NEAR MISS (${row.kind}): said "${row.spoken}", heard "${row.text}", kept "${row.keptText}", card phrase "${row.target}", ${row.voice}, ${level(row)}${row.noise === null ? "" : ` of ${row.noise}`}`,
        );
    }
  }
}

const HEARD_LINES = 12;
const level = (row) => (row.level === null ? "quiet" : `${row.level} dB`);
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

const GOOD = {
  phrase: ["matched"],
  near: ["refused", "to the agent", "dropped"],
  stop: ["stop", "stop while a turn runs"],
  command: ["to the agent"],
  far: ["to the agent"],
  list: ["to the agent"],
  room: ["dropped"],
};
const mean = (values) =>
  values.length === 0
    ? null
    : values.reduce((sum, value) => sum + value, 0) / values.length;

function measures(result, rows, overWait) {
  const of = (...sets) => rows.filter((row) => sets.includes(row.set));
  const good = (row) => GOOD[row.set].includes(row.outcome);
  const commands = of("command", "far");
  return {
    engine: result.engine,
    roomClipsSent: of("room").filter((row) => !good(row)).length,
    roomClips: of("room").length,
    commandsLost: commands.filter((row) => !good(row)).length,
    commands: commands.length,
    commandWords: mean(commands.map((row) => row.wordScore)),
    namesRight: commands.reduce((sum, row) => sum + row.namesRight, 0),
    namesWanted: commands.reduce((sum, row) => sum + row.namesWanted, 0),
    phrasesMatched: of("phrase").filter(good).length,
    phrases: of("phrase").length,
    nearMissesMatched: of("near").filter((row) => row.outcome === "matched")
      .length,
    stopsHeard: of("stop").filter(good).length,
    stops: of("stop").length,
    listsKept: of("list").filter(good).length,
    lists: of("list").length,
    clipsOverTheWait: rows.filter(overWait).length,
  };
}

const human = [];
for (const file of process.argv.slice(2)) {
  const result = JSON.parse(readFileSync(file, "utf8"));
  if (result.bank === "ja") {
    reportJapanese(result, file);
    continue;
  }
  const names = result.vocabulary.split(", ");
  const rows = result.rows.map((row) => ({
    ...row,
    outcome: outcome(row, names, result.engine),
  }));
  const overWait = (row) =>
    row.seconds * 1000 >
    voice.voiceMacDeadlineMs(result.engine, row.audioSeconds);
  console.log(`\n${result.engine} (${file})`);
  console.log(
    `  first call ${result.firstCallSeconds.toFixed(2)} s, median ${median(rows.map((r) => r.seconds)).toFixed(2)} s,` +
      ` ${rows.filter(overWait).length} of ${rows.length} clips over the Portal's wait`,
  );
  for (const set of Object.keys(GOOD)) {
    const inSet = rows.filter((row) => row.set === set);
    if (inSet.length === 0) continue;
    const levels = [...new Set(inSet.map(level))];
    const counts = levels.map((name) => {
      const at = inSet.filter((row) => level(row) === name);
      const tally = {};
      for (const row of at) tally[row.outcome] = (tally[row.outcome] ?? 0) + 1;
      return `${name}: ${Object.entries(tally)
        .map(([key, count]) => `${count} ${key}`)
        .join(", ")} (of ${at.length})`;
    });
    console.log(`  ${set}\n    ${counts.join("\n    ")}`);
    const words = ["command", "far", "list"].includes(set)
      ? mean(inSet.map((row) => row.wordScore))
      : null;
    if (words !== null)
      console.log(`    words heard: ${(words * 100).toFixed(1)}%`);
    const wrong = inSet.filter((row) => !GOOD[set].includes(row.outcome));
    const heard = {};
    for (const row of wrong) {
      const key = `${row.kind} -> "${row.keptText}" (${row.outcome})`;
      heard[key] = (heard[key] ?? 0) + 1;
    }
    for (const [key, count] of Object.entries(heard).sort(
      (a, b) => b[1] - a[1],
    ))
      console.log(`      ${count} x ${key}`);
  }
  const stopForms = {};
  for (const row of rows.filter((r) => r.set === "stop"))
    stopForms[`${row.kind}: "${row.keptText}"`] =
      (stopForms[`${row.kind}: "${row.keptText}"`] ?? 0) + 1;
  console.log(
    `  every form of "stop" and "cancel": ${JSON.stringify(stopForms)}`,
  );
  if (result.session !== undefined) {
    const misses = {};
    for (const miss of result.misses)
      misses[`${miss.set} ${miss.event}`] =
        (misses[`${miss.set} ${miss.event}`] ?? 0) + 1;
    console.log(
      `  prompts where the device sent nothing: ${JSON.stringify(misses)}`,
    );
    human.push(measures(result, rows, overWait));
  }
}

const whisper = human.find((m) => m.engine === "whisper-large-v3-turbo");
const qwen3 = human.find((m) => m.engine === "qwen3-asr-1.7b");
if (whisper !== undefined && qwen3 !== undefined) {
  console.log("\nThe D5 rule (Plan 82C Phase 3), Qwen3-ASR against Whisper");
  console.log(JSON.stringify({ whisper, qwen3 }, null, 1));
  const checks = [
    [
      "no more room clips sent",
      qwen3.roomClips === 0
        ? null
        : qwen3.roomClipsSent <= whisper.roomClipsSent,
    ],
    ["no more commands lost", qwen3.commandsLost <= whisper.commandsLost],
    [
      "no fewer approval phrases matched",
      qwen3.phrasesMatched >= whisper.phrasesMatched,
    ],
    ["no near miss matched", qwen3.nearMissesMatched === 0],
    ["no fewer stop words heard", qwen3.stopsHeard >= whisper.stopsHeard],
    ["no clip after the Portal's wait", qwen3.clipsOverTheWait === 0],
    ["no fewer words heard", qwen3.commandWords >= whisper.commandWords],
  ];
  for (const [name, passed] of checks)
    console.log(
      `  ${passed === null ? "WAIT (no room sound)" : passed ? "pass" : "FAIL"} ${name}`,
    );
  console.log(
    checks.some(([, passed]) => passed === false)
      ? "D5: Qwen3-ASR does not pass. Whisper stays the default."
      : checks.some(([, passed]) => passed === null)
        ? "D5: not decided. Record the shop's sound (voice-recorder.html?only=room) and run the bench again."
        : "D5: Qwen3-ASR passes on these recordings. The week of device counts comes next.",
  );
}
