import guitionModule from "../../guition.wasm?module";
import { createGuition, guitionImports, renderGuition } from "../../guition";
import {
  ensurePanelLan,
  gatewayGrants,
  localEndpoint,
  type PanelEndpoint,
  type PanelGrant,
} from "./panel-lan";
import type { DeviceRecord } from "../store";
import type { PlacedActorRpc } from "@kiji-kinetics/actor-runtime/actors/actor-stubs";
import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import {
  panelFact,
  parseLayout,
  initialLayoutId,
  hasOverlap,
  sourceOf,
  type Layout,
  type PanelFeed,
  type PanelFact,
  type Panel,
  type PanelWorkspace,
} from "@kiji-kinetics/control-api/portal/touchscreen";
import { readKitchenDeviceViews } from "../views";
import { readMeasures } from "../history";

type Authorization = Readonly<{ id: string; hash: string }>;
export type PanelCommand =
  | { kind: "workspace"; layoutId: string }
  | { kind: "version"; layoutId: string; draft: number }
  | {
      kind: "save";
      layoutId: string;
      name: string;
      expected: number;
      widgets: Layout;
    }
  | ({ kind: "pair"; name: string } & Authorization)
  | { kind: "remove"; id: string }
  | {
      kind: "publish";
      id: string;
      layoutId: string;
      draft: number;
      expected: number;
    }
  | { kind: "rename"; id: string; name: string; expectedName: string }
  | { kind: "identify"; id: string; key: string }
  | { kind: "grants"; gatewayId: string; endpoint: PanelEndpoint }
  | ({
      kind: "feed";
      firmware: string | null;
      localHash: string | null;
    } & Authorization)
  | ({ kind: "ack"; revision: number } & Authorization);

type Reply =
  | { kind: "workspace"; workspace: PanelWorkspace }
  | { kind: "saved"; revision: number }
  | { kind: "version"; widgets: Layout }
  | { kind: "grants"; grants: PanelGrant[] }
  | { kind: "feed"; feed: PanelFeed; local: PanelEndpoint | null }
  | {
      kind: "refused";
      code:
        | "panel_changed"
        | "panel_missing"
        | "panel_invalid"
        | "panel_limit"
        | "layout_name_taken"
        | "layout_limit";
    };

type PanelActor = PlacedActorRpc & {
  touchscreenCommand(
    organisationId: OrganisationId,
    command: PanelCommand,
  ): Promise<Reply>;
};
export async function panelCommand(
  env: Env,
  organisationId: OrganisationId,
  command: PanelCommand,
): Promise<Reply> {
  const actor = await requireActiveOrganisationActor<PanelActor>({
    env,
    organisationId,
    now: Date.now(),
  });
  return actor.touchscreenCommand(organisationId, command);
}

function storedWidgets(json: string) {
  const widgets = parseLayout(JSON.parse(json));
  if (!widgets) throw new Error("Invalid stored panel layout");
  return [...widgets];
}
function publishedWidgets(sql: SqlStorage, layoutId: string, revision: number) {
  const row = sql
    .exec<{ widgets: string }>(
      "SELECT widgets FROM panel_version WHERE layout_id=? AND draft=?",
      layoutId,
      revision,
    )
    .toArray()[0];
  return row ? storedWidgets(row.widgets) : null;
}

function draft(sql: SqlStorage, layoutId: string) {
  const row = sql
    .exec<{ name: string; revision: number; widgets: string }>(
      "SELECT name, revision, widgets FROM panel_layout WHERE id=?",
      layoutId,
    )
    .toArray()[0];
  if (!row) return null;
  return {
    layoutId,
    name: row.name,
    revision: row.revision,
    widgets: storedWidgets(row.widgets),
  };
}

