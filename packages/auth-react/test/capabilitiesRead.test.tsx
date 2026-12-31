/**
 * How the capabilities are read, and what a form does when the answer is
 * incomplete, handed in, late, or does not come.
 */
import { StrictMode, useState } from "react";
import type { ReactElement } from "react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { setupServer } from "msw/node";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { I18nProvider, createI18n } from "@stapel/core";
import { AuthPanel, PasswordChangePanel } from "../src/default/index.js";
import { AuthProvider, authQueryKeys, createAuthRuntime, useCapabilitiesGate, useOtpChannel } from "../src/index.js";
import type { Capabilities as CapabilitiesDocument } from "../src/index.js";
import type { AuthApi } from "../src/api/authApi.js";
import { keepReading } from "../src/model/capabilities.js";
import { FormWait } from "../src/default/FormWait.js";
import { registerAuthI18n } from "../src/i18n/keys.js";
import { BASE, testUser } from "./helpers.js";
import { evenPauses } from "./clock.js";
import { document_, holdCapabilities, mount, serveTheRest, watchCells } from "./capabilitiesHarness.js";
import type { Capabilities } from "./capabilitiesHarness.js";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterAll(() => server.close());
let caps: Capabilities;
beforeEach(() => {
  evenPauses();
  serveTheRest(server);
  caps = holdCapabilities(server);
});
afterEach(() => {
  vi.useRealTimers();
  server.resetHandlers();
});

const given = document_() as CapabilitiesDocument;
const settle = (): Promise<void> => act(async () => new Promise((resolve) => setTimeout(resolve, 60)));
const email = (): HTMLInputElement => screen.getByPlaceholderText("you@example.com");
const cells = (): HTMLInputElement[] =>
  Array.from(document.querySelectorAll('input[autocomplete="one-time-code"]'));
async function askForCode(): Promise<void> {
  fireEvent.change(await screen.findByPlaceholderText("you@example.com"), { target: { value: "a@b.example" } });
  fireEvent.click(screen.getByRole("button", { name: "Send code" }));
  await waitFor(() => expect(cells().length).toBeGreaterThan(0));
}

describe("an answer without a field", () => {
  it.each([
    ["no lengths at all", null],
    ["no length of this channel", {}],
    ["a length no code can have", { email: 9 }],
  ])("%s: the documented six", async (_name, otp) => {
    caps.answer(200, document_(otp));
    mount(<AuthPanel />);
    await askForCode();
    expect(cells()).toHaveLength(6);
  });
});

describe("a document the host has", () => {
  it("draws the form in the first frame and is read again in the background", async () => {
    mount(<AuthPanel />, { capabilities: { initial: given } });
    expect(email()).toBeTruthy();
    expect(screen.queryByTestId("auth-form-wait")).toBeNull();
    await waitFor(() => expect(caps.reads()).toBe(1));
  });

  it("is not asked for while it is fresh", async () => {
    mount(<AuthPanel />, { capabilities: { initial: given, readAt: Date.now() } });
    await askForCode();
    expect(cells()).toHaveLength(4);
    expect(caps.reads()).toBe(0);
  });

  it("is in the HTML a server renders; without one the shape of the form is", async () => {
    const page = (capabilities?: { initial: CapabilitiesDocument }): string => {
      const i18n = createI18n({ locale: "en" });
      registerAuthI18n(i18n);
      return renderToString(
        <QueryClientProvider client={new QueryClient()}>
          <I18nProvider i18n={i18n}>
            <AuthProvider runtime={createAuthRuntime({ baseUrl: BASE, capabilities })}>
              <AuthPanel />
            </AuthProvider>
          </I18nProvider>
        </QueryClientProvider>
      );
    };
    expect(page({ initial: given })).toContain("you@example.com");
    const waiting = page();
    expect(waiting).toContain("auth-form-wait");
    expect(waiting).not.toContain("<input");
    await settle();
    expect(caps.reads()).toBe(0);
  });
});

