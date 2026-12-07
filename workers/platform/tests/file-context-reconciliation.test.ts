import { describe, expect, it } from "vitest";

import { observeFileGrantScope } from "@kiji-kinetics/agent/context/files/reconciliation";

describe("file context reconciliation cursors", () => {
  it("revalidates exact Drive files when the cursor has unrelated changes", async () => {
    const fetcher = new SequenceFetcher([
      Response.json({
        changes: [{ fileId: "other-file", removed: true }],
        newStartPageToken: "page-2",
      }),
      Response.json(googleDriveFile()),
    ]);

    const result = await observeFileGrantScope(
      {
        kind: "gdrive_file",
        providerFileId: "drive-file-1",
        name: "recipe.md",
      },
      { kind: "google_drive", accessToken: "token" },
      { kind: "gdrive", pageToken: "page-1" },
      fetcher.fetch.bind(fetcher),
    );

    expect(result).toMatchObject({
      ok: true,
      value: {
        kind: "snapshot",
        cursor: { kind: "gdrive", pageToken: "page-2" },
        files: [{ providerFileId: "drive-file-1", displayName: "recipe.md" }],
      },
    });
    expect(fetcher.requests.map(requestPath)).toEqual([
      "/drive/v3/changes",
      "/drive/v3/files/drive-file-1",
    ]);
  });

  it("turns a removed Drive file into an empty current snapshot", async () => {
    const fetcher = new SequenceFetcher([
      Response.json({
        changes: [{ fileId: "drive-file-1", removed: true }],
        newStartPageToken: "page-2",
      }),
      Response.json({ error: { code: 404 } }, { status: 404 }),
    ]);

    await expect(
      observeFileGrantScope(
        {
          kind: "gdrive_file",
          providerFileId: "drive-file-1",
          name: "recipe.md",
        },
        { kind: "google_drive", accessToken: "token" },
        { kind: "gdrive", pageToken: "page-1" },
        fetcher.fetch.bind(fetcher),
      ),
    ).resolves.toEqual({
      ok: true,
      value: {
        kind: "snapshot",
        cursor: { kind: "gdrive", pageToken: "page-2" },
        files: [],
      },
    });
  });
});

class SequenceFetcher {
  readonly requests: Request[] = [];

  constructor(private readonly responses: Response[]) {}

  async fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    this.requests.push(new Request(input, init));
    const response = this.responses.shift();
    if (response === undefined) throw new Error("missing fixture response");
    return response;
  }
}

function googleDriveFile(): Readonly<Record<string, unknown>> {
  return {
    id: "drive-file-1",
    name: "recipe.md",
    mimeType: "text/markdown",
    size: "6",
    version: "7",
    modifiedTime: "2026-08-29T00:00:00.000Z",
    headRevisionId: "head-7",
    trashed: false,
    webViewLink: "https://drive.google.com/file/d/drive-file-1/view",
    parents: ["folder-1"],
  };
}

function requestPath(request: Request | undefined): string {
  if (request === undefined) throw new Error("missing request");
  return new URL(request.url).pathname;
}
