/**
 * The sign-in panel leaves the sign-in page once a sign-in lands.
 *
 * After an OTP "Verified" the panel stayed on `/login` with nothing to do
 * (Tier-0 e2e D13). The panel now reports the transition to a non-guest
 * session through `onAuthenticated` (or leaves for `?next=` / `/` itself).
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement, ReactNode } from "react";
import { I18nProvider, createI18n } from "@stapel/core";
import { createAuthRuntime } from "../src/model/runtime.js";
import type { AuthRuntime } from "../src/model/runtime.js";
import { AuthProvider } from "../src/headless/AuthProvider.js";
import { registerAuthI18n } from "../src/i18n/keys.js";
import { AuthPanel } from "../src/default/index.js";
import { BASE, authResponse, testUser } from "./helpers.js";
import { vi } from "vitest";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => server.close());

/** A minimal, complete `AuthMethodInfo` for a fixture's `methods[]` entry. */
function method(
  id: string,
  placement: "main" | "bottom" | "overflow",
  order: number,
  interaction: "inline" | "modal" | "redirect" = placement === "main" ? "inline" : id === "oauth" ? "redirect" : "modal"
) {
  return { id, enabled: true, placement, order, interaction, icon_svg: "" };
}

const CAPABILITIES = {
  registration: {
    phone: false,
    email: true,
    password: false,
    oauth: [],
    sso: false,
    anonymous: false,
  },
  login: {
    phone: true,
    email: true,
    password: true,
    oauth: [],
    sso: false,
    qr: true,
    passkey: true,
    magic_link: false,
  },
  methods: [
    method("email", "main", 0),
    method("phone", "main", 1),
    method("qr", "bottom", 0),
    method("passkey", "bottom", 1),
    method("password", "overflow", 0),
  ],
};

function wrap(runtime: AuthRuntime, children: ReactNode): ReactElement {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const i18n = createI18n({ locale: "en" });
  registerAuthI18n(i18n);
  return (
    <QueryClientProvider client={queryClient}>
      <I18nProvider i18n={i18n}>
        <AuthProvider runtime={runtime}>{children}</AuthProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}

function serveCapabilities(): AuthRuntime {
  server.use(
    http.get(`${BASE}/capabilities/`, () => HttpResponse.json(CAPABILITIES))
  );
  return createAuthRuntime({ baseUrl: BASE });
}

describe("the return path of the address", () => {
  const original = window.location;
  afterEach(() => {
    Object.defineProperty(window, "location", { configurable: true, value: original });
    window.history.replaceState(null, "", "/");
  });

  it.each([
    ["/%5Cother.example", "/home"],
    ["%2Finbox", "/inbox"],
  ])("?next=%s leads to %s", async (next, target) => {
    const runtime = serveCapabilities();
    window.history.replaceState(null, "", `/login?next=${next}`);
    const assign = vi.fn();
    const { search, href, origin } = window.location;
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...original, search, href, origin, assign },
    });
    render(wrap(runtime, <AuthPanel mode="light" afterSignInHref="/home" />));
    await screen.findByRole("tab", { name: "Email" });
    act(() => runtime.session.adopt(authResponse("LOGGED_IN")));
    await waitFor(() => expect(assign.mock.calls).toEqual([[target]]));
  });
});