function ensureLayouts(sql: SqlStorage) {
  sql.exec(
    "CREATE TABLE IF NOT EXISTS panel_layout(id TEXT PRIMARY KEY,name TEXT NOT NULL UNIQUE COLLATE NOCASE,revision INTEGER NOT NULL,widgets TEXT NOT NULL)",
  );
  sql.exec(
    "CREATE TABLE IF NOT EXISTS panel_version(layout_id TEXT NOT NULL,draft INTEGER NOT NULL,widgets TEXT NOT NULL,PRIMARY KEY(layout_id,draft))",
  );
  sql.exec(
    "CREATE TABLE IF NOT EXISTS panel_assignment(panel_id TEXT PRIMARY KEY,layout_id TEXT NOT NULL,draft INTEGER NOT NULL)",
  );
  if (
    !sql
      .exec(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='panel_draft'",
      )
      .toArray().length
  )
    return;
  sql.exec(
    "INSERT OR IGNORE INTO panel_layout SELECT ?, 'Bench', revision, widgets FROM panel_draft",
    initialLayoutId,
  );
  sql.exec(
    "INSERT OR IGNORE INTO panel_version SELECT ?, revision, widgets FROM touchscreen WHERE revision>0",
    initialLayoutId,
  );
  sql.exec(
    "INSERT OR IGNORE INTO panel_assignment SELECT id, ?, revision FROM touchscreen WHERE revision>0",
    initialLayoutId,
  );
  sql.exec("DROP TABLE panel_draft");
}

function workspace(
  sql: SqlStorage,
  layoutId: string,
  contacts: ReadonlyMap<string, number>,
  now: number,
): Reply {
  const layouts = sql
    .exec<{ layoutId: string; name: string; revision: number }>(
      "SELECT id AS layoutId,name,revision FROM panel_layout ORDER BY name,id",
    )
    .toArray();
  if (!layouts.some((item) => item.layoutId === initialLayoutId))
    layouts.unshift({ layoutId: initialLayoutId, name: "Bench", revision: 0 });
  const current =
    draft(sql, layoutId) ??
    (layoutId === initialLayoutId
      ? { layoutId, name: "Bench", revision: 0, widgets: [] }
      : null);
  if (!current) return missing;
  const versions = sql
    .exec<{ draft: number }>(
      "SELECT draft FROM panel_version WHERE layout_id=? ORDER BY draft DESC LIMIT 20",
      layoutId,
    )
    .toArray()
    .map((row) => row.draft);
  const assignments = new Map(
    sql
      .exec<{ panel_id: string; layout_id: string; draft: number }>(
        "SELECT panel_id,layout_id,draft FROM panel_assignment",
      )
      .toArray()
      .map((item) => [
        item.panel_id,
        { layoutId: item.layout_id, draft: item.draft },
      ]),
  );
  const panels = sql
    .exec<ScreenRow>(
      `SELECT id,name,revision,applied,coalesce(identify_until,0) AS identifyUntil,
           last_seen_at AS lastSeen,firmware FROM touchscreen
           LEFT JOIN touchscreen_presence USING(id) ORDER BY name,id`,
    )
    .toArray()
    .map((panel) => ({
      ...visiblePanel(panel, contacts, now),
      assignment: assignments.get(panel.id) ?? null,
    }));
  return {
    kind: "workspace",
    workspace: { layouts, draft: { ...current, versions }, panels },
  };
}
type ScreenRow = {
  id: string;
  name: string;
  revision: number;
  applied: number;
  identifyUntil: number;
  lastSeen: number | null;
  firmware: string | null;
};

const CONTACT_TIMEOUT_MS = 60_000;
const CONTACT_CHECKPOINT_MS = 15 * 60_000;
const IDENTIFY_MS = 45_000;

function visiblePanel(
  row: ScreenRow,
  contacts: ReadonlyMap<string, number>,
  now: number,
): Pick<
  Panel,
  "id" | "name" | "revision" | "applied" | "contact" | "identifyUntil"
> {
  const { lastSeen, firmware, ...panel } = row;
  const at = contacts.get(row.id) ?? lastSeen;
  if (at === null) return { ...panel, contact: { kind: "never" } };
  const kind = now - at < CONTACT_TIMEOUT_MS ? "online" : "offline";
  return { ...panel, contact: { kind, at, firmware } };
}

