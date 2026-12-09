/**
 * A release replaces the Portal's hashed code files. A tab opened before the
 * release still runs the old code. When it opens a page, it asks for an old
 * file, and the server answers with the Portal's HTML page, so the page
 * cannot load. Old code can also fail on an answer of the new server. A
 * reload gets the current release.
 *
 * A failed page asks the server which release it serves. The tab reloads
 * when the server serves another release than the tab runs. It also reloads
 * when the release is the same and a code file did not load: a release can
 * take some seconds to reach every server.
 *
 * The marker names the release that failed and the release that the server
 * served then. The tab reloads one time for each pair. If the reloaded page
 * fails for the same pair, a reload does not help, and the error page stays.
 */
const RELOADED_RELEASE_KEY = "pantry:stale-release-reload";
/** The server names its release within this time, or the tab does not reload. */
const SERVED_RELEASE_TIMEOUT_MS = 5_000;

/**
 * Reloads the page if a reload can repair `error`: one time for each pair of
 * the tab's release and the server's release. Answers whether it reloads.
 */
export async function reloadForNewRelease(error: unknown): Promise<boolean> {
  const loaded = releaseOf(document);
  if (loaded === null) return false;
  const served = await servedRelease();
  // Without an answer of the server, a reload shows no page.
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

/** Whether an error comes from a code file that the browser could not load. */
function isCodeLoadError(error: unknown): boolean {
  return (
    error instanceof Error &&
    /dynamically imported module|Importing a module script failed|Unable to preload CSS/iu.test(
      error.message,
    )
  );
}

/** The release that the server serves now, read from the Portal's page. */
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

/** The built entry file's name changes with each release; development has none. */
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
