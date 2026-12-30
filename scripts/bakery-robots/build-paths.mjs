import { existsSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";

function spellings(path) {
  const absolute = resolve(path);
  const real = existsSync(absolute) ? realpathSync(absolute) : absolute;
  return [...new Set([absolute, real])];
}

export function rustRemapFlags(workspace) {
  const map = (from, to) =>
    spellings(from).map((path) => `--remap-path-prefix=${path}=${to}`);
  return [
    ...map(homedir(), "~"),
    ...["CARGO_HOME", "RUSTUP_HOME"]
      .filter((name) => process.env[name])
      .flatMap((name) => map(process.env[name], `~/${name.toLowerCase()}`)),
    ...map(workspace, "."),
  ];
}

export function cPrefixMapFlags(folders) {
  return Object.entries(folders)
    .flatMap(([to, from]) =>
      spellings(from).map((path) => `-ffile-prefix-map=${path}=${to}`),
    )
    .join(" ");
}

export function localFolders(workspace, extra = []) {
  return [
    ...new Set(
      [homedir(), workspace, tmpdir(), ...extra]
        .flatMap((path) => spellings(path))
        .filter((path) => path !== "/tmp" && path !== "/private/tmp"),
    ),
  ];
}

export function refuseLocalPaths(directory, folders) {
  const files = readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
  const found = [];
  for (const file of files) {
    const bytes = readFileSync(file);
    for (const folder of folders)
      if (bytes.includes(Buffer.from(folder)))
        found.push(`${relative(directory, file)} names ${folder}`);
  }
  if (found.length > 0)
    throw new Error(
      `The build holds local paths, so it cannot be a bundle:\n  ${found.join("\n  ")}`,
    );
  return files.length;
}
