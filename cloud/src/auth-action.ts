/**
 * TaskFlow's own page for the links in Firebase's account emails (confirm email, reset password).
 * Set as the "custom action URL" on the Firebase email templates, it replaces Firebase's default
 * page. Firebase appends `mode` and `oobCode` (plus `apiKey`, `lang`, `continueUrl`, ignored here:
 * the API key comes from this Worker's config so the page only works for TaskFlow's project).
 *
 * Nothing is applied on GET: mail scanners open links, so confirming or changing a password needs
 * a button press (a form POST back to this page).
 */

export interface ActionEnv {
  /** Firebase web API key (a public identifier, also shipped in the app). */
  FIREBASE_WEB_API_KEY: string;
}

const IDENTITY = "https://identitytoolkit.googleapis.com/v1";
/** Same minimum the app's sign-up form asks for. */
export const MIN_PASSWORD = 8;

type Outcome = "ok" | "expired" | "disabled" | "weak" | "failed";

async function callFirebase(
  env: ActionEnv,
  fetchImpl: typeof fetch,
  method: "accounts:update" | "accounts:resetPassword",
  body: Record<string, string>,
): Promise<{ outcome: Outcome; email?: string }> {
  let res: Response;
  try {
    res = await fetchImpl(
      `${IDENTITY}/${method}?key=${encodeURIComponent(env.FIREBASE_WEB_API_KEY)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
    );
  } catch {
    return { outcome: "failed" };
  }
  const json = (await res.json().catch(() => ({}))) as {
    email?: string;
    error?: { message?: string };
  };
  if (res.ok) return { outcome: "ok", ...(json.email ? { email: json.email } : {}) };
  const code = json.error?.message ?? "";
  if (code.startsWith("EXPIRED_OOB_CODE") || code.startsWith("INVALID_OOB_CODE")) {
    return { outcome: "expired" };
  }
  if (code.startsWith("USER_DISABLED")) return { outcome: "disabled" };
  if (code.startsWith("WEAK_PASSWORD")) return { outcome: "weak" };
  console.error(`Firebase ${method}: ${code || res.status}`);
  return { outcome: "failed" };
}

const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c,
  );

const LOGO = `<svg viewBox="0 0 112 112" width="28" height="28" aria-hidden="true">
<rect width="112" height="112" rx="26" fill="#131318" stroke="#ffffff" stroke-opacity="0.12" stroke-width="2"/>
<path d="M24 38 C32 31 38 34 44 40 L52 48 L88 24" fill="none" stroke="#8b5cf6" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M24 64 C34 55 44 73 56 64 S78 55 88 64" fill="none" stroke="#a1a1b0" stroke-width="8" stroke-linecap="round"/>
<path d="M24 84 C34 75 44 93 56 84 S78 75 88 84" fill="none" stroke="#6c6c7a" stroke-width="8" stroke-linecap="round"/>
</svg>`;

const STYLE = `
:root { color-scheme: dark; }
* { box-sizing: border-box; }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px;
  background: #131318; color: #e9e9ef;
  font: 15px/1.55 "Segoe UI Variable Text", "Segoe UI", system-ui, -apple-system, sans-serif; }
main { width: 100%; max-width: 400px; }
.brand { display: flex; align-items: center; gap: 10px; margin-bottom: 28px;
  font-weight: 600; font-size: 17px; letter-spacing: -0.01em; }
.card { background: #19191f; border: 1px solid #2a2a33; border-radius: 12px; padding: 28px; }
h1 { margin: 0 0 8px; font-size: 21px; line-height: 1.3; font-weight: 600; letter-spacing: -0.015em; }
p { margin: 0 0 12px; color: #a1a1b0; }
p:last-child { margin-bottom: 0; }
strong { color: #e9e9ef; font-weight: 600; }
.status { width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center;
  margin-bottom: 16px; }
.status.ok { background: #8b5cf624; color: #b9a2fb; }
.status.bad { background: #f8717124; color: #fca5a5; }
label { display: block; font-size: 13px; font-weight: 500; color: #e9e9ef; margin: 16px 0 6px; }
input[type=password] { width: 100%; padding: 9px 11px; border-radius: 8px; font: inherit;
  background: #0f0f13; color: #e9e9ef; border: 1px solid #34343f; }
input[type=password]:focus { outline: 2px solid #8b5cf6; outline-offset: 1px; border-color: transparent; }
button { margin-top: 20px; width: 100%; padding: 10px 14px; border: 0; border-radius: 8px; font: inherit;
  font-weight: 600; background: #7c3aed; color: #ffffff; cursor: pointer; }
button:hover { background: #6d28d9; }
button:focus-visible { outline: 2px solid #e9e9ef; outline-offset: 2px; }
.error { margin: 14px 0 0; padding: 9px 11px; border-radius: 8px; background: #f8717118; color: #fca5a5; font-size: 14px; }
.hint { font-size: 13px; color: #8a8a99; margin: 6px 0 0; }
.foot { margin-top: 20px; font-size: 13px; color: #8a8a99; text-align: center; }
`;

const CHECK = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>`;
const CROSS = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M12 7v6"/><path d="M12 17h.01"/></svg>`;

function page(title: string, body: string, status = 200): Response {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)} · TaskFlow</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<div class="brand">${LOGO}<span>TaskFlow</span></div>
<div class="card">${body}</div>
<p class="foot">You can close this tab when you're done.</p>
</main>
</body>
</html>`;
  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      // The one-time code is in the URL: never send it on as a referrer.
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy":
        "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    },
  });
}

const done = (title: string, ...lines: string[]) =>
  page(
    title,
    `<div class="status ok">${CHECK}</div><h1>${title}</h1>${lines.map((l) => `<p>${l}</p>`).join("")}`,
  );

const problem = (title: string, line: string, status = 400) =>
  page(title, `<div class="status bad">${CROSS}</div><h1>${title}</h1><p>${line}</p>`, status);

const expiredVerify = () =>
  problem(
    "This link has expired",
    "It may have been used already. If TaskFlow still asks you to confirm your email, choose <strong>Resend email</strong> there and open the newest link.",
  );
const expiredReset = () =>
  problem(
    "This link has expired",
    "It may have been used already. In TaskFlow, choose <strong>Forgot password?</strong> to get a new one.",
  );
const failed = () =>
  problem(
    "Something went wrong",
    "We couldn't reach the sign-in service. Check your connection and open the link again.",
    502,
  );
const disabled = () =>
  problem("This account is disabled", "Contact the person who runs your TaskFlow sync.", 403);

function hidden(mode: string, code: string): string {
  return `<input type="hidden" name="mode" value="${escapeHtml(mode)}"><input type="hidden" name="oobCode" value="${escapeHtml(code)}">`;
}

function verifyForm(code: string): Response {
  return page(
    "Confirm your email",
    `<h1>Confirm your email</h1>
<p>One click and your TaskFlow account is ready to sync your tasks across your devices.</p>
<form method="post">${hidden("verifyEmail", code)}<button type="submit">Confirm email</button></form>`,
  );
}

function resetForm(code: string, email: string | undefined, error?: string): Response {
  const who = email ? `<p>For <strong>${escapeHtml(email)}</strong></p>` : "";
  return page(
    "Choose a new password",
    `<h1>Choose a new password</h1>${who}
<form method="post">${hidden("resetPassword", code)}
<label for="pw">New password</label>
<input id="pw" name="newPassword" type="password" autocomplete="new-password" minlength="${MIN_PASSWORD}" required autofocus>
<p class="hint">At least ${MIN_PASSWORD} characters.</p>
<label for="pw2">Type it again</label>
<input id="pw2" name="confirmPassword" type="password" autocomplete="new-password" minlength="${MIN_PASSWORD}" required>
${error ? `<p class="error" role="alert">${error}</p>` : ""}
<button type="submit">Save new password</button></form>`,
    error ? 400 : 200,
  );
}

const unknownLink = () =>
  problem(
    "This link isn't recognized",
    "Open the most recent email from TaskFlow, or start again from the app.",
  );

function field(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

export async function handleAuthAction(
  request: Request,
  env: ActionEnv,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  let mode: string;
  let code: string;
  let form: FormData | null = null;
  if (request.method === "GET") {
    const q = new URL(request.url).searchParams;
    mode = q.get("mode") ?? "";
    code = q.get("oobCode") ?? "";
  } else if (request.method === "POST") {
    try {
      form = await request.formData();
    } catch {
      return unknownLink();
    }
    mode = field(form, "mode");
    code = field(form, "oobCode");
  } else {
    return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, POST" } });
  }
  if (!code) return unknownLink();

  if (mode === "verifyEmail") {
    if (!form) return verifyForm(code);
    const r = await callFirebase(env, fetchImpl, "accounts:update", { oobCode: code });
    if (r.outcome === "ok") {
      return done(
        "Email confirmed",
        "Go back to TaskFlow and choose <strong>I've confirmed it</strong>.",
        "Your tasks will start syncing to your account.",
      );
    }
    if (r.outcome === "disabled") return disabled();
    return r.outcome === "expired" ? expiredVerify() : failed();
  }

  if (mode === "resetPassword") {
    if (!form) {
      // Checks the code without using it up, so an old link fails here and not after typing.
      const r = await callFirebase(env, fetchImpl, "accounts:resetPassword", { oobCode: code });
      if (r.outcome === "ok") return resetForm(code, r.email);
      if (r.outcome === "disabled") return disabled();
      return r.outcome === "expired" ? expiredReset() : failed();
    }
    const password = field(form, "newPassword");
    const again = field(form, "confirmPassword");
    if (password.length < MIN_PASSWORD) {
      return resetForm(code, undefined, `Use at least ${MIN_PASSWORD} characters.`);
    }
    if (password !== again) return resetForm(code, undefined, "The two passwords don't match.");
    const r = await callFirebase(env, fetchImpl, "accounts:resetPassword", {
      oobCode: code,
      newPassword: password,
    });
    if (r.outcome === "ok") {
      return done(
        "Password changed",
        "Go back to TaskFlow and sign in with your new password.",
        "Your other devices may ask you to sign in again.",
      );
    }
    if (r.outcome === "weak") return resetForm(code, undefined, "Choose a stronger password.");
    if (r.outcome === "disabled") return disabled();
    return r.outcome === "expired" ? expiredReset() : failed();
  }

  return unknownLink();
}
