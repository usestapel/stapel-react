import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import type { PersistStorage } from "@stapel/core";
import { createAuthRuntime } from "../src/model/runtime.js";
import { BASE, authResponse } from "./helpers.js";

/** The requests that renew and end a session, as they leave the page. */
interface Seen {
  readonly method: string;
  readonly path: string;
  readonly requestedWith: string | null;
  readonly contentType: string | null;
  readonly credentials: RequestCredentials;
  readonly body: string;
}

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const refusal = (status: number, code: string) =>
  HttpResponse.json({ localizable_error: code }, { status });

/**
 * The refresh route answering `respond()`, `/logout/`, and a `/items/`
 * that answers 200 once a refresh has succeeded; with `bearer`, only to the
 * access token of `pair`. Records refreshes and logouts.
 */
function serve(respond: () => Response, bearer = false): { seen: Seen[]; items: () => number } {
  const seen: Seen[] = [];
  let items = 0;
  let renewed = false;
  const record = async (request: Request): Promise<void> => {
    seen.push({
      method: request.method,
      path: request.url.slice(BASE.length),
      requestedWith: request.headers.get("x-requested-with"),
      contentType: request.headers.get("content-type"),
      credentials: request.credentials,
      body: await request.text(),
    });
  };
  server.use(
    http.get(`${BASE}/items/`, ({ request }) => {
      items += 1;
      const admitted = bearer ? request.headers.get("authorization") === "Bearer acc_2" : renewed;
      return admitted ? HttpResponse.json([]) : refusal(401, "auth.token.expired");
    }),
    http.all(`${BASE}/token/refresh/`, async ({ request }) => {
      await record(request);
      const response = respond();
      renewed ||= response.ok;
      return response;
    }),
    http.post(`${BASE}/logout/`, async ({ request }) => {
      await record(request);
      return HttpResponse.json({ status: "ok" });
    })
  );
  return { seen, items: () => items };
}

const pair = () => HttpResponse.json({ access: "acc_2", refresh: "ref_2" });

describe("the session renewal request", () => {
  it("cookie mode: a POST without a body, with X-Requested-With and cookies", async () => {
    const { seen } = serve(pair);
    const runtime = createAuthRuntime({ baseUrl: BASE });
    runtime.session.adopt(authResponse("LOGGED_IN"));

    await expect(runtime.client.get("/items/")).resolves.toEqual([]);

    expect(seen).toEqual([
      {
        method: "POST",
        path: "/token/refresh/",
        requestedWith: "XMLHttpRequest",
        contentType: null,
        credentials: "include",
        body: "",
      },
    ]);
    expect(runtime.session.getState().status).toBe("authenticated");
  });

  it("bearer mode: a POST with the refresh token in the body, as before", async () => {
    const { seen } = serve(pair);
    const runtime = createAuthRuntime({ baseUrl: BASE, cookieMode: false });
    runtime.session.adopt(authResponse("LOGGED_IN"));

    await runtime.client.get("/items/");

    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({
      method: "POST",
      requestedWith: "XMLHttpRequest",
      body: JSON.stringify({ refresh: "ref_1" }),
    });
  });

  it("sign-out: a POST with X-Requested-With and cookies", async () => {
    const { seen } = serve(pair);
    const runtime = createAuthRuntime({ baseUrl: BASE });
    runtime.session.adopt(authResponse("LOGGED_IN"));

    await runtime.session.logout();

    expect(seen).toEqual([
      {
        method: "POST",
        path: "/logout/",
        requestedWith: "XMLHttpRequest",
        contentType: null,
        credentials: "include",
        body: "",
      },
    ]);
  });

  it("concurrent 401s share one renewal", async () => {
    const { seen, items } = serve(pair);
    const runtime = createAuthRuntime({ baseUrl: BASE });
    runtime.session.adopt(authResponse("LOGGED_IN"));

    await Promise.all([1, 2, 3].map(() => runtime.client.get("/items/")));

    expect(seen.map((r) => r.method)).toEqual(["POST"]);
    expect(items()).toBe(6);
  });
});

