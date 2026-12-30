/** `code_length` in the answer to a request for a code, in every flow that asks for one. */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setupServer } from "msw/node";
import { http, HttpResponse } from "msw";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AuthPanel, AuthenticatorChangePanel, PasswordChangePanel } from "../src/default/index.js";
import { ContactCodeStep } from "../src/default/ContactCodeForms.js";
import { useContactConfirm } from "../src/headless/useContactConfirm.js";
import { asCodeLength, sentCode } from "../src/flows/codeLength.js";
import { createDelayedContactChangeFlow } from "../src/flows/delayedContactChangeFlow.js";
import { createPasswordResetFlow } from "../src/flows/passwordResetFlow.js";
import { createOtpFlow } from "../src/flows/otpFlow.js";
import { useOtpCodeEntry } from "../src/index.js";
import type { Capabilities, OtpCodeEntry } from "../src/index.js";
import { BASE, testUser } from "./helpers.js";
import { document_, holdCapabilities, mount, serveTheRest } from "./capabilitiesHarness.js";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterAll(() => server.close());
const USER = testUser({ phone: "+15550001122", is_phone_verified: true });
beforeEach(() => {
  serveTheRest(server, USER);
  holdCapabilities(server).answer(200, document_({ email: 6, phone: 6, totp: 6 }));
});
afterEach(() => server.resetHandlers());

/** Every request for a code answers with the next of `lengths`, the last one again and again. */
function send(...lengths: unknown[]): void {
  const answer = (): Response => {
    const code_length = lengths.length > 1 ? lengths.shift() : lengths[0];
    return HttpResponse.json({
      message: "sent",
      target: "a***@b.example",
      resend_cooldown_seconds: 0,
      ...(code_length !== undefined && { code_length }),
    });
  };
  server.use(
    http.post(`${BASE}/:channel/request/`, answer),
    http.post(`${BASE}/password/change/otp/request/`, answer),
    http.post(`${BASE}/:channel/change/instant/request-old/`, answer),
    http.post(`${BASE}/:channel/change/instant/request-new/`, answer),
    http.post(`${BASE}/:channel/change/instant/verify-old/`, () => HttpResponse.json({ change_token: "t" }))
  );
}
const cells = (): HTMLInputElement[] =>
  Array.from(document.querySelectorAll('input[autocomplete="one-time-code"]'));
const cellsBecome = (length: number): Promise<void> => waitFor(() => expect(cells()).toHaveLength(length));
const press = async (name: string | RegExp): Promise<void> => {
  fireEvent.click(await screen.findByRole("button", { name }));
};
async function signIn(variant: "login" | "register" = "login"): Promise<void> {
  mount(<AuthPanel variant={variant} />);
  fireEvent.change(await screen.findByPlaceholderText("you@example.com"), { target: { value: "a@b.example" } });
  await press("Send code");
}
const type = (code: string): void => {
  const first = cells()[0] as HTMLInputElement;
  fireEvent.input(first, { target: { value: code } });
};

describe("the length the code was sent with", () => {
  it.each(["login", "register"] as const)("wins over the capabilities: %s", async (variant) => {
    send(4);
    await signIn(variant);
    await cellsBecome(4);
  });

  it.each([
    ["absent", undefined],
    ["0", 0],
    ["9", 9],
    ["4.5", 4.5],
    ['"4"', "4"],
    ["null", null],
  ])("%s: the capabilities say it", async (_name, value) => {
    send(value);
    await signIn();
    await cellsBecome(6);
  });

  it("password change", async () => {
    send(4);
    mount(<PasswordChangePanel />, { signedInAs: USER });
    await press("Send code");
    await cellsBecome(4);
  });

  it("contact change, each of its two codes", async () => {
    send(4, 5);
    mount(<AuthenticatorChangePanel channel="email" />, { signedInAs: USER });
    await press("Change email");
    await press("Send code");
    await cellsBecome(4);
    type("1234");
    await press("Confirm");
    fireEvent.change(await screen.findByLabelText(/New email/i), { target: { value: "n@b.example" } });
    fireEvent.submit(document.querySelector("form") as HTMLFormElement);
    await cellsBecome(5);
  });

  it("password reset carries it through every state", async () => {
    const states: unknown[] = [];
    const flow = createPasswordResetFlow({
      api: {
        passwordResetRequest: async () => ({ message: "", target: "t", code_length: 4 }),
        passwordResetVerify: async () => {
          throw new Error("no");
        },
      } as never,
    });
    flow.machine.subscribe(() => states.push(flow.machine.getState()));
    await flow.request("email", "a@b.example");
    await flow.submit("1111", "new password");
    expect(states.slice(1)).toMatchObject([
      { step: "codeSent", codeLength: 4 },
      { step: "verifying", codeLength: 4 },
      { step: "codeError", codeLength: 4 },
    ]);
  });
});

