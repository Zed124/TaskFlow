/**
 * Test-only stand-in for a Turso database's HTTP API: answers Hrana v2 `/v2/pipeline` requests
 * by running them on an in-memory node:sqlite database. Lets sync tests exercise the real
 * client (src/features/sync/remote.ts) end to end, several "devices" sharing one cloud.
 */
import { DatabaseSync } from "node:sqlite";
import type { HRequest, HResult } from "@/features/sync/remote";

type HValue =
  | { type: "null" }
  | { type: "integer"; value: string }
  | { type: "float"; value: number }
  | { type: "text"; value: string };

type Bindable = string | number | null;

function fromValue(v: HValue): Bindable {
  if (v.type === "null") return null;
  if (v.type === "integer") return Number(v.value);
  return v.value;
}

function toValue(v: unknown): HValue {
  if (v === null || v === undefined) return { type: "null" };
  if (typeof v === "number" || typeof v === "bigint") {
    return Number.isInteger(Number(v))
      ? { type: "integer", value: String(v) }
      : { type: "float", value: Number(v) };
  }
  return { type: "text", value: typeof v === "string" ? v : JSON.stringify(v) };
}

interface Stmt {
  sql: string;
  args?: HValue[];
}

type Cond =
  | { type: "ok"; step: number }
  | { type: "error"; step: number }
  | { type: "not"; cond: Cond }
  | { type: "and"; conds: Cond[] };

export interface FakeCloud {
  fetch: typeof fetch;
  db: DatabaseSync;
  /** Number of pipeline calls served. */
  calls: number;
  /** When set, every request fails like a network outage. */
  offline: boolean;
  /** Tokens accepted (empty = accept any). */
  tokens: Set<string>;
}

export function createFakeCloud(): FakeCloud {
  const db = new DatabaseSync(":memory:");

  function run(stmt: Stmt) {
    const st = db.prepare(stmt.sql);
    const args = (stmt.args ?? []).map(fromValue);
    const cols = st.columns();
    if (cols.length > 0) {
      const rows = st.all(...args) as Record<string, unknown>[];
      return {
        cols: cols.map((c) => ({ name: c.name })),
        rows: rows.map((r) => cols.map((c) => toValue(r[c.name]))),
        affected_row_count: 0,
      };
    }
    const r = st.run(...args);
    return { cols: [], rows: [], affected_row_count: Number(r.changes) };
  }

  function check(cond: Cond, ok: (boolean | undefined)[]): boolean {
    switch (cond.type) {
      case "ok":
        return ok[cond.step] === true;
      case "error":
        return ok[cond.step] === false;
      case "not":
        return !check(cond.cond, ok);
      case "and":
        return cond.conds.every((c) => check(c, ok));
    }
  }

  function handle(req: HRequest): HResult {
    if (req.type === "close") return { type: "ok", response: { type: "close" } };
    if (req.type === "execute") {
      try {
        return { type: "ok", response: { type: "execute", result: run(req.stmt as Stmt) } };
      } catch (e) {
        return { type: "error", error: { message: (e as Error).message } };
      }
    }
    const ok: (boolean | undefined)[] = [];
    const stepResults: unknown[] = [];
    const stepErrors: unknown[] = [];
    for (const step of req.batch.steps as { condition?: Cond; stmt: Stmt }[]) {
      if (step.condition && !check(step.condition, ok)) {
        ok.push(undefined);
        stepResults.push(null);
        stepErrors.push(null);
        continue;
      }
      try {
        stepResults.push(run(step.stmt));
        stepErrors.push(null);
        ok.push(true);
      } catch (e) {
        stepResults.push(null);
        stepErrors.push({ message: (e as Error).message });
        ok.push(false);
      }
    }
    return {
      type: "ok",
      response: { type: "batch", result: { step_results: stepResults, step_errors: stepErrors } },
    };
  }

  const cloud: FakeCloud = {
    db,
    calls: 0,
    offline: false,
    tokens: new Set(),
    fetch: (_input, init) => {
      if (cloud.offline) return Promise.reject(new TypeError("Failed to fetch"));
      cloud.calls++;
      const auth = new Headers(init?.headers).get("Authorization") ?? "";
      if (cloud.tokens.size > 0 && !cloud.tokens.has(auth.replace(/^Bearer /, ""))) {
        return Promise.resolve(new Response("unauthorized", { status: 401 }));
      }
      const body = JSON.parse(init?.body as string) as { requests: HRequest[] };
      const results = body.requests.map(handle);
      return Promise.resolve(Response.json({ baton: null, base_url: null, results }));
    },
  };
  return cloud;
}
