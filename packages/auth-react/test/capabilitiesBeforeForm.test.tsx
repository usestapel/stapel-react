/**
 * What a person sees of the server's capabilities before they are there:
 * nothing. No code cell, no sign-in method, then the right ones at once, from
 * one request for the whole page.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setupServer } from "msw/node";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { useState } from "react";
import {
  AccountMenu,
  AuthPanel,
  AuthenticatorChangePanel,
  MfaEnrollPanel,
  OAuthLinks,
  PasswordChangePanel,
  SecuritySettings,
  TotpManager,
} from "../src/default/index.js";
import { useOtpChannel } from "../src/index.js";
import { http, HttpResponse } from "msw";
import { BASE, testUser } from "./helpers.js";
import { document_, holdCapabilities, mount, serveTheRest, watchCells } from "./capabilitiesHarness.js";
import type { Capabilities } from "./capabilitiesHarness.js";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterAll(() => server.close());

const USER = testUser({ phone: "+15550001122", is_phone_verified: true });
const settle = (): Promise<void> => act(async () => new Promise((resolve) => setTimeout(resolve, 60)));
const press = async (name: string | RegExp): Promise<void> => {
  fireEvent.click(await screen.findByRole("button", { name }));
};

let caps: Capabilities;
let cells: ReturnType<typeof watchCells>;
beforeEach(() => {
  serveTheRest(server, USER);
  caps = holdCapabilities(server);
  cells = watchCells();
});
afterEach(() => {
  cells.stop();
  server.resetHandlers();
});

/** Nothing the server has not said, and one request on its way. */
async function nothingYet(): Promise<void> {
  await waitFor(() => expect(caps.reads()).toBe(1));
  await settle();
  expect(cells.seen()).toEqual([]);
  expect(document.querySelectorAll("form, input, [role=tab]")).toHaveLength(0);
  expect(screen.queryByRole("button")).toBeNull();
}
const answered = async (): Promise<void> => {
  await act(async () => caps.answer(200, document_()));
};
async function onlyCells(length: number): Promise<void> {
  await waitFor(() => expect(cells.seen()).toEqual([length]));
  await settle();
  expect(cells.seen()).toEqual([length]);
  expect(caps.reads()).toBe(1);
}

