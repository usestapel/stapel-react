/** A server that knows who is signed in, and checks `X-Stapel-Expected-Account`. */
const b64 = (value: unknown): string => btoa(JSON.stringify(value)).replace(/=+$/, "");
export const jwt = (user: string, turn = 1): string => `h.${b64({ user_id: user, turn })}.s`;

export const settle = async (): Promise<void> => {
  for (let i = 0; i < 60; i++) await Promise.resolve();
};

export interface Deferred<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
}
export function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

export interface Call {
  readonly path: string;
  readonly account: string | null;
  readonly token: string | null;
  readonly init: RequestInit;
}

export function accountServer(user: string | null = "ann") {
  const state = {
    /** Whose cookies the browser holds. */
    user,
    /** The access has expired: a refresh renews it. */
    expired: false,
    /** A step-up is asked for until its token comes. */
    stepUp: false,
    /** A service the cookies do not reach. */
    deaf: false,
  };
  const calls: Call[] = [];
  const saved: { as: string | null; body: unknown }[] = [];
  const reply = (status: number, body: unknown): Response =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const refuse = (status: number, name: string): Response =>
    reply(status, { localizable_error: `error.${String(status)}.${name}`, error: name });

  const fetch = (async (url: string, init: RequestInit) => {
    const path = new URL(url, "https://app.example").pathname;
    const headers = new Headers(init.headers);
    const account = headers.get("x-stapel-expected-account");
    const token = headers.get("authorization")?.slice(7) ?? null;
    calls.push({ path, account, token, init });
    await Promise.resolve();
    const anonymous = state.deaf || (init.credentials === "omit" && token === null);
    const as = anonymous ? null : state.user;
    const isPublic = path === "/news/";
    if (account?.includes(",")) return refuse(400, "expected_account_invalid");
    if (account !== null && account !== as) return refuse(409, "account_mismatch");
    if (path === "/token/refresh/") {
      if (as === null) return refuse(401, "unauthorized");
      state.expired = false;
      return reply(200, {});
    }
    if (as === null ? !isPublic : state.expired) return refuse(401, "unauthorized");
    if (path === "/me/") return reply(200, { id: as });
    if (state.stepUp && !headers.has("x-verification-token")) {
      return reply(403, { verification: { challenge_id: "c1" } });
    }
    if (init.method !== "GET") saved.push({ as, body: init.body });
    return reply(200, { as });
  }) as unknown as typeof globalThis.fetch;

  return { state, calls, saved, fetch };
}
