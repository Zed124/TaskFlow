/**
 * Firebase Authentication over its REST API (no SDK): email + password accounts, verification
 * and password-reset emails, and ID-token refresh.
 * https://firebase.google.com/docs/reference/rest/auth
 */

const IDENTITY = "https://identitytoolkit.googleapis.com/v1";
const SECURE_TOKEN = "https://securetoken.googleapis.com/v1/token";

/** What a failed call means for the person signing in. */
export type AuthErrorCode =
  | "email_exists"
  | "invalid_credentials"
  | "invalid_email"
  | "weak_password"
  | "too_many_attempts"
  | "user_disabled"
  | "session_expired"
  | "offline"
  | "unknown";

export class AuthError extends Error {
  constructor(
    readonly code: AuthErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "AuthError";
  }
}

/** Maps Firebase's error strings ("WEAK_PASSWORD : Password should be…") to our codes. */
export function authErrorCode(firebaseMessage: string): AuthErrorCode {
  const key = firebaseMessage.split(/[ :]/)[0] ?? "";
  switch (key) {
    case "EMAIL_EXISTS":
      return "email_exists";
    case "INVALID_LOGIN_CREDENTIALS":
    case "INVALID_PASSWORD":
    case "EMAIL_NOT_FOUND":
      return "invalid_credentials";
    case "INVALID_EMAIL":
    case "MISSING_EMAIL":
      return "invalid_email";
    case "WEAK_PASSWORD":
    case "MISSING_PASSWORD":
      return "weak_password";
    case "TOO_MANY_ATTEMPTS_TRY_LATER":
      return "too_many_attempts";
    case "USER_DISABLED":
      return "user_disabled";
    case "TOKEN_EXPIRED":
    case "INVALID_REFRESH_TOKEN":
    case "USER_NOT_FOUND":
    case "INVALID_ID_TOKEN":
      return "session_expired";
    default:
      return "unknown";
  }
}

export interface AuthTokens {
  idToken: string;
  refreshToken: string;
  uid: string;
  email: string;
  /** Unix seconds when idToken stops being valid. */
  expiresAt: number;
}

export interface FirebaseAuthOptions {
  apiKey: string;
  fetch?: typeof fetch;
  now?: () => number;
}

async function post(
  options: FirebaseAuthOptions,
  url: string,
  body: Record<string, unknown> | URLSearchParams,
): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await (options.fetch ?? fetch)(`${url}?key=${encodeURIComponent(options.apiKey)}`, {
      method: "POST",
      headers: {
        "Content-Type":
          body instanceof URLSearchParams
            ? "application/x-www-form-urlencoded"
            : "application/json",
      },
      body: body instanceof URLSearchParams ? body.toString() : JSON.stringify(body),
    });
  } catch {
    throw new AuthError("offline", "Can't reach the sign-in service. Check your connection.");
  }
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const message =
      (json.error as { message?: string } | undefined)?.message ?? `HTTP ${res.status}`;
    throw new AuthError(authErrorCode(message), message);
  }
  return json;
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function createFirebaseAuth(options: FirebaseAuthOptions) {
  const now = options.now ?? (() => Date.now() / 1000);

  const tokensFrom = (json: Record<string, unknown>, fallbackEmail = ""): AuthTokens => ({
    idToken: str(json.idToken ?? json.id_token),
    refreshToken: str(json.refreshToken ?? json.refresh_token),
    uid: str(json.localId ?? json.user_id),
    email: str(json.email) || fallbackEmail,
    expiresAt: Math.floor(now()) + Number(json.expiresIn ?? json.expires_in ?? 3600),
  });

  return {
    async signUp(email: string, password: string): Promise<AuthTokens> {
      const json = await post(options, `${IDENTITY}/accounts:signUp`, {
        email,
        password,
        returnSecureToken: true,
      });
      return tokensFrom(json, email);
    },

    async signIn(email: string, password: string): Promise<AuthTokens> {
      const json = await post(options, `${IDENTITY}/accounts:signInWithPassword`, {
        email,
        password,
        returnSecureToken: true,
      });
      return tokensFrom(json, email);
    },

    /** A fresh ID token (with up-to-date claims such as email_verified). */
    async refresh(refreshToken: string, email: string): Promise<AuthTokens> {
      const json = await post(
        options,
        SECURE_TOKEN,
        new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken }),
      );
      return tokensFrom(json, email);
    },

    async sendVerificationEmail(idToken: string): Promise<void> {
      await post(options, `${IDENTITY}/accounts:sendOobCode`, {
        requestType: "VERIFY_EMAIL",
        idToken,
      });
    },

    async sendPasswordReset(email: string): Promise<void> {
      await post(options, `${IDENTITY}/accounts:sendOobCode`, {
        requestType: "PASSWORD_RESET",
        email,
      });
    },
  };
}

export type FirebaseAuth = ReturnType<typeof createFirebaseAuth>;
