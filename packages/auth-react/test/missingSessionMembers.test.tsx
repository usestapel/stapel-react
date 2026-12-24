/**
 * A host's own `AuthSession` or `AuthApi` object written in plain JS may lack a
 * member its type requires: the package goes on without it and, in a
 * development build, names it once in a warning.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement, ReactNode } from "react";
import { I18nProvider, createI18n } from "@stapel/core";
import {
  AuthProvider,
  PasswordChange,
  PasswordlessLogin,
  createAuthRuntime,
  createDelayedContactChangeFlow,
  registerAuthI18n,
  useContactReleasedNotice,
  useCredentialsRemoved,
} from "../src/index.js";
import type { AuthApi, AuthRuntime, AuthSession, PasswordChangeBag, PasswordlessLoginBag } from "../src/index.js";
import { ContactReleasedNotice } from "../src/default/index.js";
import { authResponse, testUser } from "./helpers.js";

const BASE = "https://auth.stapel.example/auth/api/v1";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  cleanup();
  server.resetHandlers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
afterAll(() => server.close());

const reported = {
  ...authResponse("LOGGED_IN"),
  contact_released_from_another_account: true,
  credentials_removed: ["password"],
};

/** A runtime whose session object is the package's, less `members`. */
function without(...members: (keyof AuthSession)[]): AuthRuntime {
  const runtime = createAuthRuntime({ baseUrl: BASE });
  const kept = Object.entries(runtime.session).filter(([name]) => !members.includes(name as keyof AuthSession));
  return { ...runtime, session: Object.fromEntries(kept) as unknown as AuthSession };
}

function wrap(runtime: AuthRuntime, children: ReactNode): ReactElement {
  const i18n = createI18n({ locale: "en" });
  registerAuthI18n(i18n);
  return (
    <QueryClientProvider client={new QueryClient()}>
      <I18nProvider i18n={i18n}>
        <AuthProvider runtime={runtime}>{children}</AuthProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}

function Both({ id }: { id: string }): ReactElement {
  const contact = useContactReleasedNotice();
  const removed = useCredentialsRemoved();
  return (
    <button
      type="button"
      data-testid={id}
      onClick={() => {
        contact.dismiss();
        removed.dismiss();
      }}
    >
      {`${String(contact.visible)}:${removed.credentials.join()}`}
    </button>
  );
}

const warnings = (spy: { mock: { calls: unknown[][] } }, member: string): number =>
  spy.mock.calls.filter((call) => String(call[0]).includes(member)).length;

describe.each(["development", "production"])("in a %s build", (build) => {
  const once = build === "production" ? 0 : 1;

  it.each(["dismissContactReleased", "dismissCredentialsRemoved"] as const)(
    "a session without %s: closing hides the notice everywhere",
    (member) => {
      vi.stubEnv("NODE_ENV", build);
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const runtime = without(member);
      const view = render(wrap(runtime, <><Both id="one" /><Both id="two" /></>));
      act(() => runtime.session.adopt(reported));
      expect(screen.getByTestId("two").textContent).toBe("true:password");
      fireEvent.click(screen.getByTestId("one"));
      fireEvent.click(screen.getByTestId("one"));
      expect(screen.getByTestId("one").textContent).toBe("false:");
      expect(screen.getByTestId("two").textContent).toBe("false:");
      // Another mount of the same session object.
      view.unmount();
      render(wrap(runtime, <Both id="three" />));
      expect(screen.getByTestId("three").textContent).toBe("false:");
      expect(warnings(warn, `AuthSession.${member}`)).toBe(once);
    }
  );

  it("the default skin's notice closes", () => {
    vi.stubEnv("NODE_ENV", build);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const runtime = without("dismissContactReleased", "dismissCredentialsRemoved");
    render(wrap(runtime, <ContactReleasedNotice />));
    act(() => runtime.session.adopt(reported));
    for (const button of screen.getAllByRole("button", { name: "Got it" })) fireEvent.click(button);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(warnings(warn, "AuthSession.dismissContactReleased")).toBe(once);
    expect(warnings(warn, "AuthSession.dismissCredentialsRemoved")).toBe(once);
  });

  it("a password set with no dismissCredentialsRemoved", async () => {
    vi.stubEnv("NODE_ENV", build);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    server.use(http.post(`${BASE}/password/change/`, () => HttpResponse.json(authResponse("LOGGED_IN"))));
    const runtime = without("dismissCredentialsRemoved");
    let bag: PasswordChangeBag | undefined;
    render(wrap(runtime, <><PasswordChange>{(b) => ((bag = b), null)}</PasswordChange><Both id="one" /></>));
    act(() => runtime.session.adopt(reported));
    act(() => bag?.changeWithPassword("old-password-1", "new-password-1"));
    await waitFor(() => expect(bag?.state.step).toBe("changed"));
    expect(screen.getByTestId("one").textContent).toBe("true:");
    expect(warnings(warn, "AuthSession.dismissCredentialsRemoved")).toBe(once);
  });

  it.each([
    ["a guest", true, {}],
    ["a member", false, { for_current_account: false }],
    ["nobody", null, { for_current_account: false }],
  ] as const)("a code request with no getAccount, by %s", async (_who, anonymous, sent) => {
    vi.stubEnv("NODE_ENV", build);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const bodies: Record<string, unknown>[] = [];
    server.use(
      http.post(`${BASE}/email/request/`, async ({ request }) => {
        bodies.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json({ message: "ok" });
      })
    );
    const runtime = without("getAccount");
    let bag: PasswordlessLoginBag | undefined;
    render(wrap(runtime, <PasswordlessLogin>{(b) => ((bag = b), null)}</PasswordlessLogin>));
    if (anonymous !== null) {
      act(() =>
        runtime.session.adopt({ ...authResponse("LOGGED_IN"), user: testUser({ is_anonymous: anonymous }) })
      );
    }
    for (let i = 0; i < 2; i += 1) {
      act(() => bag?.requestCode("email", "a@b.example"));
      await waitFor(() => expect(bodies.length).toBe(i + 1));
      await waitFor(() => expect(bag?.state.step).toBe("codeSent"));
      act(() => bag?.reset());
    }
    expect(bodies[0]).toEqual({ email: "a@b.example", ...sent });
    expect(warnings(warn, "AuthSession.getAccount")).toBe(once);
  });

  it("an api without changeDelayedRequestNew: the request ends in an error", async () => {
    vi.stubEnv("NODE_ENV", build);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const api = { ...createAuthRuntime({ baseUrl: BASE }).api } as Partial<AuthApi>;
    delete api.changeDelayedRequestNew;
    const flow = createDelayedContactChangeFlow({ api: api as AuthApi, channel: "email" });
    await flow.requestCode("a@b.example");
    await flow.requestCode("a@b.example");
    const state = flow.machine.getState();
    expect(state.step).toBe("idle");
    expect(state.step === "idle" && state.error !== undefined).toBe(true);
    expect(warnings(warn, "AuthApi.changeDelayedRequestNew")).toBe(once);
  });
});