function noteContact(
  sql: SqlStorage,
  contacts: Map<string, number>,
  id: string,
  firmware: string | null,
  checkpoint: Pick<ScreenRow, "lastSeen" | "firmware">,
  now: number,
) {
  contacts.set(id, now);
  if (
    checkpoint.lastSeen !== null &&
    now - checkpoint.lastSeen < CONTACT_CHECKPOINT_MS &&
    checkpoint.firmware === firmware
  )
    return;
  sql.exec(
    `INSERT INTO touchscreen_presence (id, last_seen_at, firmware) VALUES (?,?,?)
     ON CONFLICT(id) DO UPDATE SET last_seen_at=excluded.last_seen_at, firmware=excluded.firmware`,
    id,
    now,
    firmware,
  );
}

function release(sql: SqlStorage, auth: Authorization) {
  return sql
    .exec<{
      revision: number;
      widgets: string;
      name: string;
      identifyUntil: number;
      lastSeen: number | null;
      firmware: string | null;
    }>(
      `SELECT revision,widgets,name,last_seen_at AS lastSeen,firmware,coalesce(identify_until,0) AS identifyUntil
       FROM touchscreen LEFT JOIN touchscreen_presence USING(id) WHERE id=? AND token_hash=?`,
      auth.id,
      auth.hash,
    )
    .toArray()[0];
}
type FactResult = {
  valid: boolean;
  facts: PanelFact[];
  names: Map<string, string>;
  records: readonly DeviceRecord[];
};
async function panelFacts(
  env: Env,
  scope: OrganisationExecutionScope,
  widgets: Layout,
): Promise<FactResult> {
  const now = Date.now();
  const needsFleet = widgets.some((item) => sourceOf(item.content) !== null);
  const views = needsFleet
    ? await readKitchenDeviceViews(env, scope, { now, mayReadFaultText: false })
    : null;
  const needsSamples = widgets.some((item) => "binding" in item.content);
  const readings =
    views && needsSamples ? await readMeasures(env, scope, views, now) : null;
  const facts: PanelFact[] = [];
  const names = new Map<string, string>();
  let valid = true;
  for (const { content } of widgets) {
    if (content.kind === "text") {
      if (!content.text.trim()) valid = false;
      facts.push({ kind: "text" });
      continue;
    }
    if (content.kind === "timer") {
      facts.push({ kind: "timer" });
      continue;
    }
    const id = sourceOf(content);
    const device = views?.devices.find((row) => row.deviceId === id);
    if (
      !device ||
      device.enrollment === "revoked" ||
      device.enrollment === "pending"
    ) {
      valid = false;
      facts.push({ kind: "state", state: "missing" });
      continue;
    }
    if (content.kind === "status") names.set(device.deviceId, device.name);
    const binding = content.kind === "status" ? null : content.binding;
    const reading =
      binding?.kind === "measure"
        ? readings
            ?.get(device.deviceId)
            ?.find(
              (item) =>
                item.name === binding.name && item.unit === binding.unit,
            )
        : null;
    if (content.kind !== "status" && !reading) valid = false;
    facts.push(panelFact(device, content.kind, reading?.points));
  }
  return { facts, valid, names, records: views?.records.devices ?? [] };
}

