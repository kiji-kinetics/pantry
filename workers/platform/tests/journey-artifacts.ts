import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { Response, type Request } from "miniflare";

const OUTPUT = join(
  resolve(dirname(fileURLToPath(import.meta.url)), "../../.."),
  "output",
);
const ARTIFACT_PATH =
  /^[a-z0-9][a-z0-9-]*(?:\/[a-z0-9][a-z0-9-]*)*\.(json|zip|pdf|jpg)$/u;

export async function writeJourneyArtifact(
  request: Request,
): Promise<Response> {
  const path = new URL(request.url).pathname.slice(1);
  const kind = ARTIFACT_PATH.exec(path)?.[1];
  if (request.method !== "PUT" || kind === undefined)
    return new Response(
      "An artifact is a PUT of one JSON, ZIP, PDF or JPEG file.",
      {
        status: 400,
      },
    );
  const file = normalize(join(OUTPUT, path));
  if (!file.startsWith(`${OUTPUT}/`))
    return new Response("The artifact path leaves output/.", { status: 400 });
  mkdirSync(dirname(file), { recursive: true });
  if (kind !== "json")
    writeFileSync(file, new Uint8Array(await request.arrayBuffer()));
  else {
    const value: unknown = await request.json();
    writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
  }
  return new Response(JSON.stringify({ file }), {
    headers: { "content-type": "application/json" },
  });
}
