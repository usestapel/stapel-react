/** The start of a page that cannot find out who is signed in, and the end of a step-up nobody finishes. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { AuthPanel } from "../src/default/index.js";
import { createAuthRuntime } from "../src/model/runtime.js";
import type { AuthRuntime } from "../src/model/runtime.js";
import { document_, mount } from "./capabilitiesHarness.js";
import { holdClock, pass, until } from "./clock.js";
import { authResponse, testUser } from "./helpers.js";

const json = (body: object, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const refusal = (status: number, code: string) => (): Response =>
  json({ localizable_error: code, error: "", params: {} }, status);
const silent = (): Promise<Response> => new Promise(() => undefined);
type Answer = () => Response | Promise<Response>;

/** A page with the cookies of a session and nothing stored. */
function page(me: Answer, renewal: Answer = () => json({ access: "a", refresh: "r" })): { runtime: AuthRuntime; answers: { me: Answer; renewal: Answer } } {
  const answers = { me, renewal };
  const runtime = createAuthRuntime({
    baseUrl: "https://app.example/auth/api/v1",
    bootstrapProbe: "always",
    fetch: (input) => {
      const path = String(input);
      if (path.endsWith("/me/")) return Promise.resolve(answers.me());
      if (path.endsWith("/token/refresh/")) return Promise.resolve(answers.renewal());
      if (path.endsWith("/capabilities/")) return Promise.resolve(json(document_()));
      if (path.endsWith("/things/"))
        return Promise.resolve(json({ verification: { challenge_id: "c", scope: "s", factors: ["totp"] } }, 403));
      return Promise.resolve(json({}));
    },
  });
  return { runtime, answers };
}

beforeEach(() => void vi.spyOn(console, "warn").mockImplementation(() => undefined));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const email = (): HTMLElement | null => screen.queryByPlaceholderText("you@example.com");

it.each<[string, Answer, Answer?]>([
  ["me/ 503", refusal(503, "error.503.any")],
  ["me/ 429", refusal(429, "error.429.rate_limit")],
  ["me/ 403 of a proxy", () => new Response("<html>", { status: 403 })],
  ["me/ cut", () => Promise.reject(new TypeError("Failed to fetch"))],
  ["a renewal without an answer", () => json(testUser()), refusal(502, "error.502.any")],
])("%s: no answer and a way to ask again, not the form", async (_name, me, renewal) => {
  const { runtime, answers } = page(me, renewal);
  mount(<AuthPanel />, { ready: runtime });
  await screen.findByText("The server did not answer. Try again.");
  expect(email()).toBeNull();
  expect(runtime.session.getState().startProblem).toEqual({ reason: "no_answer" });
  expect(runtime.session.getAccount()).toBe("unknown");

  answers.me = refusal(401, "error.401.unauthorized");
  answers.renewal = () => json({ access: "a", refresh: "r" });
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await until(() => expect(email()).not.toBeNull());
  expect(runtime.session.getState().startProblem).toBeUndefined();
});

it("asked again once the server is back: signed in", async () => {
  const { runtime, answers } = page(refusal(503, "error.503.any"));
  await runtime.session.restore();
  answers.me = () => json(testUser({ id: "u_9" }));
  await runtime.session.restore();
  expect(runtime.session.getState()).toMatchObject({ status: "authenticated", user: { id: "u_9" } });
  expect(runtime.session.getState().startProblem).toBeUndefined();
});

it("me/ that never answers is given 15 seconds", async () => {
  holdClock();
  const { runtime } = page(silent);
  const start = runtime.session.restore();
  await pass(14_990);
  expect(runtime.session.getState().startProblem).toBeUndefined();
  expect(runtime.session.getSessionManager().getStatus()).toBe("initializing");
  await pass(10);
  await start;
  expect(runtime.session.getState().startProblem).toEqual({ reason: "no_answer" });
  expect(runtime.session.getSessionManager().isReady()).toBe(true);
});

it.each<[string, Answer, Answer?]>([
  ["me/", refusal(401, "error.401.account_disabled")],
  ["the renewal", () => json(testUser()), refusal(401, "error.401.account_disabled")],
])("an account refused by %s: the server's words beside the form", async (_name, me, renewal) => {
  const { runtime } = page(me, renewal);
  mount(<AuthPanel />, { ready: runtime });
  await screen.findByText("This account has been disabled.");
  await until(() => expect(email()).not.toBeNull());
  expect(runtime.session.getState().startProblem).toMatchObject({ reason: "refused", error: { code: "error.401.account_disabled" } });
  expect(runtime.session.getAccount()).toBe("none");
  // Another account may sign in, and the words are about the first one.
  runtime.session.adopt(authResponse("LOGGED_IN"));
  expect(runtime.session.getState().startProblem).toBeUndefined();
});

it("a step-up nobody finishes ends with the session", async () => {
  const { runtime } = page(() => json(testUser()));
  runtime.session.adopt(authResponse("LOGGED_IN"));
  const request = runtime.client.post("/things/", {});
  await vi.waitFor(() => expect(runtime.verification.machine.getState().step).toBe("picking"));
  void runtime.session.logout();
  await expect(request).rejects.toMatchObject({ status: 403 });
  expect(runtime.verification.machine.getState().step).toBe("idle");
});
