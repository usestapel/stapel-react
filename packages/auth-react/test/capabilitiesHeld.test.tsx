/** What a later read of the capabilities may not do to a person at work. */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { setupServer } from "msw/node";
import { http, HttpResponse } from "msw";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import {
  AuthPanel,
  AuthenticatorChangePanel,
  PasswordChangePanel,
  SecuritySettings,
  TotpManager,
} from "../src/default/index.js";
import { authQueryKeys } from "../src/index.js";
import type { Capabilities as CapabilitiesDocument } from "../src/index.js";
import { holdClock, pass, turn, until } from "./clock.js";
import { BASE, testUser } from "./helpers.js";
import { document_, holdCapabilities, mount, serveTheRest } from "./capabilitiesHarness.js";
import type { Capabilities, Mounted } from "./capabilitiesHarness.js";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterAll(() => server.close());
let caps: Capabilities;
beforeEach(() => {
  serveTheRest(server);
  caps = holdCapabilities(server);
});
afterEach(() => {
  vi.useRealTimers();
  server.resetHandlers();
});

const USER = testUser({ phone: "+15550001122", is_phone_verified: true });
const wait = (ms: number): Promise<void> => act(async () => new Promise((resolve) => setTimeout(resolve, ms)));
const whole = document_() as { login: object; registration: object; mfa: object; methods: object[] };
const cells = (): HTMLInputElement[] =>
  Array.from(document.querySelectorAll('input[autocomplete="one-time-code"]'));
const press = async (name: string | RegExp): Promise<void> => {
  fireEvent.click(await until(() => screen.getByRole("button", { name })));
};
async function readAgain(view: Mounted, status: number, body?: object): Promise<void> {
  const before = caps.reads();
  caps.answer(status, body);
  await act(async () => void view.client.invalidateQueries({ queryKey: authQueryKeys.capabilities() }));
  await until(() => {
    expect(caps.reads()).toBe(before + 1);
    expect(view.client.isFetching()).toBe(0);
  });
  // The page has drawn it.
  await turn();
  await turn();
}
/** The same server with everything the cards depend on turned off. */
const nothing = {
  ...whole,
  login: { ...whole.login, email: false, phone: false },
  registration: { ...whole.registration, email: false, phone: false },
  password: { management: false, reset: false },
  mfa: { totp: false, passkey: false },
};

describe("a card somebody has started in stays when its door closes", () => {
  const half = async (): Promise<HTMLInputElement> => {
    const field = await waitFor(() => {
      const found = document.querySelector<HTMLInputElement>("input[type=password]");
      if (!found) throw new Error("no field");
      return found;
    });
    fireEvent.change(field, { target: { value: "half" } });
    return field;
  };

  it("a code sent and half a new password", async () => {
    caps.answer(200, whole);
    const view = mount(<PasswordChangePanel />, { signedInAs: USER });
    await press("Send code");
    const field = await half();
    await readAgain(view, 200, nothing);
    expect(document.contains(field)).toBe(true);
    expect(field.value).toBe("half");
    expect(cells()).toHaveLength(4);
  });

  it("the old password half typed", async () => {
    server.use(http.get(`${BASE}/password/methods/`, () => HttpResponse.json({ methods: [{ method: "password" }] })));
    caps.answer(200, whole);
    const view = mount(<PasswordChangePanel />, { signedInAs: USER });
    const field = await half();
    await readAgain(view, 200, nothing);
    expect(document.contains(field)).toBe(true);
  });

  it("the code of a contact change", async () => {
    caps.answer(200, whole);
    const view = mount(<AuthenticatorChangePanel channel="email" />, { signedInAs: USER });
    await press("Change email");
    await press("Send code");
    await waitFor(() => expect(cells()).toHaveLength(4));
    const cell = cells()[0] as HTMLInputElement;
    fireEvent.input(cell, { target: { value: "7" } });
    await readAgain(view, 200, nothing);
    expect(document.contains(cell)).toBe(true);
    expect(cell.value).toBe("7");
  });

  it("the authenticator set-up; once the person closes it, the card goes", async () => {
    caps.answer(200, whole);
    const view = mount(<TotpManager />, { signedInAs: USER });
    await press("Set up");
    await waitFor(() => expect(cells()).toHaveLength(8));
    await readAgain(view, 200, nothing);
    expect(cells()).toHaveLength(8);
    await press("Close");
    await waitFor(() => expect(screen.queryByTestId("totp-manager")).toBeNull());
  });

  it("on the settings page; a card nobody has started in goes", async () => {
    caps.answer(200, whole);
    const view = mount(<SecuritySettings />, { signedInAs: USER });
    fireEvent.click(await waitFor(() => {
      const card = screen.getByTestId("password-change-panel");
      const send = Array.from(card.querySelectorAll("button")).find((one) => one.textContent === "Send code");
      if (!send) throw new Error("no button");
      return send;
    }));
    const field = await half();
    expect(screen.getByTestId("totp-manager")).toBeTruthy();
    await readAgain(view, 200, nothing);
    expect(document.contains(field)).toBe(true);
    expect(screen.queryByTestId("totp-manager")).toBeNull();
    expect(screen.queryByTestId("email-change-panel")).toBeNull();
  });
});

