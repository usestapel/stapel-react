/** Whose session the answer to a code may become, when no sign-out was seen in between. */
import { describe, expect, it, vi } from "vitest";
import { createContactConfirmFlow } from "../src/index.js";
import type { AuthApi, AuthResponse } from "../src/index.js";
import { authResponse, testUser } from "./helpers.js";

const answer: AuthResponse = { ...authResponse("MODIFIED"), user: testUser({ id: "u_a" }) };

/** Submits a code as `before`; the answer comes while the session says `then`. */
async function submitted(before: string | null, then: string | null, keeps = true) {
  let current = before;
  const onConfirmed = vi.fn();
  const onOtherAccount = vi.fn();
  const api = {
    me: () => Promise.resolve(testUser({ id: "u_a" })),
    otpRequest: () => Promise.resolve({ message: "sent" }),
    otpVerify: () => {
      current = then;
      return Promise.resolve(answer);
    },
  } as unknown as AuthApi;
  const flow = createContactConfirmFlow({
    api,
    channel: "email",
    currentUserId: () => current,
    serverKeepsAccount: () => keeps,
    refreshAccess: () => Promise.resolve(true),
    onRefreshUnavailable: () => () => undefined,
    onConfirmed,
    onOtherAccount,
  });
  await flow.requestCode("ada@mail.example");
  await flow.submitCode("123456");
  return { flow, onConfirmed, onOtherAccount };
}

describe("the answer becomes the session", () => {
  it.each([
    ["the same account", "u_a", "u_a"],
    ["an account not known before or after", null, null],
    ["an account a renewal has named", null, "u_a"],
  ])("%s", async (_name, before, then) => {
    const { flow, onConfirmed } = await submitted(before, then);
    expect(onConfirmed).toHaveBeenCalledExactlyOnceWith(answer);
    expect(flow.machine.getState().step).toBe("confirmed");
  });

  it.each([
    ["signed out", "u_a", null, true],
    ["another account", "u_a", "u_b", true],
    ["another account in place of one not known", null, "u_b", true],
    ["another account, on a server that keeps none", "u_a", "u_b", false],
  ])("not when %s: and the session there is left alone", async (_name, before, then, keeps) => {
    const { flow, onConfirmed, onOtherAccount } = await submitted(before, then, keeps);
    expect(onConfirmed).not.toHaveBeenCalled();
    expect(onOtherAccount).not.toHaveBeenCalled();
    expect(flow.machine.getState().step).toBe("sessionEnded");
  });
});
