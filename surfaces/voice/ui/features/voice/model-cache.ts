const CACHE_NAME = "pantry-voice-v1";

export async function cachedBytes(url: string): Promise<ArrayBuffer> {
  const cache = await caches.open(CACHE_NAME);
  const stored = await cache.match(url);
  if (stored !== undefined && !isPortalPage(stored))
    return stored.arrayBuffer();
  const response = await fetch(url);
  if (!response.ok || isPortalPage(response))
    throw new Error(`Voice file ${url} is missing (${response.status})`);
  await cache.put(url, response.clone());
  return response.arrayBuffer();
}

function isPortalPage(response: Response): boolean {
  return response.headers.get("content-type")?.startsWith("text/html") === true;
}

export async function keepOnlyVoiceFiles(
  urls: readonly string[],
): Promise<void> {
  const cache = await caches.open(CACHE_NAME);
  const keep = new Set(urls.map((url) => new URL(url, location.href).href));
  const stale = (await cache.keys()).filter(
    (request) => !keep.has(request.url),
  );
  await Promise.all(stale.map((request) => cache.delete(request)));
}

export async function deleteVoiceModels(): Promise<void> {
  await caches.delete(CACHE_NAME);
}
