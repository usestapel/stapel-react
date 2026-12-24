/**
 * "Continue" on the signed-in step: an account the screen did not name is shown
 * before anybody goes on as it, and going on as another account leaves the token
 * pair of the previous one behind.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { I18nProvider, createI18n } from "@stapel/core";
import { AuthPanel } from "../src/default/index.js";
import { AuthProvider, createAuthRuntime, registerAuthI18n } from "../src/index.js";
import type { AuthTokens, StapelUser } from "../src/index.js";
import { BASE, authResponse, testUser } from "./helpers.js";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => server.close());

const STEP = "auth-already-signed-in";
const X = testUser({ id: "x", email: "x@app.example" });
const Y = testUser({ id: "y", email: "y@app.example" });
const Z = testUser({ id: "z", email: "z@app.example" });
const GUEST = testUser({ id: "g", username: "guest", email: null, is_anonymous: true });
const PAIR_X: AuthTokens = { access: "access-x", refresh: "refresh-x" };
const PAIR_Y: AuthTokens = { access: "access-y", refresh: "refresh-y" };
const BLANK: AuthTokens = { access: "", refresh: "" };

const refuse = (status: number, code = `error.${status}.x`): Response =>
  HttpResponse.json({ status, localizable_error: code, error: "Refused.", params: {} }, { status });
const says = (user: StapelUser) => (): Response => HttpResponse.json(user);

type Me = (request: Request) => Response | Promise<Response>;
interface Sent {
  readonly path: string;
  readonly auth: string | null;
  readonly body: string;
}

interface Options {
  readonly user?: StapelUser;
  readonly tokens?: AuthTokens;
  readonly cookieMode?: boolean;
}

/** `answers`: what `me/` gives, in order; the last one repeats. */
function open(answers: readonly Me[], { user, tokens = PAIR_X, cookieMode = true }: Options = {}) {
  const sent: Sent[] = [];
  const note = async (path: string, request: Request): Promise<void> => {
    sent.push({ path, auth: request.headers.get("authorization"), body: await request.clone().text() });
  };
  const axes = { email: true, phone: false, password: false, oauth: [], sso: false };
  let reads = 0;
  let stale = true;
  // As stapel-auth: a refresh token in the body is used before the cookie's, which is Y's.
  const refresh = async ({ request }: { request: Request }): Promise<Response> => {
    await note("refresh", request);
    const body = await request.clone().text();
    return HttpResponse.json(body.includes(PAIR_X.refresh) ? PAIR_X : PAIR_Y);
  };
  server.use(
    http.get(`${BASE}/capabilities/`, () =>
      HttpResponse.json({
        registration: { ...axes, anonymous: false },
        login: { ...axes, qr: false, passkey: false, magic_link: false },
        methods: [{ id: "email", enabled: true, placement: "main", order: 0, interaction: "inline", icon_svg: "" }],
      })
    ),
    http.post(`${BASE}/email/request/`, () => refuse(409, "error.409.already_signed_in")),
    http.get(`${BASE}/me/`, async ({ request }) => {
      await note("me", request);
      return (answers[Math.min(reads++, answers.length - 1)] as Me)(request);
    }),
    http.get(`${BASE}/token/refresh/`, refresh),
    http.post(`${BASE}/token/refresh/`, refresh),
    // The first read finds the access token run out.
    http.get(`${BASE}/sessions/`, async ({ request }) => {
      await note("sessions", request);
      if (!stale) return HttpResponse.json([]);
      stale = false;
      return refuse(401, "error.401.unauthorized");
    })
  );
  const stored = new Map<string, unknown>();
  const storage = {
    get: async (key: string) => stored.get(key),
    set: async (key: string, value: unknown) => void stored.set(key, value),
    del: async (key: string) => void stored.delete(key),
  } as NonNullable<Parameters<typeof createAuthRuntime>[0]["storage"]>;
  // In cookie mode a pair is only ever in memory, and a stored session read on mount clears it.
  const runtime = createAuthRuntime({ baseUrl: BASE, cookieMode, ...(cookieMode ? {} : { storage }) });
  if (user) runtime.session.adopt({ ...authResponse(), user, tokens });
  const i18n = createI18n({ locale: "en" });
  registerAuthI18n(i18n);
  const onAuthenticated = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <I18nProvider i18n={i18n}>
        <AuthProvider runtime={runtime}>
          <AuthPanel mode="light" onAuthenticated={onAuthenticated} />
        </AuthProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
  return { sent, stored, runtime, onAuthenticated, reads: () => reads };
}

const said = (): string | null | undefined => screen.queryByTestId(STEP)?.firstElementChild?.textContent;
const press = (): boolean => fireEvent.click(screen.getByRole("button", { name: /Continue/ }));

async function reach(): Promise<void> {
  const field = await screen.findByPlaceholderText("you@example.com");
  fireEvent.change(field, { target: { value: "typed@app.example" } });
  fireEvent.click(screen.getByRole("button", { name: "Send code" }));
  await screen.findByTestId(STEP);
}

