#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import process from "node:process";
import { gzipSync } from "node:zlib";

const [archive, edition] = process.argv.slice(2);
if (archive === undefined || !/^\d{4}-\d{2}-\d{2}$/u.test(edition ?? ""))
  throw new Error("Give the archive and its date, as yyyy-mm-dd.");

const csv = execFileSync("unzip", ["-p", archive], {
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
});

function townsOf(name) {
  if (
    name === "以下に掲載がない場合" ||
    /の次に.*番地/u.test(name) ||
    /（(?:[０-９\d]+階|地階・階層不明)）/u.test(name)
  )
    return [];
  if (name.length > 2 && name.endsWith("一円")) return [];
  return name
    .replace(/（.*）/u, "")
    .split("、")
    .filter((town) => town.length > 0);
}

const prefixes = {};
let codes = 0;
for (const line of csv.replace(/^\uFEFF/u, "").split(/\r?\n/u)) {
  if (line.length === 0) continue;
  const cells = line.split(",").map((cell) => cell.replace(/^"|"$/gu, ""));
  const [, , code, , , , area, locality, name] = cells;
  if (cells.length !== 15 || !/^\d{7}$/u.test(code))
    throw new Error(`The list has another format: ${line}`);
  const file = (prefixes[code.slice(0, 3)] ??= { cities: [], codes: {} });
  let city = file.cities.findIndex(
    ([cityArea, cityName]) => cityArea === area && cityName === locality,
  );
  if (city === -1) city = file.cities.push([area, locality]) - 1;
  const suffix = code.slice(3);
  if (file.codes[suffix] === undefined) codes += 1;
  const places = (file.codes[suffix] ??= []);
  let place = places.find(([index]) => index === city);
  if (place === undefined) {
    place = [city];
    places.push(place);
  }
  for (const town of townsOf(name)) if (!place.includes(town)) place.push(town);
}
if (codes < 100_000) throw new Error(`The list has only ${codes} codes.`);

const target = new URL("../data/japan-postal-codes.json.gz", import.meta.url);
const packed = gzipSync(JSON.stringify({ edition, prefixes }), { level: 9 });
writeFileSync(target, packed);
process.stdout.write(
  `${codes} codes in ${Object.keys(prefixes).length} files, ${packed.length} bytes\n`,
);