const changed = { kind: "refused", code: "panel_changed" } as const;
const missing = { kind: "refused", code: "panel_missing" } as const;
export async function runPanelCommand(
  sql: SqlStorage,
  env: Env,
  scope: OrganisationExecutionScope,
  command: PanelCommand,
  contacts: Map<string, number>,
): Promise<Reply> {
  sql.exec(
    "CREATE TABLE IF NOT EXISTS touchscreen(id TEXT PRIMARY KEY,name TEXT NOT NULL,token_hash TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 0,applied INTEGER NOT NULL DEFAULT 0,widgets TEXT NOT NULL DEFAULT '[]')",
  );
  if (command.kind !== "feed" && command.kind !== "ack") ensureLayouts(sql);
  sql.exec(
    `CREATE TABLE IF NOT EXISTS touchscreen_presence(
      id TEXT PRIMARY KEY REFERENCES touchscreen(id) ON DELETE CASCADE,
      last_seen_at INTEGER, firmware TEXT, identify_until INTEGER, identify_key TEXT
    )`,
  );
  const now = Date.now();
  ensurePanelLan(sql);
  switch (command.kind) {
    case "grants":
      return {
        kind: "grants",
        grants: await gatewayGrants(
          sql,
          scope,
          command.gatewayId,
          command.endpoint,
        ),
      };
    case "workspace":
      return workspace(sql, command.layoutId, contacts, now);
    case "version": {
      const widgets = publishedWidgets(sql, command.layoutId, command.draft);
      return widgets ? { kind: "version", widgets } : missing;
    }
    case "save": {
      const current = draft(sql, command.layoutId);
      const json = JSON.stringify(command.widgets);
      if ((current?.revision ?? 0) !== command.expected) return changed;
      if (
        current?.name === command.name &&
        JSON.stringify(current.widgets) === json
      )
        return { kind: "saved", revision: current.revision };
      if (
        !current &&
        sql
          .exec<{ total: number }>(
            "SELECT count(*) AS total FROM panel_layout WHERE id<>?",
            initialLayoutId,
          )
          .one().total >= 39 &&
        command.layoutId !== initialLayoutId
      )
        return { kind: "refused", code: "layout_limit" };
      if (
        sql
          .exec(
            "SELECT 1 FROM panel_layout WHERE name=? AND id<>?",
            command.name,
            command.layoutId,
          )
          .toArray().length ||
        (command.layoutId !== initialLayoutId &&
          command.name.toLowerCase() === "bench" &&
          !draft(sql, initialLayoutId))
      )
        return { kind: "refused", code: "layout_name_taken" };
      const revision = command.expected + 1;
      sql.exec(
        "INSERT INTO panel_layout(id,name,revision,widgets) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,revision=excluded.revision,widgets=excluded.widgets",
        command.layoutId,
        command.name,
        revision,
        json,
      );
      return { kind: "saved", revision };
    }
    case "pair": {
      if (
        sql
          .exec<{ total: number }>("SELECT count(*) AS total FROM touchscreen")
          .one().total >= 40
      )
        return { kind: "refused", code: "panel_limit" };
      sql.exec(
        "INSERT INTO touchscreen(id,name,token_hash) VALUES(?,?,?)",
        command.id,
        command.name,
        command.hash,
      );
      return { kind: "saved", revision: 0 };
    }
    case "rename": {
      const row = sql
        .exec<{ name: string }>(
          "SELECT name FROM touchscreen WHERE id=?",
          command.id,
        )
        .toArray()[0];
      if (!row) return missing;
      if (row.name !== command.name) {
        if (row.name !== command.expectedName) return changed;
        sql.exec(
          "UPDATE touchscreen SET name=? WHERE id=?",
          command.name,
          command.id,
        );
      }
      return { kind: "saved", revision: 0 };
    }
    case "identify": {
      const row = sql
        .exec("SELECT id FROM touchscreen WHERE id=?", command.id)
        .toArray()[0];
      if (!row) return missing;
      sql.exec(
        `INSERT INTO touchscreen_presence(id,identify_until,identify_key) VALUES(?,?,?)
          ON CONFLICT(id) DO UPDATE SET identify_until=excluded.identify_until,identify_key=excluded.identify_key
          WHERE identify_key IS NOT excluded.identify_key`,
        command.id,
        now + IDENTIFY_MS,
        command.key,
      );
      return { kind: "saved", revision: 0 };
    }
    case "remove": {
      sql.exec("DELETE FROM panel_assignment WHERE panel_id=?", command.id);
      contacts.delete(command.id);
      sql.exec("DELETE FROM panel_access WHERE panel=?", command.id);
      sql.exec("DELETE FROM touchscreen WHERE id=?", command.id);
      return { kind: "saved", revision: 0 };
    }
    case "publish": {
      const current = draft(sql, command.layoutId);
      if (!current) return missing;
      if (current.revision !== command.draft) return changed;
      if (!current.widgets.length || hasOverlap(current.widgets))
        return { kind: "refused", code: "panel_invalid" };
      const { valid, names, facts } = await panelFacts(
        env,
        scope,
        current.widgets,
      );
      if (!valid) return { kind: "refused", code: "panel_invalid" };
      for (const widget of current.widgets) {
        const binding = widget.content;
        if (binding.kind === "status" && binding.deviceId && !widget.label) {
          widget.label = names.get(binding.deviceId)?.slice(0, 32) ?? "";
        }
      }
      const row = sql
        .exec<Pick<ScreenRow, "revision" | "name" | "firmware">>(
          "SELECT revision,name,firmware FROM touchscreen LEFT JOIN touchscreen_presence USING(id) WHERE id=?",
          command.id,
        )
        .toArray()[0];
      if (!row) return missing;
      if (
        draft(sql, command.layoutId)?.revision !== command.draft ||
        row.revision !== command.expected
      )
        return changed;
      if (
        sql
          .exec(
            "SELECT 1 FROM panel_assignment WHERE panel_id=? AND layout_id=? AND draft=?",
            command.id,
            command.layoutId,
            command.draft,
          )
          .toArray().length
      )
        return { kind: "saved", revision: row.revision };
      const revision = row.revision + 1;
      const widgets =
        publishedWidgets(sql, command.layoutId, command.draft) ??
        current.widgets;
      if (row.firmware !== "Pantry browser/1") {
        const feed = {
          name: row.name,
          revision,
          widgets,
          facts,
        };
        const instance = new WebAssembly.Instance(
          guitionModule,
          guitionImports,
        );
        if (!renderGuition(createGuition(instance), feed, now))
          return { kind: "refused", code: "panel_invalid" };
      }
      const snapshot = JSON.stringify(widgets);
      sql.exec(
        "INSERT OR IGNORE INTO panel_version(layout_id,draft,widgets) VALUES(?,?,?)",
        command.layoutId,
        command.draft,
        snapshot,
      );
      sql.exec(
        "DELETE FROM panel_version WHERE layout_id=? AND draft IN (SELECT draft FROM panel_version WHERE layout_id=? ORDER BY draft DESC LIMIT -1 OFFSET 20)",
        command.layoutId,
        command.layoutId,
      );
      sql.exec(
        "INSERT OR REPLACE INTO panel_assignment(panel_id,layout_id,draft) VALUES(?,?,?)",
        command.id,
        command.layoutId,
        command.draft,
      );
      sql.exec(
        "UPDATE touchscreen SET revision=?,widgets=? WHERE id=?",
        revision,
        snapshot,
        command.id,
      );
      return { kind: "saved", revision };
    }
    case "feed": {
      const row = release(sql, command);
      if (!row) return missing;
      noteContact(sql, contacts, command.id, command.firmware, row, now);
      const widgets = storedWidgets(row.widgets);
      const { facts, records } = await panelFacts(env, scope, widgets);
      const latest = release(sql, command);
      if (!latest) return missing;
      if (latest.revision !== row.revision) return changed;
      return {
        kind: "feed",
        local:
          command.localHash === null
            ? null
            : localEndpoint(
                sql,
                command.id,
                row.revision,
                command.localHash,
                widgets,
                records,
              ),
        feed: {
          panelId: command.id,
          name: latest.name,
          identifyUntil: latest.identifyUntil > now ? latest.identifyUntil : 0,
          revision: row.revision,
          widgets,
          facts,
        },
      };
    }
    case "ack": {
      const row = release(sql, command);
      if (!row) return missing;
      if (!row.revision || row.revision !== command.revision) return changed;
      sql.exec(
        "UPDATE touchscreen SET applied=? WHERE id=? AND applied<>?",
        command.revision,
        command.id,
        command.revision,
      );
      return { kind: "saved", revision: row.revision };
    }
  }
}