describe("a refused renewal", () => {
  it.each([
    [401, "error.401.refresh_invalid", "expired"],
    [401, "error.401.refresh_revoked", "revoked"],
    [403, "stapel.http.403", "expired"],
  ] as const)("%i %s: signed out after one request", async (status, code, reason) => {
    const { seen, items } = serve(() => refusal(status, code));
    const onTeardown = vi.fn();
    const onSessionLost = vi.fn();
    const runtime = createAuthRuntime({ baseUrl: BASE, onTeardown, onSessionLost });
    runtime.session.adopt(authResponse("LOGGED_IN"));

    const reads = await Promise.allSettled([1, 2].map(() => runtime.client.get("/items/")));

    expect(reads.map((r) => r.status)).toEqual(["rejected", "rejected"]);
    expect(seen.map((r) => r.method)).toEqual(["POST"]);
    expect(items()).toBe(2);
    expect(runtime.session.getState()).toMatchObject({ user: null, tokens: null, status: "anonymous" });
    expect(runtime.session.getSessionManager().getStatus()).toBe("unauthenticated");
    expect(onTeardown.mock.calls).toEqual([[reason]]);
    expect(onSessionLost).toHaveBeenCalledTimes(1);
  });
});

type Answer = () => Response;

/** Every answer to the renewal that says nothing about the session. */
const NO_VERDICT: ReadonlyArray<readonly [string, Answer]> = [
  ...[400, 404, 405, 408, 409, 410, 413, 422, 429, 500, 502, 503, 504].map(
    (status): [string, Answer] => [String(status), () => refusal(status, `error.${status}.any`)]
  ),
  ["a network failure", () => HttpResponse.error()],
];

describe.each([
  ["cookie", true],
  ["bearer", false],
] as const)("a renewal answered without a verdict, %s mode", (_mode, cookieMode) => {
  function signedIn(answer: Answer) {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const served = serve(answer);
    const onTeardown = vi.fn();
    const onSessionLost = vi.fn();
    const onUnavailable = vi.fn();
    const runtime = createAuthRuntime({ baseUrl: BASE, cookieMode, onTeardown, onSessionLost });
    runtime.session.getSessionManager().on("session:refresh-unavailable", onUnavailable);
    runtime.session.adopt(authResponse("LOGGED_IN"));
    return { ...served, runtime, onTeardown, onSessionLost, onUnavailable };
  }
  afterEach(() => vi.restoreAllMocks());

  it.each(NO_VERDICT)("%s: the session is kept, each waiting request rejects once", async (_name, answer) => {
    const page = signedIn(answer);
    const before = page.runtime.session.getState();

    const reads = await Promise.allSettled(
      [1, 2, 3].map(() => page.runtime.client.get("/items/"))
    );

    for (const read of reads) {
      expect(read).toMatchObject({
        status: "rejected",
        reason: { status: 401, code: "auth.token.expired" },
      });
    }
    expect(page.seen.map((r) => r.method)).toEqual(["POST"]);
    expect(page.items()).toBe(3);
    expect(page.onUnavailable).toHaveBeenCalledTimes(1);
    expect(page.runtime.session.getState()).toEqual(before);
    expect(page.runtime.session.getSessionManager().getStatus()).toBe("authenticated");
    expect(page.onTeardown).not.toHaveBeenCalled();
    expect(page.onSessionLost).not.toHaveBeenCalled();
  });

  it("the next call renews again, and goes through once the renewal succeeds", async () => {
    let answer: Answer = () => refusal(404, "stapel.http.404");
    const page = signedIn(() => answer());

    await expect(page.runtime.client.get("/items/")).rejects.toMatchObject({ status: 401 });
    answer = pair;
    await expect(page.runtime.client.get("/items/")).resolves.toEqual([]);

    expect(page.seen.map((r) => r.method)).toEqual(["POST", "POST"]);
    expect(page.runtime.session.getState().status).toBe("authenticated");
  });

  it("one renewal per call while the answer stays the same", async () => {
    const page = signedIn(() => refusal(404, "stapel.http.404"));

    for (let call = 0; call < 5; call += 1) {
      await expect(page.runtime.client.get("/items/")).rejects.toMatchObject({ status: 401 });
    }

    expect(page.seen.map((r) => r.method)).toEqual(Array(5).fill("POST"));
    expect(page.items()).toBe(5);
    expect(page.runtime.session.getState().status).toBe("authenticated");
  });
});

