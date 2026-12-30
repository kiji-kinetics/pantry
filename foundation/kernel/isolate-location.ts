import { RequestDeadline } from "./request-deadline";

const TRACE_URL = "https://www.cloudflare.com/cdn-cgi/trace";
const READ_TIMEOUT_MS = 3_000;
const WAIT_LIMIT_MS = READ_TIMEOUT_MS + 500;

let location: string | null = null;
let reading: Promise<void> | null = null;

export function isolateLocation(): string | null {
  return location;
}

export function startIsolateLocationRead(
  env: { readonly PANTRY_DEPLOYMENT_PROFILE?: string },
  context: { waitUntil(work: Promise<unknown>): void },
): void {
  if (
    location !== null ||
    reading !== null ||
    env.PANTRY_DEPLOYMENT_PROFILE !== "production"
  ) {
    return;
  }

  reading = readLocation();
  context.waitUntil(reading);
}

export async function readIsolateLocation(env: {
  readonly PANTRY_DEPLOYMENT_PROFILE?: string;
}): Promise<string | null> {
  if (
    location === null &&
    env.PANTRY_DEPLOYMENT_PROFILE === "production"
  ) {
    const current = (reading ??= readLocation());
    if (!(await settlesWithin(current, WAIT_LIMIT_MS)) && reading === current) {
      reading = null;
    }
  }

  return location;
}

async function settlesWithin(
  work: Promise<void>,
  limitMs: number,
): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<false>((done) => {
    timer = setTimeout(done, limitMs, false);
  });
  try {
    return await Promise.race([work.then(() => true as const), limit]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function readLocation(): Promise<void> {
  const deadline = new RequestDeadline(READ_TIMEOUT_MS);
  try {
    const response = await fetch(TRACE_URL, { signal: deadline.signal });

    if (response.ok) {
      location = locationCode(await response.text());
    }
  } catch {
  } finally {
    deadline.end();
    reading = null;
  }
}

function locationCode(trace: string): string | null {
  return /^colo=([A-Z0-9]{3,8})$/mu.exec(trace)?.[1] ?? null;
}