/** Continue shows `email`, with nobody gone on and `held` still in the session. */
async function shows(t: ReturnType<typeof open>, email: string, held: StapelUser | null): Promise<void> {
  press();
  await waitFor(() => expect(t.onAuthenticated.mock.calls.length > 0 || said()?.includes(email)).toBe(true));
  expect(t.onAuthenticated).not.toHaveBeenCalled();
  expect(said()).toBe(`You are signed in as ${email}`);
  expect(t.runtime.session.getState().user).toEqual(held);
}

async function goesOn(t: ReturnType<typeof open>, user: StapelUser): Promise<void> {
  press();
  await waitFor(() => expect(t.onAuthenticated).toHaveBeenCalledTimes(1));
  expect(t.runtime.session.getState()).toMatchObject({ user, status: "authenticated" });
}

describe("nobody is named on the step", () => {
  it.each<[string, Me, StapelUser | null]>([
    ["the read for the name failed", () => refuse(500), null],
    ["the read for the name found a guest", says(GUEST), GUEST],
  ])("%s: Continue names the account, the next one goes on", async (_name, first, held) => {
    const t = open([first, says(Y)], held ? { user: held } : {});
    await reach();
    await waitFor(() => expect(t.reads()).toBe(1));
    expect(said()).toBe("You are signed in");
    await shows(t, "y@app.example", held);
    await goesOn(t, Y);
  });

  it("Continue before the read for the name returns", async () => {
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    const t = open([async () => (await held, HttpResponse.json(X)), says(Y)]);
    await reach();
    expect(said()).toBe("You are signed in");
    await shows(t, "y@app.example", null);
    // The late answer changes nothing.
    release();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(said()).toBe("You are signed in as y@app.example");
    await goesOn(t, Y);
  });

  it("an answer without an id is shown first too", async () => {
    const { id: _id, ...nameless } = Y;
    const t = open([() => refuse(500), () => HttpResponse.json(nameless)]);
    await reach();
    await waitFor(() => expect(t.reads()).toBe(1));
    await shows(t, "y@app.example", null);
  });
});

it("every other account is shown before anybody goes on as it", async () => {
  const t = open([says(Y), says(Z)], { user: X });
  await reach();
  await shows(t, "y@app.example", X);
  await shows(t, "z@app.example", X);
  await goesOn(t, Z);
});

describe.each([true, false])("the token pair, cookieMode %s", (cookieMode) => {
  it.each([
    ["an account", X],
    ["a guest", GUEST],
  ])("of %s stays behind when another account goes on", async (_name, user) => {
    const t = open([says(Y)], { user, cookieMode });
    await reach();
    if (user === X) await shows(t, "y@app.example", X);
    else await waitFor(() => expect(said()).toContain("y@app.example"));
    await goesOn(t, Y);
    expect(t.runtime.session.getState().tokens).toEqual(BLANK);
    expect(JSON.stringify([...t.stored.values()])).not.toContain("-x");

    // A read that is refused, the refresh, and the read again: none as X.
    const from = t.sent.length;
    await t.runtime.client.get("/sessions/");
    const after = t.sent.slice(from);
    expect(after.map(({ path }) => path)).toEqual(["sessions", "refresh", "sessions"]);
    expect(JSON.stringify(after)).not.toContain("-x");
    expect(after.map(({ auth }) => auth)).toEqual([null, null, cookieMode ? null : `Bearer ${PAIR_Y.access}`]);
    expect(after[1]?.body).toBe(cookieMode ? "" : JSON.stringify({ refresh: "" }));
    expect(t.runtime.session.getState()).toMatchObject({ user: Y, tokens: PAIR_Y });
  });

  it("is kept when the same account goes on", async () => {
    const t = open([says(X)], { user: X, cookieMode });
    await reach();
    const before = t.runtime.session.getState();
    await goesOn(t, X);
    expect(t.runtime.session.getState()).toBe(before);
    expect(before.tokens).toEqual(PAIR_X);
  });
});

it("a pair whose account was never read is kept: it may be what me/ answered", async () => {
  const t = open([() => refuse(503), says(Y)], { cookieMode: false });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  await t.runtime.session.setTokens(PAIR_Y);
  vi.restoreAllMocks();
  expect(t.runtime.session.getState()).toMatchObject({ user: null, tokens: PAIR_Y });
  await reach();
  await waitFor(() => expect(said()).toBe("You are signed in as y@app.example"));
  await goesOn(t, Y);
  expect(t.runtime.session.getState().tokens).toEqual(PAIR_Y);
});

it("without cookies me/ answers for the token sent, so the account does not change", async () => {
  const byToken: Me = (request) =>
    request.headers.get("authorization") === `Bearer ${PAIR_X.access}` ? says(X)() : refuse(401);
  const t = open([byToken], { user: X, cookieMode: false });
  await reach();
  await goesOn(t, X);
  expect(t.runtime.session.getState().tokens).toEqual(PAIR_X);
});