/** 2xx answers whose body holds no token pair. */
const NO_PAIR: ReadonlyArray<readonly [string, Answer]> = [
  ["an HTML body", () => new HttpResponse("<html></html>", { headers: { "content-type": "text/html" } })],
  ["broken JSON", () => new HttpResponse("{", { headers: { "content-type": "application/json" } })],
  ["an empty object", () => HttpResponse.json({})],
  ["no refresh token", () => HttpResponse.json({ access: "acc_2" })],
  ["no access token", () => HttpResponse.json({ refresh: "ref_2" })],
  ["empty tokens", () => HttpResponse.json({ access: "", refresh: "" })],
  ["tokens that are not strings", () => HttpResponse.json({ access: 1, refresh: {} })],
];

describe("a renewal answered 200 without a token pair", () => {
  const KEY = "stapel-auth:session";
  function signedIn(cookieMode: boolean, answer: Answer) {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const served = serve(answer, !cookieMode);
    const stored = new Map<string, unknown>();
    const storage: PersistStorage = {
      get: (key) => Promise.resolve(stored.get(key)),
      set: (key, value) => Promise.resolve(void stored.set(key, value)),
      del: (key) => Promise.resolve(void stored.delete(key)),
      keys: () => Promise.resolve([...stored.keys()]),
    };
    const onTeardown = vi.fn();
    const onSessionLost = vi.fn();
    const onUnavailable = vi.fn();
    const runtime = createAuthRuntime({ baseUrl: BASE, cookieMode, storage, onTeardown, onSessionLost });
    runtime.session.getSessionManager().on("session:refresh-unavailable", onUnavailable);
    runtime.session.adopt(authResponse("LOGGED_IN"));
    return { ...served, stored, runtime, onTeardown, onSessionLost, onUnavailable };
  }
  afterEach(() => vi.restoreAllMocks());

  it.each([...NO_PAIR, ["an empty body", () => new HttpResponse(null)] as const])(
    "bearer mode, %s: not renewed, the stored pair is kept, the next call renews with it",
    async (_name, body) => {
      let answer: Answer = body;
      const page = signedIn(false, () => answer());
      const before = page.runtime.session.getState();
      const storedBefore = page.stored.get(KEY);

      const reads = await Promise.allSettled(
        [1, 2].map(() => page.runtime.client.get("/items/"))
      );

      for (const read of reads) {
        expect(read).toMatchObject({
          status: "rejected",
          reason: { status: 401, code: "auth.token.expired" },
        });
      }
      expect(page.seen.map((r) => r.method)).toEqual(["POST"]);
      expect(page.items()).toBe(2); // no request is repeated
      expect(page.onUnavailable).toHaveBeenCalledTimes(1);
      expect(page.runtime.session.getState()).toEqual(before);
      expect(page.stored.get(KEY)).toEqual(storedBefore);
      expect(page.onTeardown).not.toHaveBeenCalled();
      expect(page.onSessionLost).not.toHaveBeenCalled();

      answer = pair;
      await expect(page.runtime.client.get("/items/")).resolves.toEqual([]);
      expect(page.seen.map((r) => r.body)).toEqual(Array(2).fill(JSON.stringify({ refresh: "ref_1" })));
      expect(page.runtime.session.getState().tokens).toEqual({ access: "acc_2", refresh: "ref_2" });
    }
  );

  it.each(NO_PAIR)("cookie mode, %s: renewed, the cookies are the result", async (_name, body) => {
    const page = signedIn(true, body);

    await expect(page.runtime.client.get("/items/")).resolves.toEqual([]);

    expect(page.seen.map((r) => r.method)).toEqual(["POST"]);
    expect(page.items()).toBe(2);
    expect(page.onUnavailable).not.toHaveBeenCalled();
    expect(page.runtime.session.getState().status).toBe("authenticated");
  });

  it("cookie mode, an empty body: the session is kept, not renewed", async () => {
    const page = signedIn(true, () => new HttpResponse(null));

    await expect(page.runtime.client.get("/items/")).rejects.toMatchObject({ status: 401 });

    expect(page.onUnavailable).toHaveBeenCalledTimes(1);
    expect(page.runtime.session.getState().status).toBe("authenticated");
    expect(page.onTeardown).not.toHaveBeenCalled();
  });
});

