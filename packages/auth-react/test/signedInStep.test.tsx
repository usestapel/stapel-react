/**
 * While the sign-in panel says that the browser is signed in already, it offers
 * that step's two buttons and nothing else, in both variants and both chromes,
 * with the step in the column, in a tab or in the dialog.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { I18nProvider, createI18n } from "@stapel/core";
import { AuthPanel } from "../src/default/index.js";
import type { AuthPanelProps } from "../src/default/index.js";
import { AuthProvider, createAuthRuntime, registerAuthI18n } from "../src/index.js";
import type { AuthSession } from "../src/index.js";
import { BASE, authResponse, testUser } from "./helpers.js";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => server.close());

const STEP = "auth-already-signed-in";
const ADA = testUser({ email: "ada@app.example" });
const OAUTH = [{ id: "acme", name: "Acme" }];

/** Where `email` and `phone` are drawn. */
type Layout = "lone" | "tabs" | "dialog";

function capabilities(layout: Layout): object {
  const entry = (id: string, placement: string, order: number, interaction: string): object => ({
    id, enabled: true, placement, order, interaction, icon_svg: "", can_login: true, can_register: true,
  });
  const axes = { email: true, phone: layout !== "lone", password: true, oauth: OAUTH, sso: true };
  return {
    registration: { ...axes, anonymous: true },
    login: { ...axes, qr: true, passkey: true, magic_link: true },
    methods: [
      entry("email", layout === "dialog" ? "overflow" : "main", 0, layout === "dialog" ? "modal" : "inline"),
      ...(layout === "lone" ? [] : [entry("phone", "main", 1, "inline")]),
      entry("oauth", "bottom", 0, "redirect"),
      entry("qr", "bottom", 1, "modal"),
      entry("passkey", "bottom", 2, "modal"),
      entry("password", "overflow", 1, "modal"),
      entry("magic_link", "overflow", 2, "modal"),
      entry("sso", "overflow", 3, "modal"),
    ],
  };
}

function open(layout: Layout, props: AuthPanelProps, session?: (own: AuthSession) => AuthSession) {
  server.use(
    http.get(`${BASE}/capabilities/`, () => HttpResponse.json(capabilities(layout))),
    http.post(`${BASE}/email/request/`, () =>
      HttpResponse.json({ error: "Refused.", localizable_error: "error.409.already_signed_in", params: {} }, { status: 409 })
    ),
    http.get(`${BASE}/me/`, () => HttpResponse.json(ADA)),
    http.post(`${BASE}/logout/`, () => HttpResponse.json({ status: "ok" }))
  );
  const own = createAuthRuntime({ baseUrl: BASE });
  own.session.adopt({ ...authResponse(), user: ADA });
  const runtime = session === undefined ? own : { ...own, session: session(own.session) };
  const i18n = createI18n({ locale: "en" });
  registerAuthI18n(i18n);
  const onAuthenticated = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <I18nProvider i18n={i18n}>
        <AuthProvider runtime={runtime}>
          <AuthPanel mode="light" legal={<a href="/terms">Terms</a>} onAuthenticated={onAuthenticated} {...props} />
        </AuthProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
  return { onAuthenticated };
}

/**
 * Everything a person could press or type into, as the accessibility tree has it,
 * less the host's own link and the button that closes the dialog.
 */
const controls = (): string[] =>
  ["button", "tab", "link", "textbox"]
    .flatMap((role) => screen.queryAllByRole(role))
    .map((control) => control.getAttribute("aria-label") ?? control.textContent ?? "")
    .filter((name) => name !== "Close" && name !== "Terms");

async function reach(layout: Layout): Promise<string[]> {
  await screen.findByTestId("auth-bottom-row");
  const before = controls();
  if (layout === "dialog") {
    fireEvent.click(screen.getByRole("button", { name: "More ways to sign in" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Email" }));
  }
  const field = await screen.findByPlaceholderText("you@example.com");
  fireEvent.change(field, { target: { value: "typed@app.example" } });
  fireEvent.click(within(field.closest("form") as HTMLFormElement).getByRole("button", { name: "Send code" }));
  await screen.findByTestId(STEP);
  return before;
}

const CASES = (["login", "register"] as const).flatMap((variant) =>
  (["card", "bare"] as const).flatMap((chrome) =>
    (["lone", "tabs", "dialog"] as const).map((layout) => [variant, chrome, layout] as const)
  )
);

describe.each(CASES)("%s, %s, %s", (variant, chrome, layout) => {
  it("only the two buttons of the step", async () => {
    open(layout, { variant, chrome });
    await reach(layout);
    await waitFor(() => expect(controls()).toEqual(["Continue", "Sign out"]));
    expect(screen.getByTestId(STEP).textContent).toContain("ada@app.example");
    expect(screen.queryByTestId("auth-bottom-row")).toBeNull();
    expect(screen.queryByTestId("auth-variant-switch")).toBeNull();
    expect(screen.getAllByText("Terms")).toHaveLength(1);
  });

  it("Sign out brings back the form with every other way", async () => {
    open(layout, { variant, chrome });
    const before = await reach(layout);
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() =>
      expect(screen.getByPlaceholderText<HTMLInputElement>("you@example.com").value).toBe("typed@app.example")
    );
    await screen.findByTestId("auth-bottom-row");
    if (layout === "dialog") fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(controls()).toEqual(before));
  });

  it("Continue leaves by the way a sign-in does", async () => {
    const { onAuthenticated } = open(layout, { variant, chrome });
    await reach(layout);
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(onAuthenticated).toHaveBeenCalledTimes(1));
  });
});

it("closing the dialog on the step brings back every other way", async () => {
  open("dialog", {});
  const before = await reach("dialog");
  await waitFor(() => expect(controls()).toEqual(["Continue", "Sign out"]));
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(controls()).toEqual(before));
});

it("an answer that comes after another tab was opened is shown", async () => {
  open("tabs", {});
  let release = (): void => undefined;
  const held = new Promise<void>((resolve) => (release = resolve));
  server.use(
    http.post(`${BASE}/email/request/`, async () => {
      await held;
      return HttpResponse.json({ localizable_error: "error.409.already_signed_in", error: "", params: {} }, { status: 409 });
    })
  );
  const field = await screen.findByPlaceholderText("you@example.com");
  fireEvent.change(field, { target: { value: "typed@app.example" } });
  fireEvent.click(screen.getByRole("button", { name: "Send code" }));
  fireEvent.click(screen.getByRole("tab", { name: "Phone" }));
  release();
  await waitFor(() => expect(controls()).toEqual(["Continue", "Sign out"]));
});

it("a session object without getAccount is named from its state", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  open("lone", {}, ({ getAccount: _absent, ...rest }) => rest as AuthSession);
  await reach("lone");
  expect(screen.getByTestId(STEP).textContent).toContain("You are signed in as ada@app.example");
  vi.restoreAllMocks();
});