describe("one request", () => {
  it("for two providers on one client, under StrictMode", async () => {
    caps.answer(200, document_());
    const client = new QueryClient();
    const i18n = createI18n({ locale: "en" });
    registerAuthI18n(i18n);
    const runtimes = [createAuthRuntime({ baseUrl: BASE }), createAuthRuntime({ baseUrl: BASE })];
    render(
      <StrictMode>
        <QueryClientProvider client={client}>
          <I18nProvider i18n={i18n}>
            {runtimes.map((runtime) => (
              <AuthProvider key={runtime === runtimes[0] ? "first" : "second"} runtime={runtime}>
                <AuthPanel />
              </AuthProvider>
            ))}
          </I18nProvider>
        </QueryClientProvider>
      </StrictMode>
    );
    expect(await screen.findAllByPlaceholderText("you@example.com")).toHaveLength(2);
    await settle();
    expect(caps.reads()).toBe(1);
  });

  it("whoever signs in or out, and none for a host that leaves it to the first widget", async () => {
    caps.answer(200, document_());
    const view = mount(<p />, { capabilities: { read: "demand" } });
    await settle();
    expect(caps.reads()).toBe(0);
    view.show(<AuthPanel />);
    await screen.findByPlaceholderText("you@example.com");
    await act(async () => {
      view.runtime.session.adopt({
        status: "LOGGED_IN",
        user: testUser(),
        tokens: { access: "a", refresh: "r" },
      } as never);
    });
    await settle();
    expect(caps.reads()).toBe(1);
  });

  it("a provider above any query client still renders", () => {
    render(
      <AuthProvider runtime={createAuthRuntime({ baseUrl: BASE })}>
        <p>Page</p>
      </AuthProvider>
    );
    expect(screen.getByText("Page")).toBeTruthy();
  });
});

