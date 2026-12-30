/**
 * The delayed contact change request: a code goes to the new value, then the
 * value and the code are submitted together. Driven through the default skin
 * over a mocked wire; whether the form may be shown at all is covered by
 * `delayedContactChange.test.tsx`.
 */
import { StrictMode } from "react";
import type { ReactElement } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { I18nProvider, createI18n } from "@stapel/core";
import { AuthProvider, createAuthRuntime, registerAuthI18n } from "../../src/index.js";
import { AuthenticatorChangePanel } from "../../src/default/security/AuthenticatorChangePanel.js";
import { BASE, capabilitiesDoc, testUser } from "../helpers.js";
import { holdClock, pass, turn, until } from "../clock.js";
import { cellNow, cellsNow } from "../codeCells.js";
import { enterValue, selectAll, typeText } from "../typing.js";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  server.resetHandlers();
});
afterAll(() => server.close());

const UNAVAILABLE = "This option is not available right now.";
const CHANNELS = ["email", "phone"] as const;
type Channel = (typeof CHANNELS)[number];
const VALUE = { email: "new@example.com", phone: "+442079460000" } as const;
/** The same as the field writes it. */
const SHOWN = { ...VALUE, phone: "+44 20 7946 0000" } as const;
/** Different on purpose: the field must follow its own channel. */
const LENGTH = { email: 5, phone: 4 } as const;
const code = (channel: Channel): string => "12345".slice(0, LENGTH[channel]);

type Answer = () => Response | Promise<Response>;

function refuse(status: number, key: string, params: Record<string, unknown> = {}): Answer {
  return () =>
    HttpResponse.json({ localizable_error: key, error: "", params } as object, { status });
}

function wait(seconds: number): Record<string, unknown> {
  return { retry_after: seconds, retry_after_minutes: 1, retry_after_display: `${seconds} s` };
}

const ok: Answer = () => HttpResponse.json({ message: "sent" });

interface Wire {
  readonly sends: unknown[];
  readonly submits: unknown[];
  /** Capabilities reads that fail before the next good one. */
  capsFailures: number;
  axis: boolean;
  door: boolean;
  /** Answers in order; the last one repeats. */
  send: Answer[];
  submit: Answer[];
  pending: boolean;
}

function serve(channel: Channel, cooldown = 0): Wire {
  const wire: Wire = {
    sends: [],
    submits: [],
    capsFailures: 0,
    axis: true,
    door: true,
    send: [ok],
    submit: [],
    pending: false,
  };
  const created: Answer = () => {
    wire.pending = true;
    return HttpResponse.json(
      {
        status: "PENDING",
        change_request_id: "req_1",
        new_value_masked: "n***",
        scheduled_at: "2026-08-01T00:00:00Z",
        can_cancel_until: "2026-08-01T00:00:00Z",
      },
      { status: 201 }
    );
  };
  const next = (answers: Answer[], fallback: Answer): Answer =>
    (answers.length > 1 ? answers.shift() : answers[0]) ?? fallback;
  server.use(
    http.get(`${BASE}/capabilities/`, () => {
      if (wire.capsFailures > 0) {
        wire.capsFailures -= 1;
        return refuse(503, "error.503.unavailable")();
      }
      return HttpResponse.json({
        ...(capabilitiesDoc({
          passkey: false,
          sso: false,
          email: wire.door,
          phone: wire.door,
          delayedContactChange: wire.axis,
        }) as object),
        otp: {
          email_code_length: LENGTH.email,
          phone_code_length: LENGTH.phone,
          totp_code_length: 6,
          ttl_seconds: 300,
          resend_cooldown_seconds: cooldown,
        },
      });
    }),
    http.get(`${BASE}/me/`, () =>
      HttpResponse.json(testUser({ email: "ada@example.com", phone: "+442079460958" }))
    ),
    http.get(`${BASE}/${channel}/change/delayed/status/`, () =>
      HttpResponse.json(
        wire.pending
          ? {
              has_pending_change: true,
              change_request_id: "req_1",
              type: channel,
              new_value_masked: "n***",
              scheduled_at: "2026-08-01T00:00:00Z",
              days_remaining: 14,
            }
          : { has_pending_change: false }
      )
    ),
    http.post(`${BASE}/${channel}/change/instant/request-old/`, () =>
      HttpResponse.json({ message: "sent", target: "a***" })
    ),
    http.post(`${BASE}/${channel}/change/delayed/request-new/`, async ({ request }) => {
      wire.sends.push(await request.json());
      return next(wire.send, ok)();
    }),
    http.post(`${BASE}/${channel}/change/delayed/initiate/`, async ({ request }) => {
      wire.submits.push(await request.json());
      return next(wire.submit, created)();
    })
  );
  return wire;
}