describe("a code that was refused", () => {
  it("leaves as many cells as it was sent with", async () => {
    send(4);
    let tried = 0;
    server.use(
      http.post(`${BASE}/email/verify/`, () => {
        tried += 1;
        return HttpResponse.json({ localizable_error: "error.400.invalid_code", error: "Wrong.", params: {} }, { status: 400 });
      })
    );
    await signIn();
    await cellsBecome(4);
    type("1234");
    await waitFor(() => expect(tried).toBe(1));
    await screen.findByRole("alert");
    expect(cells()).toHaveLength(4);
    type("4321");
    await waitFor(() => expect(tried).toBe(2));
  });

  it("sign-in carries the length through every state", async () => {
    const flow = createOtpFlow({
      api: {
        otpRequest: async () => ({ target: "t", code_length: 4 }),
        otpVerify: async () => {
          throw new Error("no");
        },
      } as never,
      onAuthenticated: () => undefined,
    } as never);
    const states: unknown[] = [];
    flow.machine.subscribe(() => states.push(flow.machine.getState()));
    await flow.requestCode("email", "a@b.example");
    await flow.submitCode("1111");
    expect(states.slice(1)).toMatchObject([
      { step: "codeSent", codeLength: 4 },
      { step: "verifying", codeLength: 4 },
      { step: "codeError", codeLength: 4 },
    ]);
  });
});

describe("a page of its own", () => {
  it("another length takes what was entered of the code before with it", () => {
    let entry: OtpCodeEntry | undefined;
    const sent: string[] = [];
    function Page(props: { length: number }): null {
      entry = useOtpCodeEntry({ length: props.length, error: undefined, submitting: false, onSubmit: (code) => sent.push(code) });
      return null;
    }
    const view = render(<Page length={6} />);
    act(() => entry?.onChange("123"));
    expect(entry?.code).toBe("123");
    view.rerender(<Page length={5} />);
    expect(entry?.code).toBe("");
    act(() => entry?.onChange("12345"));
    expect(sent).toEqual(["12345"]);
  });
});

describe("a code sent again with another length", () => {
  it("sign-in: the cells follow, empty, with the focus in the first", async () => {
    send(4, 5);
    await signIn();
    await cellsBecome(4);
    type("12");
    await press("Resend code");
    await cellsBecome(5);
    expect(cells().map((cell) => cell.value).join("")).toBe("");
    expect(document.activeElement).toBe(cells()[0]);
  });

  it("a request sent out by the delayed change says it too", async () => {
    let answered: unknown;
    const flow = createDelayedContactChangeFlow({
      channel: "email",
      api: { changeDelayedRequestNew: async () => ({ message: "", code_length: 5 }) } as never,
    });
    flow.machine.subscribe(() => (answered = flow.machine.getState()));
    await flow.requestCode("n@b.example");
    expect(answered).toMatchObject({ step: "codeSent", codeLength: 5 });
  });

  it("contact confirmation: the same, and the cells stay while the code is on its way", async () => {
    send(4, 5);
    function Step(): React.ReactElement {
      const confirm = useContactConfirm("email", { sendTo: "a@b.com" });
      return confirm.onCodeStep ? (
        <ContactCodeStep
          key={"sent" in confirm.state ? confirm.state.sent : 0}
          request={confirm}
          value="a@b.com"
          otherValueLabel="Other"
          data-analytics="flow"
        />
      ) : (
        <p>Sending</p>
      );
    }
    mount(<Step />, {
      signedInAs: USER,
      capabilities: { initial: document_(null, { otp: { email_code_length: 6, resend_cooldown_seconds: 0 } }) as Capabilities, readAt: Date.now() },
    });
    await cellsBecome(4);
    type("12");
    const counts = new Set<number>();
    const observer = new MutationObserver(() => counts.add(cells().length));
    observer.observe(document.body, { subtree: true, childList: true });
    await act(async () => press("Resend code"));
    await cellsBecome(5);
    observer.disconnect();
    expect([...counts].filter((count) => count !== 4 && count !== 5)).toEqual([]);
    expect(cells().map((cell) => cell.value).join("")).toBe("");
    expect(document.activeElement).toBe(cells()[0]);
  });
});

it("reads a whole number from 1 to 8 and nothing else", () => {
  expect([1, 4, 8].map(asCodeLength)).toEqual([1, 4, 8]);
  expect([0, -4, 9, 4.5, NaN, Infinity, "4", null, undefined, {}].map(asCodeLength)).toEqual(Array(10).fill(undefined));
  expect([null, undefined, "x", {}].map(sentCode)).toEqual([{}, {}, {}, {}]);
});