describe("a later read, with the form on the screen", () => {
  it("that fails leaves the form, what was typed and the focus", async () => {
    caps.answer(200, document_());
    const view = mount(<AuthPanel />);
    await askForCode();
    act(() => cells()[0]?.focus());
    fireEvent.input(cells()[0] as HTMLInputElement, { target: { value: "7" } });
    const before = cells();
    caps.answer(503);
    await act(async () => view.client.invalidateQueries({ queryKey: authQueryKeys.capabilities() }));
    await waitFor(() => expect(caps.reads()).toBe(2));
    await settle();
    expect(cells()).toEqual(before);
    expect(cells()[0]?.value).toBe("7");
    expect(before).toContain(document.activeElement);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("with another length and other methods leaves the code and the tabs; the next code follows", async () => {
    caps.answer(200, document_());
    const view = mount(<AuthPanel />);
    await askForCode();
    act(() => cells()[0]?.focus());
    fireEvent.input(cells()[0] as HTMLInputElement, { target: { value: "7" } });
    const before = cells();
    const fewer = document_({ email: 6, phone: 6, totp: 6 }) as { login: object; methods: object[] };
    caps.answer(200, { ...fewer, login: { ...fewer.login, email: false }, methods: fewer.methods.slice(1) });
    await act(async () => view.client.invalidateQueries({ queryKey: authQueryKeys.capabilities() }));
    await waitFor(() => expect(caps.reads()).toBe(2));
    await settle();
    expect(cells()).toEqual(before);
    expect(cells()[0]?.value).toBe("7");
    expect(screen.getByRole("tab", { name: "Email" })).toBeTruthy();
  });

  it("nor does a host that clears its cache", async () => {
    caps.answer(200, document_());
    const view = mount(<AuthPanel />);
    await askForCode();
    const before = cells();
    act(() => view.client.clear());
    view.show(<AuthPanel />);
    await settle();
    expect(cells()).toEqual(before);
  });
});

/** A read the test counts and answers without a network, for a fake clock. */
function counted(): { read: ReturnType<typeof vi.fn<() => Promise<CapabilitiesDocument>>>; down: boolean } {
  const state = {
    down: true,
    read: vi.fn(async (): Promise<CapabilitiesDocument> => {
      if (state.down) throw new Error("down");
      return given;
    }),
  };
  return state;
}
const pass = (ms: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const visible = (state: "visible" | "hidden"): void => {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
  fireEvent(document, new Event("visibilitychange"));
};

describe("a read that fails", () => {
  it("is told, not guessed: no field, one alert, and the form as soon as there is an answer", async () => {
    caps.answer(500);
    mount(<AuthPanel />);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("The form did not load");
    expect(document.querySelector("input, form, [role=tab]")).toBeNull();
    const retry = screen.getByRole("button", { name: /Try again/ });
    retry.focus();
    caps.answer(200, document_());
    fireEvent.click(retry);
    await screen.findByPlaceholderText("you@example.com");
    // Not on `body`.
    expect(document.activeElement).toBe(email());
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("the focus goes into a form that does not take it by itself", async () => {
    caps.answer(500);
    function Page(): ReactElement {
      const gate = useCapabilitiesGate();
      return <main>{gate.state === "ready" ? <input aria-label="Name" /> : <FormWait gate={gate}>shape</FormWait>}</main>;
    }
    mount(<Page />);
    const retry = await screen.findByRole("button", { name: /Try again/ });
    retry.focus();
    caps.answer(200, document_());
    fireEvent.click(retry);
    const field = await screen.findByRole("textbox", { name: "Name" });
    await waitFor(() => expect(document.activeElement).toBe(field));
  });

  it("waiting is said once, and left out while the message is there", async () => {
    mount(<AuthPanel />);
    const said = await screen.findByRole("status");
    await waitFor(() => expect(said.textContent).toBe("Loading the form"));
    caps.answer(500);
    await screen.findByRole("alert");
    expect(screen.getByRole("status")).toBe(said);
    expect(said.textContent).toBe("");
  });

  it("404 is a failure like any other: every supported server has the endpoint", async () => {
    caps.answer(404);
    mount(<AuthPanel />);
    await screen.findByRole("alert");
    expect(document.querySelector("input")).toBeNull();
  });

  it("is repeated after 1, 2, 4… seconds, at most 60, and the message stays the same node", async () => {
    vi.useFakeTimers();
    const { read } = counted();
    mount(<AuthPanel />, { read });
    await pass(0);
    const alert = screen.getByRole("alert");
    let reads = 1;
    expect(read).toHaveBeenCalledTimes(reads);
    for (const seconds of [1, 2, 4, 8, 16, 32, 60, 60]) {
      await pass(seconds * 1000 - 10);
      expect(read).toHaveBeenCalledTimes(reads);
      await pass(10);
      reads += 1;
      expect(read).toHaveBeenCalledTimes(reads);
      expect(screen.getByRole("alert")).toBe(alert);
    }
  });

  it("is repeated only while a form is there", async () => {
    vi.useFakeTimers();
    const { read } = counted();
    const view = mount(<p />, { read });
    await pass(120_000);
    expect(read).toHaveBeenCalledTimes(1);
    view.show(<AuthPanel />);
    await pass(0);
    expect(read).toHaveBeenCalledTimes(2);
    view.show(<p />);
    await pass(120_000);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("at once when the network returns or the tab is looked at, never in a hidden tab", async () => {
    vi.useFakeTimers();
    const state = counted();
    mount(<AuthPanel />, { read: state.read });
    await pass(0);
    fireEvent(window, new Event("online"));
    await pass(0);
    expect(state.read).toHaveBeenCalledTimes(2);
    visible("hidden");
    await pass(300_000);
    expect(state.read).toHaveBeenCalledTimes(2);
    state.down = false;
    visible("visible");
    await pass(0);
    expect(state.read).toHaveBeenCalledTimes(3);
    expect(email()).toBeTruthy();
    vi.restoreAllMocks();
  });

  it("counts as failed after 15 seconds without an answer, and takes the answer when it comes", async () => {
    vi.useFakeTimers();
    let answer: (document: CapabilitiesDocument) => void = () => {};
    mount(<AuthPanel />, { read: () => new Promise((resolve) => (answer = resolve)) });
    await pass(14_900);
    expect(screen.queryByRole("alert")).toBeNull();
    await pass(200);
    expect(screen.getByRole("alert")).toBeTruthy();
    answer(given);
    await pass(0);
    expect(email()).toBeTruthy();
  });
});

describe("Try again over a read that hangs", () => {
  interface Sent {
    readonly signal: AbortSignal | undefined;
    answer(document: CapabilitiesDocument): void;
    fail(): void;
  }
  /** The first read fails at once, and its repeat a second later gets no answer. */
  async function hung(): Promise<Sent[]> {
    vi.useFakeTimers();
    const sent: Sent[] = [];
    const read = (options?: { readonly signal?: AbortSignal }): Promise<CapabilitiesDocument> =>
      new Promise((resolve, reject) => {
        sent.push({ signal: options?.signal, answer: resolve, fail: () => reject(new TypeError("Failed to fetch")) });
      });
    mount(<AuthPanel />, { read });
    await pass(0);
    sent[0]?.fail();
    await pass(1_500);
    expect(sent).toHaveLength(2);
    return sent;
  }
  const button = (): HTMLElement => screen.getByRole("button", { name: /Try again/ });
  const press = async (): Promise<void> => {
    fireEvent.click(button());
    await pass(0);
  };

  it("ends it and sends one more; the button says so at once, and more presses send nothing", async () => {
    const sent = await hung();
    fireEvent.click(button());
    expect(button().getAttribute("aria-busy")).toBe("true");
    expect(screen.getAllByRole("status").some((status) => status.textContent !== "")).toBe(true);
    await pass(0);
    expect(sent).toHaveLength(3);
    expect(sent.map(({ signal }) => signal?.aborted)).toEqual([false, true, false]);
    for (let presses = 0; presses < 5; presses += 1) await press();
    expect(sent).toHaveLength(3);
    sent[2]?.answer(given);
    await pass(0);
    expect(email()).toBeTruthy();
  });

  it("the late answer of the ended one is dropped", async () => {
    const sent = await hung();
    await press();
    sent[1]?.answer(given);
    await pass(0);
    expect(screen.queryByPlaceholderText("you@example.com")).toBeNull();
    sent[2]?.answer(given);
    await pass(0);
    expect(email()).toBeTruthy();
  });

  it("the new one has its own 15 seconds, and is repeated by itself after its pause", async () => {
    const sent = await hung();
    await pass(10_000);
    await press();
    await pass(14_900);
    expect(button().getAttribute("aria-busy")).toBe("true");
    await pass(200);
    expect(button().getAttribute("aria-busy")).toBe("false");
    expect(sent).toHaveLength(3);
    // Until it is 45 s old, and its pause of 2 s.
    await pass(31_800);
    expect(sent).toHaveLength(3);
    await pass(200);
    expect(sent).toHaveLength(4);
  });

  it("one that counts as failed and is still out is ended too", async () => {
    const sent = await hung();
    await pass(15_100);
    expect(sent).toHaveLength(2);
    await press();
    expect(sent.map(({ signal }) => signal?.aborted)).toEqual([false, true, false]);
  });

  it("so does the repeat by itself: one request on the wire, and its late answer counts until then", async () => {
    const sent = await hung();
    const open = (): number => sent.slice(1).filter(({ signal }) => signal?.aborted !== true).length;
    const at: number[] = [];
    for (let waited = 500; waited <= 120_000; waited += 500) {
      const before = sent.length;
      await pass(500);
      expect(open()).toBe(1);
      if (sent.length > before) at.push(waited);
    }
    // Each 45 s after the one before it, and the pauses of 2 and 4 s.
    expect(at).toEqual([46_500, 95_500]);
    // Failed by its 15 s, and not 45 s old.
    sent.at(-1)?.answer(given);
    await pass(0);
    expect(email()).toBeTruthy();
  });

  it("the network returning and a look at the tab do not end it before its 45 s, and do end the pause after them", async () => {
    const sent = await hung();
    await pass(18_500);
    fireEvent(window, new Event("online"));
    fireEvent(document, new Event("visibilitychange"));
    await pass(25_900);
    expect(sent).toHaveLength(2);
    await pass(200);
    expect(sent).toHaveLength(3);
  });

  it("refused after its 15 s: repeated after the pause alone", async () => {
    const sent = await hung();
    await pass(18_500);
    sent[1]?.fail();
    await pass(1_900);
    expect(sent).toHaveLength(2);
    await pass(200);
    expect(sent).toHaveLength(3);
  });
});

describe("a slow server", () => {
  /** Each read is answered after `ms`, unless it is ended. */
  function slow(ms: number): { read: (options?: { readonly signal?: AbortSignal }) => Promise<CapabilitiesDocument>; sent: () => number } {
    let sent = 0;
    return {
      sent: () => sent,
      read: (options) =>
        new Promise((resolve, reject) => {
          sent += 1;
          const timer = setTimeout(() => resolve(given), ms);
          options?.signal?.addEventListener("abort", () => {
            clearTimeout(timer);
            reject(new Error("ended"));
          });
        }),
    };
  }

  it.each([16_500, 20_000, 25_000])("that answers after %i ms: the form is there at that moment, by one request", async (ms) => {
    vi.useFakeTimers();
    const { read, sent } = slow(ms);
    mount(<AuthPanel />, { read });
    await pass(ms - 100);
    expect(screen.getByRole("alert")).toBeTruthy();
    await pass(100);
    // The page draws it.
    await pass(1);
    expect(email()).toBeTruthy();
    await pass(120_000);
    expect(sent()).toBe(1);
  });

  it("a press after 20 s sends at once", async () => {
    vi.useFakeTimers();
    const { read, sent } = slow(25_000);
    mount(<AuthPanel />, { read });
    await pass(20_000);
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await pass(0);
    expect(sent()).toBe(2);
    await pass(24_900);
    expect(screen.queryByPlaceholderText("you@example.com")).toBeNull();
    await pass(100);
    // The page draws it.
    await pass(1);
    expect(email()).toBeTruthy();
  });

  it("its late answer replaces the document of somebody else", async () => {
    vi.useFakeTimers();
    const { read, sent } = slow(20_000);
    const client = new QueryClient();
    const api = { capabilities: read } as unknown as AuthApi;
    client.setQueryData(authQueryKeys.capabilities(), { ...given, methods: given.methods?.slice(0, 1) });
    const stop = keepReading(client, { api }, true);
    await pass(20_000);
    expect(client.getQueryData(authQueryKeys.capabilities())).toEqual(given);
    await pass(120_000);
    expect(sent()).toBe(1);
    stop();
  });
});

describe("code cells that wait", () => {
  it("do not take the focus from the field a person is in", async () => {
    // The settings card opens after a failed read; the length is still unknown.
    caps.answer(500);
    mount(<PasswordChangePanel />, { signedInAs: testUser() });
    fireEvent.click(await screen.findByRole("button", { name: "Send code" }));
    await screen.findByText(/The form did not load/);
    expect(cells()).toHaveLength(0);
    const password = document.querySelector<HTMLInputElement>("input[type=password]") as HTMLInputElement;
    password.focus();
    caps.answer(200, document_());
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await waitFor(() => expect(cells()).toHaveLength(4));
    expect(document.activeElement).toBe(password);
  });
});

describe("a page of its own", () => {
  it("is told `undefined`, then the number, and never submits before", async () => {
    const seen = watchCells();
    function Page(): ReactElement {
      const [channel] = useState<"email">("email");
      const info = useOtpChannel(channel);
      return <p>{`${String(info.codeLength)} ${String(info.loading)}`}</p>;
    }
    mount(<Page />);
    expect(screen.getByText("undefined true")).toBeTruthy();
    await act(async () => caps.answer(200, document_()));
    await screen.findByText("4 false");
    seen.stop();
  });
});
