import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { errorMessage } from "../../packages/std/src/index.ts";

export function isMainModule(moduleUrl, entryPath) {
  return (
    typeof entryPath === "string" &&
    fileURLToPath(moduleUrl) === resolve(entryPath)
  );
}

export function handleFatalError(error) {
  console.error(errorMessage(error));
  process.exitCode = 1;
}

export function requiredLocalEnv(name) {
  const value = process.env[name]?.trim() ?? "";
  if (value.length === 0) {
    throw new Error(`${name} is required in .env.local`);
  }
  return value;
}
