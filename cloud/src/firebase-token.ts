/**
 * Verifies a Firebase Authentication ID token (an RS256 JWT) with Web Crypto only, following
 * Firebase's "verify ID tokens using a third-party JWT library" rules: Google's published keys,
 * `aud` = project ID, `iss` = securetoken.google.com/<project>, not expired, non-empty `sub`.
 */

export const FIREBASE_JWKS_URL =
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

/** Allowed clock difference between Google and this server, in seconds. */
const LEEWAY = 60;

export interface FirebaseUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
}

export class AuthError extends Error {}

interface PublicJwk extends JsonWebKey {
  kid: string;
}

export interface KeySet {
  keys: PublicJwk[];
  /** Seconds the response may be cached (from Cache-Control max-age). */
  maxAge: number;
}

export type KeyFetcher = () => Promise<KeySet>;

/** Fetches Google's current signing keys. */
export const fetchGoogleKeys: KeyFetcher = async () => {
  const res = await fetch(FIREBASE_JWKS_URL);
  if (!res.ok) throw new Error(`Google keys: HTTP ${res.status}`);
  const body = (await res.json()) as { keys?: PublicJwk[] };
  const maxAge = /max-age=(\d+)/.exec(res.headers.get("cache-control") ?? "")?.[1];
  return { keys: body.keys ?? [], maxAge: maxAge ? Number(maxAge) : 3600 };
};

/** Imported public keys by key ID, refreshed when they expire or an unknown key ID shows up. */
export class KeyStore {
  private keys = new Map<string, CryptoKey>();
  private expires = 0;

  constructor(
    private readonly fetchKeys: KeyFetcher,
    private readonly now: () => number = () => Date.now() / 1000,
  ) {}

  async get(kid: string): Promise<CryptoKey | undefined> {
    if (this.now() >= this.expires || !this.keys.has(kid)) await this.refresh();
    return this.keys.get(kid);
  }

  private async refresh(): Promise<void> {
    const { keys, maxAge } = await this.fetchKeys();
    const imported = new Map<string, CryptoKey>();
    for (const jwk of keys) {
      const { kid, ...material } = jwk;
      imported.set(
        kid,
        await crypto.subtle.importKey(
          "jwk",
          material,
          { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
          false,
          ["verify"],
        ),
      );
    }
    this.keys = imported;
    this.expires = this.now() + maxAge;
  }
}

function base64UrlBytes(part: string): Uint8Array<ArrayBuffer> {
  const base64 = part.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function base64UrlJson(part: string): Record<string, unknown> {
  const value: unknown = JSON.parse(new TextDecoder().decode(base64UrlBytes(part)));
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new AuthError("malformed token");
  }
  return value as Record<string, unknown>;
}

/** Returns the signed-in user, or throws AuthError when the token isn't valid for `projectId`. */
export async function verifyFirebaseToken(
  token: string,
  projectId: string,
  keys: KeyStore,
  now: number = Date.now() / 1000,
): Promise<FirebaseUser> {
  const parts = token.split(".");
  if (parts.length !== 3) throw new AuthError("malformed token");
  const [headerPart, payloadPart, signaturePart] = parts as [string, string, string];

  let header: Record<string, unknown>;
  let claims: Record<string, unknown>;
  let signature: Uint8Array<ArrayBuffer>;
  try {
    header = base64UrlJson(headerPart);
    claims = base64UrlJson(payloadPart);
    signature = base64UrlBytes(signaturePart);
  } catch {
    throw new AuthError("malformed token");
  }

  if (header.alg !== "RS256" || typeof header.kid !== "string") {
    throw new AuthError("unexpected token header");
  }
  const key = await keys.get(header.kid);
  if (!key) throw new AuthError("unknown signing key");
  const signed = new TextEncoder().encode(`${headerPart}.${payloadPart}`);
  const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, signature, signed);
  if (!valid) throw new AuthError("bad signature");

  const { aud, iss, exp, iat, auth_time, sub, email, email_verified } = claims;
  if (aud !== projectId) throw new AuthError("wrong audience");
  if (iss !== `https://securetoken.google.com/${projectId}`) throw new AuthError("wrong issuer");
  if (typeof exp !== "number" || exp <= now - LEEWAY) throw new AuthError("expired");
  if (typeof iat !== "number" || iat > now + LEEWAY) throw new AuthError("issued in the future");
  if (typeof auth_time !== "number" || auth_time > now + LEEWAY) {
    throw new AuthError("bad auth_time");
  }
  if (typeof sub !== "string" || sub.length === 0 || sub.length > 128) {
    throw new AuthError("bad subject");
  }

  return {
    uid: sub,
    email: typeof email === "string" ? email : null,
    emailVerified: email_verified === true,
  };
}
