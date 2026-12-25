import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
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
 * that answers 200 once a refresh has succeeded. Records refreshes and logouts.
 */
function serve(respond: () => Response): { seen: Seen[]; items: () => number } {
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
    http.get(`${BASE}/items/`, () => {
      items += 1;
      return renewed ? HttpResponse.json([]) : refusal(401, "auth.token.expired");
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
    [405, "stapel.http.405", "expired"],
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
