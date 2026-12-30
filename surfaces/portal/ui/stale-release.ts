const RELOADED_RELEASE_KEY = "pantry:stale-release-reload";
const SERVED_RELEASE_TIMEOUT_MS = 5_000;

export async function reloadForNewRelease(error: unknown): Promise<boolean> {
  const loaded = releaseOf(document);
  if (loaded === null) return false;
  const served = await servedRelease();
  if (served === null) return false;
  if (served === loaded && !isCodeLoadError(error)) return false;
  const reload = `${loaded} ${served}`;
  try {
    if (window.sessionStorage.getItem(RELOADED_RELEASE_KEY) === reload)
      return false;
    window.sessionStorage.setItem(RELOADED_RELEASE_KEY, reload);
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}

function isCodeLoadError(error: unknown): boolean {
  return (
    error instanceof Error &&
    /dynamically imported module|Importing a module script failed|Unable to preload CSS/iu.test(
      error.message,
    )
  );
}

async function servedRelease(): Promise<string | null> {
  try {
    const response = await fetch("/portal", {
      cache: "no-store",
      headers: { accept: "text/html" },
      signal: AbortSignal.timeout(SERVED_RELEASE_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    return releaseOf(
      new DOMParser().parseFromString(await response.text(), "text/html"),
    );
  } catch {
    return null;
  }
}

function releaseOf(page: Document): string | null {
  for (const script of page.querySelectorAll<HTMLScriptElement>(
    'script[type="module"][src]',
  )) {
    const path = new URL(script.getAttribute("src") ?? "", window.location.href)
      .pathname;
    if (path.startsWith("/assets/")) return path;
  }
  return null;
}
