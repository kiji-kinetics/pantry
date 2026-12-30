import { createWriteStream, mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { dirname } from "node:path";
import { parseArgs } from "node:util";

const REQUEST_BYTES_MAX = 16_777_216;

export async function startReceiver({ out, port = 0 }) {
  mkdirSync(dirname(out), { recursive: true });
  const file = createWriteStream(out, { flags: "a" });
  const server = createServer(async (request, response) => {
    if (request.method !== "POST" || request.url !== "/v1/traces") {
      response.writeHead(404).end();
      return;
    }
    try {
      const chunks = [];
      let received = 0;
      for await (const chunk of request) {
        received += chunk.length;
        if (received > REQUEST_BYTES_MAX) {
          response.writeHead(413, { connection: "close" }).end();
          return;
        }
        chunks.push(chunk);
      }
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      if (!Array.isArray(body.resourceSpans)) throw new Error("no spans");
      if (body.resourceSpans.length > 0)
        file.write(`${JSON.stringify(body)}\n`);
      response.writeHead(200, { "content-type": "application/json" }).end("{}");
    } catch {
      response.writeHead(400).end();
    }
  });
  server.keepAliveTimeout = 0;
  server.requestTimeout = 0;
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  return {
    endpoint: `http://127.0.0.1:${server.address().port}`,
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      await new Promise((resolve) => file.end(resolve));
    },
  };
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      out: { type: "string" },
      port: { type: "string", default: "4318" },
    },
  });
  if (values.out === undefined) throw new Error("--out names the file");
  const receiver = await startReceiver({
    out: values.out,
    port: Number(values.port),
  });
  console.log(`OTLP receiver on ${receiver.endpoint}/v1/traces`);
}
