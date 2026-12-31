/** A sign-in whose session the server does not confirm: no success on the screen, and a way to try again. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { AuthPanel, MfaEnrollPanel } from "../src/default/index.js";
import { MfaEnrollGate } from "../src/headless/FirstLogin.js";
import type { MfaEnrollGateBag } from "../src/headless/FirstLogin.js";
import { createAuthRuntime } from "../src/model/runtime.js";
import type { AuthRuntime } from "../src/model/runtime.js";
import { mount } from "./capabilitiesHarness.js";
import { holdClock, pass, until } from "./clock.js";
import { testUser } from "./helpers.js";

const json = (body: object, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const refusal = (status: number): Response =>
  json({ localizable_error: `error.${status}.any`, error: "", params: {} }, status);
type Answer = () => Response | Promise<Response>;

const CLOSED = { phone: false, email: false, password: false, oauth: [], sso: false };
const QR_ONLY = {
  registration: { ...CLOSED, anonymous: false },
  login: { ...CLOSED, qr: true, passkey: false, magic_link: false },
  methods: [{ id: "qr", enabled: true, placement: "main", order: 0, interaction: "inline", icon_svg: "" }],
};

let me: Answer;
let sent: string[];
function page(cookieMode: boolean): AuthRuntime {
  sent = [];
  const answers: Record<string, Answer> = {
    "/capabilities/": () => json(QR_ONLY),
    "/qr/generate/": () => json({ key: "k", scan_url: "/s", expires_in: 60 }),
    "/qr/k/status/": () => json({ status: "fulfilled", access_token: "a", refresh_token: "r" }),
    "/mfa/enroll/exchange/": () => json({ status: "MFA_ENROLL_SESSION", access: "enroll", expires_in: 600 }),
    "/totp/setup/": () => json({ secret: "S3CRET", qr_uri: "otpauth://totp/x?secret=S3CRET", device_id: "d" }),
    "/totp/setup/confirm/": () => json({ backup_codes: ["11111111"], tokens: { access: "a", refresh: "r" } }),
    "/me/": () => me(),
  };
  const fetch = async (input: RequestInfo | URL): Promise<Response> => {
    const path = new URL(String(input)).pathname.replace("/auth/api/v1", "");
    sent.push(path);
    return (answers[path] ?? (() => refusal(404)))();
  };
  // The client of the enrolment session takes the global one.
  vi.stubGlobal("fetch", fetch);
  return createAuthRuntime({ baseUrl: "https://app.example/auth/api/v1", cookieMode, bootstrapProbe: "off", fetch });
}

beforeEach(() => void vi.spyOn(console, "warn").mockImplementation(() => undefined));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const FAULTS: [string, Answer][] = [
  ["429", () => refusal(429)],
  ["503", () => refusal(503)],
  ["403", () => refusal(403)],
  ["cut", () => Promise.reject(new TypeError("Failed to fetch"))],
  ["401", () => refusal(401)],
];

describe.each([true, false])("cookie mode: %s", (cookieMode) => {
  it.each(FAULTS)("enrolment, me/ %s: an error, the host is not told", async (name, fault) => {
    me = fault;
    const runtime = page(cookieMode);
    let bag: MfaEnrollGateBag | undefined;
    const onAuthenticated = vi.fn();
    mount(
      <MfaEnrollGate challengeToken="c" onAuthenticated={onAuthenticated}>
        {(given) => {
          bag = given;
          return null;
        }}
      </MfaEnrollGate>,
      { ready: runtime }
    );
    await waitFor(() => expect(bag?.state.step).toBe("enrolling"));
    bag?.complete({ access: "a", refresh: "r" });
    await waitFor(() => expect(bag?.state.step).toBe("completeError"));
    expect(onAuthenticated).not.toHaveBeenCalled();
    if (name === "401") return;
    me = () => json(testUser());
    await waitFor(() => expect(bag?.retry).toBeDefined());
    bag?.retry?.();
    await waitFor(() => expect(bag?.state.step).toBe("authenticated"));
    expect(onAuthenticated).toHaveBeenCalledOnce();
    expect(runtime.session.getState().status).toBe("authenticated");
  });

  it.each(FAULTS)("a sign-in by QR, me/ %s: the panel says so", async (_name, fault) => {
    me = fault;
    holdClock();
    const runtime = page(cookieMode);
    mount(<AuthPanel mode="light" />, { ready: runtime });
    await until(() => expect(sent).toContain("/qr/generate/"));
    for (let s = 0; s < 6 && !sent.includes("/me/"); s += 1) await pass(1_000);
    expect(sent).toContain("/me/");
    await until(() => expect(screen.queryByRole("alert")).not.toBeNull());
    expect(runtime.session.getState().user).toBeNull();
  });
});

it("the default enrolment panel: no success until the server says whose session it is", async () => {
  me = () => refusal(503);
  mount(<MfaEnrollPanel challengeToken="c" methods={["totp"]} totpCodeLength={6} />, { ready: page(true) });
  await screen.findByText(/S3CRET/);
  const cells = [...document.querySelectorAll<HTMLInputElement>('input[autocomplete="one-time-code"]')];
  expect(cells).toHaveLength(6);
  for (const [index, cell] of cells.entries()) fireEvent.change(cell, { target: { value: String(index + 1) } });
  fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
  await waitFor(() => expect(sent).toContain("/totp/setup/confirm/"));
  fireEvent.click(await screen.findByRole("button", { name: "I saved my backup codes — finish" }));
  await screen.findByText("The server did not answer. Try again.");
  expect(document.querySelector(".ant-result-success")).toBeNull();
  me = () => json(testUser());
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(document.querySelector(".ant-result-success")).not.toBeNull());
});
