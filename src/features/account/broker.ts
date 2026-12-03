/** Client for the TaskFlow cloud broker (cloud/src/index.ts). */

export interface DatabaseSession {
  url: string;
  token: string;
  /** Unix seconds. */
  expiresAt: number;
  created: boolean;
}

export type BrokerErrorCode =
  | "email_not_verified"
  | "account_not_allowed"
  | "invalid_token"
  | "database_unavailable"
  | "offline"
  | "unknown";

export class BrokerError extends Error {
  constructor(readonly code: BrokerErrorCode) {
    super(`Cloud broker: ${code}`);
    this.name = "BrokerError";
  }
}

const KNOWN: readonly BrokerErrorCode[] = [
  "email_not_verified",
  "account_not_allowed",
  "invalid_token",
  "database_unavailable",
];

export async function openDatabaseSession(
  brokerUrl: string,
  idToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<DatabaseSession> {
  let res: Response;
  try {
    res = await fetchImpl(`${brokerUrl}/v1/session`, {
      method: "POST",
      headers: { Authorization: `Bearer ${idToken}` },
    });
  } catch {
    throw new BrokerError("offline");
  }
  const json = (await res.json().catch(() => ({}))) as Partial<DatabaseSession> & {
    error?: string;
  };
  if (!res.ok) {
    throw new BrokerError(KNOWN.find((k) => k === json.error) ?? "unknown");
  }
  if (typeof json.url !== "string" || typeof json.token !== "string") {
    throw new BrokerError("unknown");
  }
  return {
    url: json.url,
    token: json.token,
    expiresAt: typeof json.expiresAt === "number" ? json.expiresAt : 0,
    created: json.created === true,
  };
}