describe("answers to the other session requests", () => {
  afterEach(() => vi.restoreAllMocks());

  // The renewal succeeded; what is refused is the question whose pair it is.
  it.each([400, 403, 404, 429, 503])("me/ answering %i for a new pair keeps it: nobody said whose it is", async (status) => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    serve(pair);
    server.use(http.get(`${BASE}/me/`, () => refusal(status, `error.${status}.any`)));
    const runtime = createAuthRuntime({ baseUrl: BASE, bootstrapProbe: "always" });

    await runtime.session.restore();

    expect(runtime.session.getState()).toMatchObject({ user: null, startProblem: { reason: "no_answer" } });
    expect(runtime.session.getState().tokens).not.toBeNull();
    expect(runtime.session.getAccount()).toBe("unknown");
  });

  it.each([
    [401, "error.401.unauthorized"],
    [401, "error.401.account_disabled"],
    [403, "error.403.password_change_required"],
  ])("me/ answering %i %s for a new pair clears it", async (status, code) => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    serve(pair);
    server.use(http.get(`${BASE}/me/`, () => refusal(status, code)));
    const runtime = createAuthRuntime({ baseUrl: BASE, bootstrapProbe: "always" });

    await runtime.session.restore();

    expect(runtime.session.getState()).toMatchObject({ user: null, tokens: null });
    expect(runtime.session.getAccount()).toBe("none");
  });

  it.each([400, 404, 500])("sign-out answered %i still signs out", async (status) => {
    server.use(http.post(`${BASE}/logout/`, () => refusal(status, `error.${status}.any`)));
    const onTeardown = vi.fn();
    const runtime = createAuthRuntime({ baseUrl: BASE, onTeardown });
    runtime.session.adopt(authResponse("LOGGED_IN"));

    await runtime.session.logout();

    expect(runtime.session.getState().status).toBe("anonymous");
    expect(onTeardown.mock.calls).toEqual([["logout"]]);
  });

  it("a sign-in after a kept session replaces it", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    serve(() => refusal(404, "stapel.http.404"));
    const runtime = createAuthRuntime({ baseUrl: BASE });
    runtime.session.adopt(authResponse("LOGGED_IN"));
    await expect(runtime.client.get("/items/")).rejects.toMatchObject({ status: 401 });

    const next = authResponse("LOGGED_IN");
    runtime.session.adopt({ ...next, user: { ...next.user, id: "u_2" } });

    expect(runtime.session.getState()).toMatchObject({ status: "authenticated", user: { id: "u_2" } });
  });

  it.each([
    [401, "none"],
    [403, "none"],
    [404, "unknown"],
    [503, "unknown"],
  ] as const)("a cold start whose renewal answers %i: account %s, no teardown", async (status, account) => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { seen } = serve(() => refusal(status, `error.${status}.any`));
    const onTeardown = vi.fn();
    const runtime = createAuthRuntime({ baseUrl: BASE, bootstrapProbe: "always", onTeardown });

    await runtime.session.restore();

    expect(seen.map((r) => r.method)).toEqual(["POST"]);
    expect(runtime.session.getSessionManager().getStatus()).toBe("unauthenticated");
    expect(runtime.session.getAccount()).toBe(account);
    expect(onTeardown).not.toHaveBeenCalled();
  });

  describe.each([true, false])("a request before the start has settled, refused and its renewal too (cookie mode: %s)", (cookieMode) => {
    it.each(["no restore()", "a restore() that is reading the storage"])("%s: one renewal, no second call", async (when) => {
      vi.spyOn(console, "warn").mockImplementation(() => undefined);
      const { seen, items } = serve(() => refusal(401, "error.401.refresh_invalid"));
      let read!: () => void;
      const reading = new Promise<undefined>((resolve) => (read = () => resolve(undefined)));
      const storage = { get: () => reading, set: async () => undefined, del: async () => undefined } as PersistStorage;
      const onTeardown = vi.fn();
      const onSessionLost = vi.fn();
      const runtime = createAuthRuntime({ baseUrl: BASE, cookieMode, bootstrapProbe: "off", storage, onTeardown, onSessionLost });
      const manager = runtime.session.getSessionManager();
      const refreshed = vi.fn();
      manager.on("session:refreshed", refreshed);
      const start = when === "no restore()" ? undefined : runtime.session.restore();

      await expect(runtime.client.get("/items/")).rejects.toMatchObject({ status: 401 });
      read();
      await start;

      expect(items()).toBe(1);
      expect(seen.map((r) => r.path)).toEqual(cookieMode ? ["/token/refresh/"] : []);
      expect(refreshed).not.toHaveBeenCalled();
      expect(onTeardown).not.toHaveBeenCalled();
      expect(onSessionLost).not.toHaveBeenCalled();
      expect(manager.getStatus()).toBe("unauthenticated");
    });
  });
});
