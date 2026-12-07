import { beforeEach, describe, expect, it } from "vitest";
import { createServices, type Services } from "@/app/services";
import type { Database } from "@/db/executor";
import { migrations } from "@/db/migrations";
import { createFakeCloud, type FakeCloud } from "@/test/fake-hrana";
import { createTestDb } from "@/test/test-db";
import { hranaRemote, pipelineUrl, RemoteError, type Remote } from "./remote";
import {
  clearSyncedData,
  enqueueAll,
  linkRemote,
  localContentCount,
  pendingChanges,
  PUSH_BATCH,
  syncOnce,
  UpdateRequiredError,
} from "./sync-engine";

const SCHEMA = migrations.length;
const URL_A = "libsql://tf-account-a.turso.io";

interface Device {
  db: Database;
  s: Services;
  sync: () => ReturnType<typeof syncOnce>;
}

/**
 * Triggers stamp changes with the real clock, which on Windows ticks every ~15 ms; wait past a
 * tick so edits on different devices are clearly ordered.
 */
const tick = () => new Promise((r) => setTimeout(r, 20));

let cloud: FakeCloud;
let remote: Remote;

async function device(remoteId = URL_A): Promise<Device> {
  const db = await createTestDb();
  return {
    db,
    s: createServices(db),
    sync: () => syncOnce({ db, remote, remoteId, schemaVersion: SCHEMA }),
  };
}

const titles = async (d: Device) =>
  (await d.s.tasks.list({ includeArchived: true })).map((t) => t.title).sort();

beforeEach(() => {
  cloud = createFakeCloud();
  remote = hranaRemote({ url: URL_A, token: () => Promise.resolve("t"), fetch: cloud.fetch });
});

describe("remote client", () => {
  it("builds the HTTPS pipeline URL from the libsql URL", () => {
    expect(pipelineUrl("libsql://db-org.aws-eu-central-1.turso.io")).toBe(
      "https://db-org.aws-eu-central-1.turso.io/v2/pipeline",
    );
    expect(pipelineUrl("https://x.turso.io/")).toBe("https://x.turso.io/v2/pipeline");
  });

  it("creates its tables once and reports an empty cloud", async () => {
    await remote.ensureSchema();
    await remote.ensureSchema();
    expect(await remote.meta()).toEqual({ version: 0, schema: 0, liveRows: 0, taskRows: 0 });
  });

  it("keeps the newer copy of a row, whichever arrives first", async () => {
    await remote.ensureSchema();
    const row = { tbl: "tasks", rowId: "r1", device: "a" };
    await remote.push([{ ...row, data: '{"v":2}', changedAt: 200 }], 1);
    await remote.push([{ ...row, data: '{"v":1}', changedAt: 100 }], 1);
    const rows = await remote.pull(0, 10);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ data: '{"v":2}', changedAt: 200, version: 1 });
  });

  it("rolls back a whole push when one statement fails", async () => {
    await remote.ensureSchema();
    cloud.db.exec(
      "CREATE TRIGGER boom BEFORE INSERT ON tf_rows WHEN NEW.row_id = 'bad' BEGIN SELECT RAISE(ABORT, 'nope'); END",
    );
    await expect(
      remote.push(
        [
          { tbl: "tasks", rowId: "ok", data: "{}", changedAt: 1, device: "a" },
          { tbl: "tasks", rowId: "bad", data: "{}", changedAt: 1, device: "a" },
        ],
        1,
      ),
    ).rejects.toThrow(/nope/);
    expect(await remote.meta()).toMatchObject({ version: 0, liveRows: 0 });
  });

  it("reports network failures and rejected tokens distinctly", async () => {
    cloud.offline = true;
    const offline = await remote.meta().catch((e: unknown) => e);
    expect(offline).toBeInstanceOf(RemoteError);
    expect((offline as RemoteError).offline).toBe(true);

    cloud.offline = false;
    cloud.tokens.add("good");
    const denied = await remote.meta().catch((e: unknown) => e);
    expect((denied as RemoteError).unauthorized).toBe(true);
  });
});