describe("the entry of the delayed contact change", () => {
  const delayed = { ...whole, contact_change: { delayed: true } } as unknown as CapabilitiesDocument;
  const entry = (): HTMLElement | null => screen.queryByRole("button", { name: /No access to your/ });

  it("stays through a read that fails", async () => {
    holdClock();
    caps.answer(200, delayed);
    const view = mount(<AuthenticatorChangePanel channel="email" />, { signedInAs: USER });
    await press("Change email");
    await until(() => expect(entry()).not.toBeNull());
    await readAgain(view, 500);
    expect(entry()).not.toBeNull();
    // And the server's own word takes it away, asked for after the pause.
    await pass(1_000);
    await readAgain(view, 200, whole);
    expect(entry()).toBeNull();
  });

  it("with a document from before this session: one failure is repeated, and it comes", async () => {
    holdClock();
    caps.answer(500);
    const { client } = mount(<AuthenticatorChangePanel channel="email" />, {
      signedInAs: USER,
      capabilities: { initial: delayed, readAt: Date.now() },
    });
    await press("Change email");
    const nothingAsked = (): void => {
      expect(client.isFetching()).toBe(0);
      expect(caps.reads()).toBe(1);
    };
    await until(nothingAsked);
    caps.answer(200, delayed);
    await pass(990);
    nothingAsked();
    expect(entry()).toBeNull();
    await pass(10);
    await until(() => expect(entry()).not.toBeNull());
    await pass(60_000);
    expect(caps.reads()).toBe(2);
  });
});

describe("the sign-in form, with other methods in a background read", () => {
  const email = (): HTMLInputElement => screen.getByPlaceholderText("you@example.com");
  const only = { ...whole, login: { ...whole.login, phone: false, password: false } } as unknown as CapabilitiesDocument;
  const start = async (): Promise<HTMLInputElement> => {
    mount(<AuthPanel />, { capabilities: { initial: only } });
    await waitFor(() => expect(caps.reads()).toBe(1));
    return email();
  };
  const answer = async (): Promise<void> => {
    caps.answer(200, whole);
    await wait(80);
  };

  it.each([
    ["pressed", (field: HTMLElement) => fireEvent.pointerDown(field)],
    ["clicked by an assistive tool", (field: HTMLElement) => fireEvent.click(field)],
    ["reached by Tab", (field: HTMLElement) => fireEvent.keyUp(field, { key: "Tab" })],
  ] as const)("a field somebody has %s stays, empty as it is", async (_how, touch) => {
    const field = await start();
    act(() => field.focus());
    touch(field);
    await answer();
    expect(email()).toBe(field);
    expect(document.activeElement).toBe(field);
    expect(screen.queryAllByRole("tab")).toHaveLength(0);
  });

  it("the focus the form took by itself holds nothing", async () => {
    const field = await start();
    expect(document.activeElement).toBe(field);
    await answer();
    expect(screen.queryAllByRole("tab").length).toBeGreaterThan(1);
  });

  it("after a press in it, the other side has the new methods", async () => {
    const field = await start();
    fireEvent.pointerDown(field);
    await answer();
    fireEvent.click(screen.getByTestId("auth-variant-switch"));
    fireEvent.click(screen.getByTestId("auth-variant-switch"));
    await waitFor(() => expect(screen.queryAllByRole("tab").length).toBeGreaterThan(1));
  });
});

describe("the form that arrives", () => {
  const polite = (): string =>
    Array.from(document.querySelectorAll('[role=status], [aria-live="polite"]')).map((one) => one.textContent).join("");

  it("takes the focus and is said by that alone", async () => {
    mount(<AuthPanel />);
    await waitFor(() => expect(polite()).toBe("Loading the form"));
    caps.answer(200, whole);
    await screen.findByPlaceholderText("you@example.com");
    await wait(80);
    expect(polite()).toBe("");
  });

  it("is said once where it does not take the focus", async () => {
    mount(
      <>
        <input aria-label="search of the page" />
        <AuthPanel channelPriority={["oauth"]} />
      </>
    );
    screen.getByLabelText("search of the page").focus();
    caps.answer(200, whole);
    await waitFor(() => expect(polite()).toBe("The form is ready"));
    expect(document.activeElement).toBe(screen.getByLabelText("search of the page"));
  });
});