describe("<AuthPanel onAuthenticated/>", () => {
  it("fires once when a sign-in lands on the open panel", async () => {
    const runtime = serveCapabilities();
    const onAuthenticated = vi.fn();
    render(wrap(runtime, <AuthPanel mode="light" onAuthenticated={onAuthenticated} />));
    await waitFor(() => expect(screen.getByRole("tab", { name: "Email" })).toBeDefined());
    expect(onAuthenticated).not.toHaveBeenCalled();
    act(() => {
      runtime.session.adopt(authResponse("LOGGED_IN"));
    });
    await waitFor(() => expect(onAuthenticated).toHaveBeenCalledTimes(1));
  });

  it("does not fire for a guest session", async () => {
    const runtime = serveCapabilities();
    const onAuthenticated = vi.fn();
    render(wrap(runtime, <AuthPanel mode="light" onAuthenticated={onAuthenticated} />));
    await waitFor(() => expect(screen.getByRole("tab", { name: "Email" })).toBeDefined());
    act(() => {
      runtime.session.adopt({
        ...authResponse("LOGGED_IN"),
        user: testUser({ is_anonymous: true }),
      });
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(onAuthenticated).not.toHaveBeenCalled();
  });
});

describe("a sign-in with the released-contact notice", () => {
  const released = { ...authResponse("LOGGED_IN"), contact_released_from_another_account: true };
  const NOTICE = /^This email or phone was listed in another account/;
  const assign = vi.fn();
  const original = window.location;

  function stubLocation(): void {
    assign.mockClear();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...original, search: window.location.search, href: window.location.href, assign },
    });
  }
  afterEach(() => {
    Object.defineProperty(window, "location", { configurable: true, value: original });
    window.history.replaceState(null, "", "/");
  });

  it("waits for the notice, alone on the panel, then reports once", async () => {
    const runtime = serveCapabilities();
    const onAuthenticated = vi.fn();
    render(wrap(runtime, <AuthPanel mode="light" onAuthenticated={onAuthenticated} />));
    await screen.findByRole("tab", { name: "Email" });
    act(() => runtime.session.adopt(released));
    await screen.findByText(NOTICE);
    expect(onAuthenticated).not.toHaveBeenCalled();
    expect(screen.queryByRole("tab")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getAllByRole("button").length).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(onAuthenticated).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(NOTICE)).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("without onAuthenticated the page is left only after it", async () => {
    const runtime = serveCapabilities();
    window.history.replaceState(null, "", "/login?next=%2Finbox");
    stubLocation();
    render(wrap(runtime, <AuthPanel mode="light" />));
    await screen.findByRole("tab", { name: "Email" });
    act(() => runtime.session.adopt(released));
    fireEvent.click(await screen.findByRole("button", { name: "Continue" }));
    expect(assign.mock.calls).toEqual([["/inbox"]]);
  });

  it("after an OAuth redirect the page waits too", async () => {
    server.use(
      http.post(`${BASE}/token/refresh/`, () => HttpResponse.json({ access: "a", refresh: "r" })),
      http.get(`${BASE}/me/`, () => HttpResponse.json(testUser())),
      http.get(`${BASE}/capabilities/`, () => HttpResponse.json(CAPABILITIES))
    );
    window.history.replaceState(null, "", "/login?contact_released_from_another_account=true");
    const onAuthenticated = vi.fn();
    const runtime = createAuthRuntime({ baseUrl: BASE, bootstrapProbe: "always" });
    render(wrap(runtime, <AuthPanel mode="light" onAuthenticated={onAuthenticated} />));
    fireEvent.click(await screen.findByRole("button", { name: "Continue" }));
    await waitFor(() => expect(onAuthenticated).toHaveBeenCalledTimes(1));
  });

  it.each([
    ["false", { ...authResponse("LOGGED_IN"), contact_released_from_another_account: false }],
    ["absent", authResponse("LOGGED_IN")],
  ])("the flag %s: left at once, nothing else drawn", async (_name, response) => {
    const runtime = serveCapabilities();
    const order: string[] = [];
    runtime.session.subscribe(() => order.push(runtime.session.getState().status));
    render(
      wrap(runtime, <AuthPanel mode="light" onAuthenticated={() => order.push("left")} />)
    );
    await screen.findByRole("tab", { name: "Email" });
    const drawn = screen.getByTestId("auth-panel").innerHTML;
    order.length = 0;
    // No wait: the leave happens in the same step as the sign-in.
    act(() => runtime.session.adopt(response));
    expect(order).toEqual(["authenticated", "left"]);
    expect(screen.getByTestId("auth-panel").innerHTML).toBe(drawn);
  });
});