function mount(channel: Channel, strict = false): QueryClient {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const i18n = createI18n({ locale: "en" });
  registerAuthI18n(i18n);
  const tree: ReactElement = (
    <QueryClientProvider client={client}>
      <I18nProvider i18n={i18n}>
        <AuthProvider runtime={createAuthRuntime({ baseUrl: BASE })}>
          <AuthenticatorChangePanel channel={channel} />
        </AuthProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
  render(strict ? <StrictMode>{tree}</StrictMode> : tree);
  return client;
}

async function settle(ms = 100): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

const sendButton = (channel: Channel): HTMLElement =>
  screen.getByRole("button", { name: `Send code to new ${channel}` });
const resendButton = (): HTMLElement => screen.getByRole("button", { name: "Resend code" });
const valueField = (channel: Channel): HTMLInputElement =>
  screen.getByLabelText<HTMLInputElement>(`New ${channel}`);
const cell = (n: number): HTMLInputElement => cellNow(n - 1);
const blocked = (button: HTMLElement): boolean => button.getAttribute("aria-disabled") === "true";

async function openForm(channel: Channel): Promise<void> {
  fireEvent.click(await until(() => screen.getByRole("button", { name: `Change ${channel}` })));
  fireEvent.click(await until(() => screen.getByRole("button", { name: `No access to your old ${channel}?` })));
  await until(() => screen.getByLabelText(`New ${channel}`));
}

async function sendCode(channel: Channel): Promise<void> {
  await openForm(channel);
  enterValue(valueField(channel), VALUE[channel]);
  fireEvent.click(sendButton(channel));
}

async function toCodeStep(channel: Channel): Promise<void> {
  await sendCode(channel);
  await until(() => screen.getByText(`Enter the code sent to ${VALUE[channel]}`));
}

function enter(digits: string): void {
  // As a browser does on focus.
  selectAll(cell(1));
  typeText(cell(1), digits);
}

/** On the value step with the typed value kept. */
async function expectValueStep(channel: Channel, message: string | RegExp): Promise<void> {
  await until(() => screen.getByText(message));
  expect(valueField(channel).value).toBe(SHOWN[channel]);
  expect(cellsNow()).toEqual([]);
}

/** On the code step, the field empty again. */
async function expectCodeStep(message: string | RegExp): Promise<void> {
  await until(() => screen.getByText(message));
  expect(cell(1).value).toBe("");
  expect(screen.queryByRole("button", { name: /^Send code to new/ })).toBeNull();
}

describe.each(CHANNELS)("the delayed %s change request", (channel) => {
  const body = { [channel]: VALUE[channel] };
  const full = { ...body, code: code(channel) };

  it.each([false, true])("sends one code, submits once, shows it pending (strict: %s)", async (strict) => {
    const wire = serve(channel);
    mount(channel, strict);
    await toCodeStep(channel);
    expect(wire.sends).toEqual([body]);
    expect(wire.submits).toEqual([]);
    enter(code(channel));
    await screen.findByText(/Changing to n\*\*\*/);
    await settle();
    expect(wire.sends).toEqual([body]);
    expect(wire.submits).toEqual([full]);
    expect(cellsNow()).toEqual([]);
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDefined();
  });

  it("takes the code length of its own channel", async () => {
    serve(channel);
    mount(channel);
    await toCodeStep(channel);
    expect(cellsNow().length).toBe(LENGTH[channel]);
  });

  it("a double click sends one code", async () => {
    const wire = serve(channel);
    mount(channel);
    await openForm(channel);
    enterValue(valueField(channel), VALUE[channel]);
    const button = sendButton(channel);
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => cellNow(0));
    await settle();
    expect(wire.sends.length).toBe(1);
  });

  it("a wrong code stays on the code step with the attempts left; the next one goes through", async () => {
    const wire = serve(channel);
    wire.submit = [
      refuse(400, "error.400.invalid_code", { attempts_remaining: 3 }),
      refuse(400, "error.400.invalid_code"),
    ];
    mount(channel);
    await toCodeStep(channel);
    enter(code(channel));
    await expectCodeStep("That code is incorrect. 3 attempts left.");
    enter(code(channel));
    await expectCodeStep("That code is incorrect.");
    wire.submit = [];
    enter(code(channel));
    await screen.findByText(/Changing to n\*\*\*/);
    expect(wire.submits).toEqual([full, full, full]);
    expect(wire.sends.length).toBe(1);
  });

  it("a missing-code answer is a code-step error", async () => {
    const wire = serve(channel);
    wire.submit = [refuse(400, "error.400.new_value_proof_required")];
    mount(channel);
    await toCodeStep(channel);
    enter(code(channel));
    await expectCodeStep("Enter the code we sent you.");
    expect(cell(1).disabled).toBe(false);
  });

  it("an expired code takes no more input until a new one is sent", async () => {
    const wire = serve(channel);
    wire.submit = [refuse(400, "error.400.code_expired")];
    mount(channel);
    await toCodeStep(channel);
    enter(code(channel));
    await expectCodeStep("That code has expired. Request a new one.");
    expect(cell(1).disabled).toBe(true);
    wire.submit = [];
    fireEvent.click(resendButton());
    await waitFor(() => expect(cell(1).disabled).toBe(false));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(wire.sends).toEqual([body, body]);
    enter(code(channel));
    await screen.findByText(/Changing to n\*\*\*/);
  });

  it("a resend drops the digits typed for the earlier code", async () => {
    serve(channel);
    mount(channel);
    await toCodeStep(channel);
    typeText(cell(1), "9");
    expect(cell(1).value).toBe("9");
    fireEvent.click(resendButton());
    await waitFor(() => expect(cell(1).value).toBe(""));
  });

  it("a taken value goes back to the value step, also after the code was spent", async () => {
    const wire = serve(channel);
    wire.send = [refuse(409, "error.400.not_available"), ok];
    wire.submit = [refuse(409, "error.400.not_available")];
    mount(channel);
    await sendCode(channel);
    await expectValueStep(channel, /already registered or reserved/);
    fireEvent.click(sendButton(channel));
    await waitFor(() => cellNow(0));
    enter(code(channel));
    await expectValueStep(channel, /already registered or reserved/);
    // The spent code is not reused: going on means a new send.
    wire.submit = [];
    fireEvent.click(sendButton(channel));
    await waitFor(() => cellNow(0));
    expect(cell(1).value).toBe("");
    expect(wire.sends.length).toBe(3);
    expect(wire.submits.length).toBe(1);
  });

  it.each([
    [400, "error.400.no_current_value"],
    [400, "error.400.invalid_phone_format"],
    [400, "error.400.invalid_phone"],
    [500, "error.500.send_failed"],
    [503, "error.503.verification_unavailable"],
  ])("a %i %s to the send keeps the value and may be repeated", async (status, key) => {
    const wire = serve(channel);
    wire.send = [refuse(status, key), ok];
    mount(channel);
    await sendCode(channel);
    await screen.findByRole("alert");
    expect(valueField(channel).value).toBe(SHOWN[channel]);
    expect(blocked(sendButton(channel))).toBe(false);
    fireEvent.click(sendButton(channel));
    await waitFor(() => cellNow(0));
    expect(wire.sends).toEqual([body, body]);
  });

  it.each([
    [500, "error.500.send_failed"],
    [503, "error.503.verification_unavailable"],
  ])("a %i %s to the submit keeps the code step and may be repeated", async (status, key) => {
    const wire = serve(channel);
    wire.submit = [refuse(status, key)];
    mount(channel);
    await toCodeStep(channel);
    enter(code(channel));
    await screen.findByRole("alert");
    expect(cell(1).disabled).toBe(false);
    wire.submit = [];
    enter(code(channel));
    await screen.findByText(/Changing to n\*\*\*/);
    expect(wire.submits).toEqual([full, full]);
  });

  it("a request created by a submit whose answer was lost is shown pending", async () => {
    const wire = serve(channel);
    wire.submit = [
      () => {
        wire.pending = true;
        return HttpResponse.error();
      },
    ];
    mount(channel);
    await toCodeStep(channel);
    enter(code(channel));
    await screen.findByText(/Changing to n\*\*\*/);
    expect(cellsNow()).toEqual([]);
    expect(wire.submits.length).toBe(1);
  });

  it.each([
    [422, "error.422.blocked"],
    [429, "error.429.rate_limit"],
  ])("a %i to the first send holds it for retry_after", async (status, key) => {
    holdClock();
    const wire = serve(channel);
    wire.send = [refuse(status, key, wait(2)), ok];
    mount(channel);
    await sendCode(channel);
    await until(() => screen.getByRole("alert"));
    expect(valueField(channel).value).toBe(SHOWN[channel]);
    expect(blocked(sendButton(channel))).toBe(true);
    expect(screen.getByText(/You can send a code in 2s/)).toBeDefined();
    expect(screen.queryByText(/Resend in/)).toBeNull();
    fireEvent.click(sendButton(channel));
    fireEvent.submit(valueField(channel).closest("form") as HTMLFormElement);
    await turn();
    await pass(1_000);
    await pass(990);
    expect(blocked(sendButton(channel))).toBe(true);
    expect(wire.sends.length).toBe(1);
    await pass(10);
    expect(blocked(sendButton(channel))).toBe(false);
    fireEvent.click(sendButton(channel));
    await until(() => cellNow(0));
    expect(wire.sends.length).toBe(2);
  });

  it("the resend waits the capabilities' pause, which a wrong code does not restart", async () => {
    holdClock();
    const wire = serve(channel, 2);
    wire.submit = [refuse(400, "error.400.invalid_code")];
    mount(channel);
    await toCodeStep(channel);
    expect(blocked(resendButton())).toBe(true);
    expect(screen.getByText("Resend in 2s")).toBeDefined();
    fireEvent.click(resendButton());
    await turn();
    await pass(1_000);
    expect(screen.getByText("Resend in 1s")).toBeDefined();
    enter(code(channel));
    await until(() => screen.getByText("That code is incorrect."));
    expect(screen.getByText("Resend in 1s")).toBeDefined();
    await pass(990);
    expect(blocked(resendButton())).toBe(true);
    await pass(10);
    expect(blocked(resendButton())).toBe(false);
    expect(wire.sends.length).toBe(1);
    fireEvent.click(resendButton());
    await until(() => screen.getByText("Resend in 2s"));
    expect(wire.sends.length).toBe(2);
  });

  it("a 429 to a resend waits retry_after and leaves the earlier code usable", async () => {
    holdClock();
    const wire = serve(channel);
    wire.send = [ok, refuse(429, "error.429.rate_limit", wait(90))];
    mount(channel);
    await toCodeStep(channel);
    fireEvent.click(resendButton());
    await until(() => screen.getByText("Please wait before requesting another code."));
    expect(screen.getByText("Resend in 90s")).toBeDefined();
    await pass(1_000);
    expect(screen.getByText("Resend in 89s")).toBeDefined();
    expect(blocked(resendButton())).toBe(true);
    enter(code(channel));
    await until(() => screen.getByText(/Changing to n\*\*\*/));
    expect(wire.submits).toEqual([full]);
  });

  it("a 422 to the submit holds both the code and the resend", async () => {
    holdClock();
    const wire = serve(channel);
    wire.submit = [refuse(422, "error.422.blocked", wait(2))];
    mount(channel);
    await toCodeStep(channel);
    enter(code(channel));
    await expectCodeStep("Too many attempts. Try again in 1 min.");
    expect(blocked(resendButton())).toBe(true);
    expect(cell(1).disabled).toBe(true);
    await pass(1_000);
    await pass(990);
    expect(blocked(resendButton())).toBe(true);
    await pass(10);
    expect(blocked(resendButton())).toBe(false);
    // The code is gone with its attempts: only a new one opens the field.
    expect(cell(1).disabled).toBe(true);
    fireEvent.click(resendButton());
    await until(() => expect(cell(1).disabled).toBe(false));
  });

  it("a 429 to the submit holds the code for retry_after, then takes it again", async () => {
    holdClock();
    const wire = serve(channel);
    wire.submit = [refuse(429, "error.429.rate_limit", wait(1))];
    mount(channel);
    await toCodeStep(channel);
    enter(code(channel));
    await expectCodeStep("Please wait before requesting another code.");
    expect(cell(1).disabled).toBe(true);
    await pass(990);
    expect(cell(1).disabled).toBe(true);
    await pass(10);
    expect(cell(1).disabled).toBe(false);
    wire.submit = [];
    enter(code(channel));
    await until(() => screen.getByText(/Changing to n\*\*\*/));
  });

  it("another value starts over: no wait after a plain send, a refusal's wait kept", async () => {
    holdClock();
    const wire = serve(channel, 60);
    mount(channel);
    await toCodeStep(channel);
    fireEvent.click(screen.getByRole("button", { name: `Use a different ${channel}` }));
    expect(valueField(channel).value).toBe(SHOWN[channel]);
    expect(blocked(sendButton(channel))).toBe(false);
    wire.submit = [refuse(422, "error.422.blocked", wait(90))];
    fireEvent.click(sendButton(channel));
    await until(() => cellNow(0));
    enter(code(channel));
    await until(() => screen.getByText("Resend in 90s"));
    fireEvent.click(screen.getByRole("button", { name: `Use a different ${channel}` }));
    expect(blocked(sendButton(channel))).toBe(true);
    expect(wire.sends.length).toBe(2);
  });

  it("the axis going off on the code step closes the form", async () => {
    const wire = serve(channel);
    const client = mount(channel);
    await toCodeStep(channel);
    wire.axis = false;
    await act(async () => {
      await client.invalidateQueries({ queryKey: ["auth", "capabilities"] });
    });
    await waitFor(() => expect(cellsNow()).toEqual([]));
    expect(screen.queryByLabelText(`New ${channel}`)).toBeNull();
    expect(wire.submits).toEqual([]);
  });

  async function reread(client: QueryClient): Promise<void> {
    await act(async () => {
      await client.invalidateQueries({ queryKey: ["auth", "capabilities"] });
    });
  }

  it("a failed capabilities re-read keeps the code step, and the code goes through", async () => {
    const wire = serve(channel);
    const client = mount(channel);
    await toCodeStep(channel);
    typeText(cell(1), "9");
    wire.capsFailures = 1;
    await reread(client);
    await settle();
    expect(cell(1).value).toBe("9");
    await reread(client);
    expect(cell(1).value).toBe("9");
    enter(code(channel));
    await screen.findByText(/Changing to n\*\*\*/);
    expect(wire.submits).toEqual([full]);
  });

  it("an off answer after a failed re-read still closes the code step", async () => {
    const wire = serve(channel);
    const client = mount(channel);
    await toCodeStep(channel);
    wire.capsFailures = 1;
    await reread(client);
    expect(cell(1)).toBeDefined();
    wire.axis = false;
    // Nothing is asked in the pause after a failed read.
    await act(async () => new Promise((resolve) => setTimeout(resolve, 1_000)));
    await reread(client);
    await waitFor(() => expect(cellsNow()).toEqual([]));
  });

  it("a failed re-read leaves the value step as it is", async () => {
    const wire = serve(channel);
    const client = mount(channel);
    await openForm(channel);
    wire.capsFailures = 1;
    await reread(client);
    await waitFor(() => expect(wire.capsFailures).toBe(0));
    expect(screen.getByLabelText(`New ${channel}`)).toBeDefined();
  });

  it.each([
    ["a disabled answer", false],
    ["a success", true],
  ])("%s that arrives after the form is gone leaves the instant change alone", async (_name, made) => {
    const wire = serve(channel);
    let release: () => void = () => undefined;
    wire.submit = [
      async () => {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        wire.pending = made;
        return made ? ok() : refuse(404, "error.404.not_found")();
      },
    ];
    const client = mount(channel);
    await toCodeStep(channel);
    enter(code(channel));
    await waitFor(() => expect(wire.submits.length).toBe(1));
    wire.axis = false;
    await reread(client);
    fireEvent.click(await screen.findByRole("button", { name: "Send code" }));
    await screen.findByText("Enter the code sent to a***");
    release();
    await screen.findByText(made ? /A change to n\*\*\* was requested/ : UNAVAILABLE);
    await settle();
    expect(screen.getByText("Enter the code sent to a***")).toBeDefined();
  });

  it("the code field says what it asks for, where the code went and what was wrong", async () => {
    const wire = serve(channel);
    wire.submit = [refuse(400, "error.400.invalid_code")];
    mount(channel);
    await toCodeStep(channel);
    const group = screen.getByRole("group", { name: "Enter the code we sent you" });
    expect(within(group).getAllByRole("textbox").length).toBe(LENGTH[channel]);
    const descriptions = (): string[] =>
      cellsNow().map((input) =>
        (input.getAttribute("aria-describedby") ?? "")
          .split(" ")
          .map((id) => document.getElementById(id)?.textContent)
          .join(" ")
      );
    const invalid = (): (string | null)[] => cellsNow().map((input) => input.getAttribute("aria-invalid"));
    const each = <T,>(value: T): T[] => Array.from({ length: LENGTH[channel] }, () => value);
    expect(descriptions()).toEqual(each(`Enter the code sent to ${VALUE[channel]}`));
    expect(invalid()).toEqual(each(null));
    enter(code(channel));
    await screen.findByText("That code is incorrect.");
    expect(invalid()).toEqual(each("true"));
    expect(descriptions()).toEqual(
      each(`Enter the code sent to ${VALUE[channel]} That code is incorrect.`)
    );
  });

  it.each(["", "   "])("an empty value (%j) is not sent", async (value) => {
    const wire = serve(channel);
    mount(channel);
    await openForm(channel);
    enterValue(valueField(channel), value);
    fireEvent.click(sendButton(channel));
    await screen.findByText(channel === "email" ? "Enter the new email." : "Enter the full phone number.");
    expect(wire.sends).toEqual([]);
  });

  it("a closed channel door means no call to either endpoint", async () => {
    const wire = serve(channel);
    wire.door = false;
    mount(channel);
    await settle(200);
    expect(screen.queryByRole("button")).toBeNull();
    expect(wire.sends.length + wire.submits.length).toBe(0);
  });
});
