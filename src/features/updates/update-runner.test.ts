import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UpdateInfo, Updater } from "@/platform/updater";
import { createUpdateRunner, useUpdateStatus } from "./update-runner";

const NEXT: UpdateInfo = { version: "1.2.1", notes: "Fixes", downloaded: false };

function fakeUpdater(found: UpdateInfo | null = NEXT) {
  const calls: string[] = [];
  const updater: Updater & { found: UpdateInfo | null; fail?: string } = {
    enabled: true,
    found,
    check: () => {
      calls.push("check");
      return updater.fail
        ? Promise.reject(new Error(updater.fail))
        : Promise.resolve(updater.found);
    },
    download: () => {
      calls.push("download");
      return Promise.resolve();
    },
    install: () => {
      calls.push("install");
      return Promise.resolve();
    },
  };
  return { updater, calls };
}

const phase = () => useUpdateStatus.getState().phase;

beforeEach(() => {
  useUpdateStatus.setState({ phase: { kind: "idle" }, runner: null });
});

describe("update runner", () => {
  it("downloads in automatic mode, says so once, and installs only on request", async () => {
    const { updater, calls } = fakeUpdater();
    const onReady = vi.fn();
    const flush = vi.fn(() => Promise.resolve());
    const runner = createUpdateRunner({ updater, automatic: () => true, flush, onReady });

    await runner.check();
    expect(phase()).toEqual({ kind: "ready", info: { ...NEXT, downloaded: true } });
    expect(onReady).toHaveBeenCalledTimes(1);
    await runner.check(); // stays ready: no second check or download
    expect(calls).toEqual(["check", "download"]);

    await runner.installNow();
    expect(flush).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(["check", "download", "install"]);
  });

  it("waits for the person in manual mode, then downloads and installs", async () => {
    const { updater, calls } = fakeUpdater();
    const runner = createUpdateRunner({
      updater,
      automatic: () => false,
      flush: () => Promise.resolve(),
    });
    await runner.check();
    expect(phase()).toEqual({ kind: "available", info: NEXT });
    expect(calls).toEqual(["check"]);

    await runner.installNow();
    expect(calls).toEqual(["check", "download", "install"]);
  });

  it("reports up to date, errors, and an update downloaded earlier", async () => {
    const { updater } = fakeUpdater(null);
    const runner = createUpdateRunner({
      updater,
      automatic: () => true,
      flush: () => Promise.resolve(),
      now: () => 42,
    });
    await runner.check();
    expect(phase()).toEqual({ kind: "upToDate", checkedAt: 42 });

    updater.fail = "offline";
    await runner.check();
    expect(phase()).toEqual({ kind: "error", message: "offline" });

    updater.fail = undefined;
    updater.found = { ...NEXT, downloaded: true };
    await runner.check();
    expect(phase().kind).toBe("ready");
  });

  it("does nothing when updates are off (development builds)", async () => {
    const { updater, calls } = fakeUpdater();
    updater.enabled = false;
    const runner = createUpdateRunner({
      updater,
      automatic: () => true,
      flush: () => Promise.resolve(),
    });
    await runner.check();
    await runner.installNow();
    expect(calls).toEqual([]);
    expect(phase()).toEqual({ kind: "idle" });
  });
});