describe("syncOnce", () => {
  it("uploads one device's data and downloads it on another", async () => {
    const a = await device();
    const project = await a.s.projects.create({ name: "Home" });
    const task = await a.s.tasks.create({ title: "Fix the sink", projectId: project.id });
    await a.s.activity.addNote(task.id, "Bought a washer");
    await a.s.tasks.setStatus(task.id, "completed");

    const up = await a.sync();
    expect(up.pushed).toBeGreaterThan(0);
    expect(await pendingChanges(a.db)).toBe(0);

    const b = await device();
    const down = await b.sync();
    expect(down.pulled).toBe(up.pushed);
    const copy = await b.s.tasks.get(task.id);
    expect(copy).toMatchObject({
      title: "Fix the sink",
      status: "completed",
      projectId: project.id,
    });
    // Search works on pulled rows (search_text is rebuilt locally).
    expect(JSON.stringify(await b.s.search.search("washer"))).toContain(task.id);
    // Applying pulled rows doesn't queue them to be pushed back.
    expect(await pendingChanges(b.db)).toBe(0);
  });

  it("doesn't pull a device's own pushes back when nobody else wrote", async () => {
    const a = await device();
    await a.s.tasks.create({ title: "One" });
    await a.sync();
    const again = await a.sync();
    expect(again).toEqual({ pulled: 0, pushed: 0, deferred: 0 });
  });

  it("merges edits to different tasks and keeps the later edit of the same task", async () => {
    const a = await device();
    const t1 = await a.s.tasks.create({ title: "Shared" });
    const t2 = await a.s.tasks.create({ title: "Other" });
    await a.sync();
    const b = await device();
    await b.sync();

    await a.s.tasks.update(t1.id, { title: "Edited on A" });
    await tick();
    await b.s.tasks.update(t1.id, { title: "Edited on B (later)" });
    await b.s.tasks.update(t2.id, { priority: "urgent" });
    await b.s.tasks.create({ title: "New on B" });

    await a.sync();
    await b.sync();
    await a.sync();

    for (const d of [a, b]) {
      expect((await d.s.tasks.get(t1.id))?.title).toBe("Edited on B (later)");
      expect((await d.s.tasks.get(t2.id))?.priority).toBe("urgent");
      expect(await titles(d)).toEqual(["Edited on B (later)", "New on B", "Other"]);
      expect(await pendingChanges(d.db)).toBe(0);
    }
  });

  it("a local edit made after the cloud's version survives a pull", async () => {
    const a = await device();
    const t = await a.s.tasks.create({ title: "v1" });
    await a.sync();
    const b = await device();
    await b.sync();

    await b.s.tasks.update(t.id, { title: "B early" });
    await b.sync();
    await tick();
    await a.s.tasks.update(t.id, { title: "A later, not yet synced" });
    // A pulls B's older edit first; its own later edit must win and then reach B.
    await a.sync();
    expect((await a.s.tasks.get(t.id))?.title).toBe("A later, not yet synced");
    await b.sync();
    expect((await b.s.tasks.get(t.id))?.title).toBe("A later, not yet synced");
  });

  it("an edit made while a push is in flight is pushed next time, not lost", async () => {
    const a = await device();
    const t = await a.s.tasks.create({ title: "v1" });
    const push = remote.push.bind(remote);
    let edited = false;
    remote.push = async (rows, schema) => {
      if (!edited) {
        edited = true;
        await a.s.tasks.update(t.id, { title: "v2, typed during the push" }); // same clock tick
      }
      return push(rows, schema);
    };
    await a.sync(); // pushes v1, then (same round) the edit made meanwhile
    expect(edited).toBe(true);
    expect(await pendingChanges(a.db)).toBe(0);
    const b = await device();
    await b.sync();
    expect((await b.s.tasks.get(t.id))?.title).toBe("v2, typed during the push");
  });

  it("an edit made after seeing a change from a fast-clock device still wins", async () => {
    const a = await device();
    const t = await a.s.tasks.create({ title: "v1" });
    await a.sync();
    // Another device whose clock is an hour ahead renames the task.
    const [row] = await a.db.select<Record<string, unknown>>("SELECT * FROM tasks WHERE id = ?", [
      t.id,
    ]);
    await remote.push(
      [
        {
          tbl: "tasks",
          rowId: t.id,
          data: JSON.stringify({ ...row, title: "From the future", search_text: undefined }),
          changedAt: Date.now() + 3_600_000,
          device: "zzzz",
        },
      ],
      SCHEMA,
    );
    await a.sync();
    expect((await a.s.tasks.get(t.id))?.title).toBe("From the future");
    await a.s.tasks.update(t.id, { title: "Edited after seeing it" });
    await a.sync();
    const b = await device();
    await b.sync();
    expect((await b.s.tasks.get(t.id))?.title).toBe("Edited after seeing it");
  });

  it("syncs deletions and soft deletes", async () => {
    const a = await device();
    const t = await a.s.tasks.create({ title: "Temp" });
    await a.sync();
    const b = await device();
    await b.sync();
    await a.s.tasks.delete(t.id);
    await a.sync();
    await b.sync();
    expect((await b.s.tasks.list()).map((x) => x.id)).not.toContain(t.id);

    // A hard delete (e.g. restoring a backup that lacks the row) reaches the other device too.
    await a.db.execute("DELETE FROM tasks WHERE id = ?", [t.id]);
    await a.sync();
    await b.sync();
    expect(await b.db.select("SELECT id FROM tasks WHERE id = ?", [t.id])).toEqual([]);
  });

  it("syncs a task deleted forever, with its subtasks and history", async () => {
    const a = await device();
    const t = await a.s.tasks.create({ title: "Gone" });
    const sub = await a.s.tasks.addSubtask(t.id, "Gone too");
    await a.s.tasks.setStatus(sub.id, "completed");
    await a.sync();
    const b = await device();
    await b.sync();
    expect(await b.db.select("SELECT id FROM completion_events")).toHaveLength(1);

    await a.s.tasks.delete(t.id);
    await a.s.tasks.purge(t.id);
    await a.sync();
    await b.sync();
    expect(await b.db.select("SELECT id FROM tasks")).toEqual([]);
    expect(await b.db.select("SELECT id FROM completion_events")).toEqual([]);
    expect(await b.s.tasks.listDeleted()).toEqual([]);
  });

  it("syncs a purged project and the tasks it detached", async () => {
    const a = await device();
    const p = await a.s.projects.create({ name: "Old" });
    const t = await a.s.tasks.create({ title: "Keep me", projectId: p.id });
    await a.sync();
    const b = await device();
    await b.sync();
    await a.db.execute("DELETE FROM projects WHERE id = ?", [p.id]); // ON DELETE SET NULL
    await a.sync();
    await b.sync();
    expect(await b.db.select("SELECT id FROM projects")).toEqual([]);
    expect((await b.s.tasks.get(t.id))?.projectId).toBeNull();
  });

  it("renames a category whose name was taken on this device, and syncs the rename", async () => {
    const a = await device();
    const b = await device();
    await a.s.categories.create({ name: "Work" });
    await tick();
    const mine = await b.s.categories.create({ name: "Work" });
    await a.sync();
    await b.sync();
    await a.sync();
    for (const d of [a, b]) {
      const names = (await d.s.categories.list()).map((c) => c.name).sort();
      expect(names).toEqual(["Work", "Work (2)"]);
    }
    expect((await b.s.categories.list()).find((c) => c.id === mine.id)?.name).toBe("Work");
  });

  it("parks rows that clash with a local rule and applies them once it clears", async () => {
    const a = await device();
    const t = await a.s.tasks.create({ title: "Timer" });
    await a.sync();
    const b = await device();
    await b.sync();

    // Only one timer may run per database: run one on each device.
    await a.s.timer.start(t.id);
    const other = await b.s.tasks.create({ title: "B timer" });
    await tick();
    await b.s.timer.start(other.id);
    await a.sync();
    const result = await b.sync();
    expect(result.deferred).toBeGreaterThan(0);

    await b.s.timer.stop();
    const after = await b.sync();
    expect(after.deferred).toBe(0);
    await a.sync();
    const running = await a.db.select("SELECT id FROM work_sessions WHERE state <> 'stopped'");
    expect(running).toHaveLength(1);
  });

  it("pages large uploads and downloads", async () => {
    const a = await device();
    const count = PUSH_BATCH * 2 + 17;
    await a.db.transaction(async (tx) => {
      const s = createServices(tx);
      for (let i = 0; i < count; i++) await s.tasks.create({ title: `Task ${i}` });
    });
    await a.sync();
    expect((await remote.meta()).version).toBeGreaterThanOrEqual(3);
    const b = await device();
    await b.sync();
    expect(await b.s.tasks.count({ includeArchived: true })).toBe(count);
  });

  it("asks for an update when another device pushed with a newer schema", async () => {
    await remote.ensureSchema();
    await remote.push([], SCHEMA + 1);
    const a = await device();
    await expect(a.sync()).rejects.toBeInstanceOf(UpdateRequiredError);
  });

  it("restarts from the beginning when linked to a different cloud database", async () => {
    const a = await device();
    await a.s.tasks.create({ title: "Mine" });
    await a.sync();
    const otherCloud = createFakeCloud();
    remote = hranaRemote({ url: "x", token: () => Promise.resolve("t"), fetch: otherCloud.fetch });
    await syncOnce({ db: a.db, remote, remoteId: "libsql://other", schemaVersion: SCHEMA });
    expect((await remote.meta()).liveRows).toBeGreaterThan(0);
  });
});

describe("sign-in helpers", () => {
  it("replace: clearing local data never sends deletions to the cloud", async () => {
    const a = await device();
    await a.s.tasks.create({ title: "Keep in cloud" });
    await a.sync();
    await clearSyncedData(a.db);
    expect(await localContentCount(a.db)).toBe(0);
    expect(await pendingChanges(a.db)).toBe(0);
    await linkRemote(a.db, URL_A);
    await a.sync();
    expect(await titles(a)).toEqual(["Keep in cloud"]);
  });

  it("merge: everything on the device is uploaded alongside the cloud's data", async () => {
    const a = await device();
    await a.s.tasks.create({ title: "From A" });
    await a.sync();
    const guest = await device();
    await guest.s.tasks.create({ title: "Made as guest" });
    await guest.db.execute("DELETE FROM sync_outbox"); // as if made long before
    await enqueueAll(guest.db);
    await linkRemote(guest.db, URL_A);
    await guest.sync();
    await a.sync();
    expect(await titles(a)).toEqual(["From A", "Made as guest"]);
    expect(await titles(guest)).toEqual(["From A", "Made as guest"]);
  });
});
