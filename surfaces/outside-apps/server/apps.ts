const APPS = {
  claude: { name: "Claude" },
  claude_code: { name: "Claude Code" },
  chatgpt: { name: "ChatGPT" },
  codex: { name: "Codex" },
  antigravity: { name: "Antigravity" },
} as const satisfies Readonly<Record<string, Readonly<{ name: string }>>>;

export type OutsideAppId = keyof typeof APPS;

export function isOutsideAppId(value: unknown): value is OutsideAppId {
  return typeof value === "string" && Object.hasOwn(APPS, value);
}

export function outsideAppName(app: OutsideAppId): string {
  return APPS[app].name;
}

const CLIENT_DOCUMENTS: ReadonlyMap<string, OutsideAppId> = new Map([
  ["https://claude.ai/oauth/mcp-oauth-client-metadata", "claude"],
  ["https://claude.ai/oauth/claude-code-client-metadata", "claude_code"],
  ["https://chatgpt.com/oauth/client.json", "chatgpt"],
  ["https://chatgpt.com/oauth/codex/client.json", "codex"],
  ["https://antigravity.google/oauth/client-metadata.json", "antigravity"],
]);
const CHATGPT_CONNECTOR =
  /^https:\/\/chatgpt\.com\/oauth\/[\w-]{1,100}\/client\.json$/u;

export function outsideAppOf(clientId: string): OutsideAppId | null {
  return (
    CLIENT_DOCUMENTS.get(clientId) ??
    (CHATGPT_CONNECTOR.test(clientId) ? "chatgpt" : null)
  );
}