describe("a slow answer of the server about itself", () => {
  it("is asked for by the provider, before there is a form", async () => {
    const view = mount(<p>Landing</p>);
    await waitFor(() => expect(caps.reads()).toBe(1));
    await answered();
    view.show(<AuthPanel />);
    // No waiting: the form is in the first frame.
    expect(document.querySelector("form input")).not.toBeNull();
    await settle();
    expect(caps.reads()).toBe(1);
  });

  it.each([
    ["sign-in", "login"],
    ["registration", "register"],
  ] as const)("<AuthPanel> for %s, each channel with its own length", async (_name, variant) => {
    mount(<AuthPanel variant={variant} />);
    await nothingYet();
    expect(screen.getAllByRole("status")).toHaveLength(1);
    await answered();
    fireEvent.change(await screen.findByPlaceholderText("you@example.com"), { target: { value: "a@b.example" } });
    await press("Send code");
    await onlyCells(4);
    fireEvent.click(screen.getByRole("tab", { name: "Phone" }));
    const phone = await waitFor(() => {
      const field = document.querySelector<HTMLInputElement>('input[type="tel"], input[inputmode="tel"]');
      if (field === null) throw new Error("no phone field yet");
      return field;
    });
    fireEvent.change(phone, { target: { value: "+491512345678" } });
    fireEvent.submit(phone.closest("form") as HTMLFormElement);
    await waitFor(() => expect(document.querySelectorAll('input[autocomplete="one-time-code"]')).toHaveLength(4 + 5));
    // Never six.
    expect(cells.seen()).toEqual([4, 9]);
    expect(caps.reads()).toBe(1);
  });

  it("the contact step after a sign-up", async () => {
    serveTheRest(server, testUser({ id: "u_new", is_email_verified: false }));
    mount(<AuthPanel variant="register" registrationAnchors={["password"]} onAuthenticated={() => {}} />);
    await nothingYet();
    await answered();
    fireEvent.change(await screen.findByLabelText("Email"), { target: { value: "a@b.com" } });
    const [first, second] = document.querySelectorAll<HTMLInputElement>("input[type=password]");
    fireEvent.change(first as HTMLInputElement, { target: { value: "correct horse" } });
    fireEvent.change(second as HTMLInputElement, { target: { value: "correct horse" } });
    fireEvent.submit((first as HTMLInputElement).closest("form") as HTMLFormElement);
    await screen.findByRole("heading", { name: "Confirm your email" });
    await onlyCells(4);
  });

  it("<PasswordChangePanel>", async () => {
    mount(<PasswordChangePanel />, { signedInAs: USER });
    await nothingYet();
    expect(screen.getAllByRole("status")).toHaveLength(1);
    await answered();
    await press("Send code");
    await onlyCells(4);
  });

  it.each([
    ["email", 4],
    ["phone", 5],
  ] as const)("<AuthenticatorChangePanel channel=%s>", async (channel, length) => {
    mount(<AuthenticatorChangePanel channel={channel} />, { signedInAs: USER });
    await nothingYet();
    expect(screen.getAllByRole("status")).toHaveLength(1);
    await answered();
    await press(`Change ${channel}`);
    await press("Send code");
    await onlyCells(length);
  });

  it("<TotpManager>", async () => {
    mount(<TotpManager />, { signedInAs: USER });
    await nothingYet();
    expect(screen.getAllByRole("status")).toHaveLength(1);
    await answered();
    await press("Set up");
    await onlyCells(8);
  });

  it("<MfaEnrollPanel>, when nobody says how long the code is", async () => {
    server.use(
      http.post(`${BASE}/mfa/enroll/exchange/`, () =>
        HttpResponse.json({ status: "MFA_ENROLL_SESSION", access: "enroll", expires_in: 600 })
      )
    );
    mount(<MfaEnrollPanel challengeToken="c" methods={["totp"]} />);
    await screen.findByText(/S3CRET/);
    await settle();
    expect(cells.seen()).toEqual([]);
    await answered();
    await onlyCells(8);
  });

  it("<SecuritySettings>: no section comes or goes, and one reader is told once", async () => {
    mount(<SecuritySettings />, { signedInAs: USER });
    await nothingYet();
    expect(screen.queryByRole("heading", { level: 4 })).toBeNull();
    expect(screen.getAllByRole("status")).toHaveLength(1);
    await answered();
    await waitFor(() => expect(screen.getAllByRole("heading", { level: 4 }).length).toBeGreaterThan(5));
    await settle();
    expect(caps.reads()).toBe(1);
  });

  it("<OAuthLinks>", async () => {
    mount(<OAuthLinks />, { signedInAs: USER });
    await nothingYet();
    expect(screen.queryByText("No providers configured.")).toBeNull();
    await answered();
    await screen.findByText("Example ID");
    expect(caps.reads()).toBe(1);
  });

  it("<AccountMenu>: the item appears once the server has said that it can confirm", async () => {
    const unconfirmed = testUser({ is_email_verified: false });
    serveTheRest(server, unconfirmed);
    caps = holdCapabilities(server);
    mount(<AccountMenu onOpen={() => {}} />, { signedInAs: unconfirmed });
    fireEvent.click(screen.getByTestId("account-menu"));
    await screen.findByText("Sign out");
    await settle();
    expect(screen.queryByText("Email not confirmed")).toBeNull();
    await answered();
    await screen.findByText("Email not confirmed");
    expect(caps.reads()).toBe(1);
  });

  it("a page of its own: no length until the answer, then each channel's at once", async () => {
    const shown: unknown[] = [];
    function Page(): ReactElement {
      const [channel, setChannel] = useState<"email" | "phone">("email");
      const { codeLength } = useOtpChannel(channel);
      shown.push(codeLength);
      return <button onClick={() => setChannel("phone")}>{codeLength ?? "waiting"}</button>;
    }
    mount(<Page />);
    await screen.findByText("waiting");
    await answered();
    await screen.findByText("4");
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByRole("button").textContent).toBe("5");
    expect(new Set(shown)).toEqual(new Set([undefined, 4, 5]));
    expect(caps.reads()).toBe(1);
  });
});
