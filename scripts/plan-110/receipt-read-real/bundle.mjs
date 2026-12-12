// Bundles the photos, their truth and the recorded answers of one model.
import { readFileSync, writeFileSync } from "node:fs";
const [, , dir, answers, model, out] = process.argv;
const truth = JSON.parse(readFileSync(`${dir}/truth.json`, "utf8"));
const knownShops = [
  ["スーパーみどり 東町店", "purchases"],
  ["コンビニ ルミエ 駅前店", "supplies"],
  ["製菓材料のサクラ", "purchases"],
  ["ドラッグ ひかり 本店", "supplies"],
  ["かっぱ道具店", "supplies"],
  ["牛乳販売店 あおば", "purchases"],
  ["100円ショップ ポポ", "supplies"],
  ["八百屋 まるやま", "purchases"],
  ["フルーツのはやし", "purchases"],
  ["酒井商店", "purchases"],
].map(([name, accountCode]) => ({ name, accountCode }));
const receipts = truth.receipts.map((t) => {
  const raw = JSON.parse(
    readFileSync(
      `${answers}/${model}/${t.file.replace(".jpg", ".json")}`,
      "utf8",
    ),
  );
  let answer = "";
  try {
    answer = JSON.parse(raw.stdout).result.trim();
  } catch {
    answer = "";
  }
  return {
    truth: t,
    photo: readFileSync(`${dir}/${t.file}`).toString("base64"),
    answer,
  };
});
writeFileSync(
  out,
  JSON.stringify({ model, today: truth.today, knownShops, receipts }),
);
console.log(
  receipts.length,
  receipts.filter((r) => r.answer.startsWith("{")).length,
);
