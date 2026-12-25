/** The first address of the docs. Old bookmarks and the Portal before its next release use it. */
const OLD_HOST = "docs.pantry.kiji.sh";
const HOST = "docs.kiji.sh";

type DocsEnv = {
  readonly ASSETS: { fetch(request: Request): Promise<Response> };
};

/**
 * Sends the old host to the same page of the new one. `_redirects` cannot do
 * this, because it tests only the path. Every other request is a static file,
 * and `_redirects` still applies to it.
 *
 * @public The Workers runtime reads this export (`main` of wrangler.jsonc).
 */
export default {
  async fetch(request: Request, env: DocsEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.hostname !== OLD_HOST) return env.ASSETS.fetch(request);
    url.protocol = "https:";
    url.host = HOST;
    return Response.redirect(url.href, 301);
  },
};
