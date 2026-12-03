import { describe, expect, it } from "vitest";
import { handleAuthAction } from "./auth-action";
import { handle } from "./index";
import { KeyStore } from "./firebase-token";

const env = { FIREBASE_WEB_API_KEY: "web-key" };
const BASE = "https://broker.example/auth/action";

/** A fake Firebase Identity Toolkit: one valid verify code and one valid reset code. */
function fakeFirebase() {
  const calls: { method: string; key: string | null; body: Record<string, string> }[] = [];
  const used = new Set<string>();
  const fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const body = JSON.parse(init?.body as string) as Record<string, string>;
    const method = url.pathname.split("/").pop() ?? "";
    calls.push({ method, key: url.searchParams.get("key"), body });
    const reply = (status: number, value: unknown) =>
      Promise.resolve(new Response(JSON.stringify(value), { status }));
    const fail = (message: string) => reply(400, { error: { code: 400, message } });
    const code = body.oobCode ?? "";
    if (used.has(code)) return fail("INVALID_OOB_CODE");
    if (code === "old") return fail("EXPIRED_OOB_CODE");
    if (code === "boom") return reply(500, { error: { message: "INTERNAL" } });
    if (method === "accounts:update" && code === "verify-1") {
      used.add(code);
      return reply(200, { email: "me@example.com", emailVerified: true });
    }
    if (method === "accounts:resetPassword" && code === "reset-1") {
      if (body.newPassword === "password") return fail("WEAK_PASSWORD : too weak");
      if (body.newPassword) used.add(code);
      return reply(200, { email: "me@<b>example.com", requestType: "PASSWORD_RESET" });
    }
    return fail("INVALID_OOB_CODE");
  };
  return { calls, fetch };
}

const get = (query: string) => new Request(`${BASE}?${query}`);
const post = (fields: Record<string, string>) =>
  new Request(BASE, { method: "POST", body: new URLSearchParams(fields) });

describe("/auth/action", () => {
  it("asks for a click before confirming an email (mail scanners open links)", async () => {
    const fb = fakeFirebase();
    const res = await handleAuthAction(
      get("mode=verifyEmail&oobCode=verify-1&apiKey=someone-elses-key&lang=en"),
      env,
      fb.fetch,
    );
    const html = await res.text();
    expect(res.status).toBe(200);
    expect(html).toContain("TaskFlow");
    expect(html).toContain('<form method="post">');
    expect(html).not.toMatch(/firebase/i);
    expect(fb.calls).toHaveLength(0);
  });

  it("confirms the email on POST with this project's key, once", async () => {
    const fb = fakeFirebase();
    const res = await handleAuthAction(
      post({ mode: "verifyEmail", oobCode: "verify-1" }),
      env,
      fb.fetch,
    );
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("Email confirmed");
    expect(fb.calls).toEqual([
      { method: "accounts:update", key: "web-key", body: { oobCode: "verify-1" } },
    ]);

    const again = await handleAuthAction(
      post({ mode: "verifyEmail", oobCode: "verify-1" }),
      env,
      fb.fetch,
    );
    expect(again.status).toBe(400);
    expect(await again.text()).toContain("Resend email");
  });

  it("shows the reset form after checking the code, escaping the email", async () => {
    const fb = fakeFirebase();
    const res = await handleAuthAction(get("mode=resetPassword&oobCode=reset-1"), env, fb.fetch);
    const html = await res.text();
    expect(res.status).toBe(200);
    expect(html).toContain('type="password"');
    expect(html).toContain("me@&lt;b&gt;example.com");
    expect(fb.calls[0]?.body).toEqual({ oobCode: "reset-1" });
    expect(res.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("refuses expired reset links before asking for a password", async () => {
    const res = await handleAuthAction(
      get("mode=resetPassword&oobCode=old"),
      env,
      fakeFirebase().fetch,
    );
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("Forgot password?");
  });

  it("checks length and match locally, then changes the password", async () => {
    const fb = fakeFirebase();
    const send = (newPassword: string, confirmPassword: string) =>
      handleAuthAction(
        post({ mode: "resetPassword", oobCode: "reset-1", newPassword, confirmPassword }),
        env,
        fb.fetch,
      );

    expect(await (await send("short", "short")).text()).toContain("at least 8");
    expect(await (await send("long-enough-1", "long-enough-2")).text()).toContain("don't match");
    expect(fb.calls).toHaveLength(0);

    const weak = await send("password", "password");
    expect(await weak.text()).toContain("stronger");

    const ok = await send("long-enough-1", "long-enough-1");
    expect(ok.status).toBe(200);
    expect(await ok.text()).toContain("Password changed");
    expect(fb.calls.at(-1)?.body).toEqual({ oobCode: "reset-1", newPassword: "long-enough-1" });
  });

  it("handles unknown modes, missing codes and Firebase outages", async () => {
    const fb = fakeFirebase();
    expect(
      await (await handleAuthAction(get("mode=recoverEmail&oobCode=x"), env, fb.fetch)).text(),
    ).toContain("isn't recognized");
    expect((await handleAuthAction(get("mode=verifyEmail"), env, fb.fetch)).status).toBe(400);
    const down = await handleAuthAction(
      post({ mode: "verifyEmail", oobCode: "boom" }),
      env,
      fb.fetch,
    );
    expect(down.status).toBe(502);
    const offline = await handleAuthAction(
      post({ mode: "verifyEmail", oobCode: "verify-1" }),
      env,
      () => Promise.reject(new TypeError("Failed to fetch")),
    );
    expect(offline.status).toBe(502);
    expect(
      (await handleAuthAction(new Request(BASE, { method: "PUT" }), env, fb.fetch)).status,
    ).toBe(405);
  });

  it("is routed by the broker", async () => {
    const fb = fakeFirebase();
    const res = await handle(
      get("mode=verifyEmail&oobCode=verify-1"),
      {
        ...env,
        FIREBASE_PROJECT_ID: "p",
        TURSO_ORG: "o",
        TURSO_GROUP: "g",
        TURSO_API_TOKEN: "t",
      },
      { keys: new KeyStore(() => Promise.reject(new Error("unused"))), fetch: fb.fetch },
    );
    expect(res.headers.get("Content-Type")).toContain("text/html");
    expect(await res.text()).toContain("Confirm your email");
  });
});
