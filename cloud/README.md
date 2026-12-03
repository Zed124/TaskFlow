# TaskFlow cloud broker

A small Cloudflare Worker that lets TaskFlow sign in with just an email and password on any device.

```
TaskFlow app ──(email + password)──▶ Firebase Authentication ──▶ ID token
TaskFlow app ──POST /v1/session, Bearer <ID token>──▶ this Worker
   Worker: check the token is genuine, the email is verified (and on the allow list, if set)
   Worker: find or create this account's own Turso database (tf-<hash of user id>)
   Worker ──▶ { url: "libsql://…", token: "<7-day DB token>", expiresAt, created }
```

The Turso organization key stays inside Cloudflare as a secret. Devices never see it. Each
account gets its own database, so accounts can't read each other's data.

Free tiers: Cloudflare Workers (100k requests/day), Firebase Auth Spark, Turso Free (100
databases, so up to 100 accounts).

## Configuration

Plain settings are in `wrangler.jsonc` (`FIREBASE_PROJECT_ID`, `TURSO_ORG`, `TURSO_GROUP`).
Secrets are set with Wrangler and never committed:

| Secret            | What                                                                      |
| ----------------- | ------------------------------------------------------------------------- |
| `TURSO_API_TOKEN` | Turso **Platform API** token (Turso dashboard → Settings → API Tokens)    |
| `ALLOWED_EMAILS`  | Optional. Comma-separated emails allowed in. Unset = any verified account |

## Deploy (first time)

From the repo root, in a terminal:

```powershell
cd cloud
npx wrangler@4 login
npx wrangler@4 secret put TURSO_API_TOKEN
npx wrangler@4 secret put ALLOWED_EMAILS
npx wrangler@4 deploy
```

`secret put` asks you to paste the value in the terminal. It goes straight to Cloudflare. The
first `secret put` may offer to create the Worker; answer yes.

`deploy` prints the Worker's address (`https://taskflow-broker.<your-subdomain>.workers.dev`).
Check it with `<address>/health`, which should answer `{"ok":true}`.

## Redeploy after code changes

```powershell
cd cloud
npx wrangler@4 deploy
```

## Tests

`npm test` at the repo root runs `src/broker.test.ts`. It uses a generated signing key and a fake
Turso API, so the tests make no network calls.
