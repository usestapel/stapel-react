/**
 * The one-time-code sign-in model a page in any skin drives: the stage a
 * flow state maps to, the resend wait, and the auto-submitting code entry.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { otpStage, useOtpCodeEntry, useResendCooldown } from "../src/index.js";
import type { OtpState } from "../src/index.js";

afterEach(() => {
  vi.useRealTimers();
});

const ERR = { code: "auth.otp.invalid", params: {} } as never;

describe("otpStage", () => {
  it("maps every flow step to the screen a page draws", () => {
    const cases: Array<[OtpState, string]> = [
      [{ step: "idle" }, "identifier"],
      [{ step: "requesting", channel: "phone", value: "+1" }, "identifier"],
      [{ step: "requestError", channel: "phone", value: "+1", error: ERR }, "identifier"],
      [{ step: "codeSent", channel: "phone", value: "+1", target: "+1***", resendAfter: 45 }, "code"],
      [{ step: "verifying", channel: "phone", value: "+1", target: "+1***" }, "code"],
      [{ step: "totpRequired", challengeToken: "c", expiresIn: 60 }, "totp"],
      [{ step: "totpLocked", error: ERR }, "identifier"],
    ];
    for (const [state, kind] of cases) expect(otpStage(state).kind, state.step).toBe(kind);
  });

  it("carries the server's resend wait, the busy flag and the error", () => {
    const sent = otpStage({ step: "codeSent", channel: "email", value: "a@b.c", target: "a***", resendAfter: 45 });
    expect(sent).toMatchObject({ kind: "code", target: "a***", resendAfter: 45, submitting: false });
    expect(otpStage({ step: "verifying", channel: "email", value: "a", target: "a***" })).toMatchObject({ submitting: true });
    expect(otpStage({ step: "codeError", channel: "email", value: "a", target: "a***", error: ERR })).toMatchObject({ error: ERR });
  });
});

describe("useResendCooldown", () => {
  it("counts down from the server's seconds and states the wait as a reason", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useResendCooldown(2));
    expect(result.current.canResend).toBe(false);
    expect(result.current.gate.available).toBe(false);
    act(() => vi.advanceTimersByTime(1000));
    expect(result.current.secondsLeft).toBe(1);
    act(() => vi.advanceTimersByTime(1000));
    expect(result.current.canResend).toBe(true);
    act(() => result.current.restart());
    expect(result.current.secondsLeft).toBe(2);
  });

  it("falls back to 30 seconds for a backend that sends none", () => {
    const { result } = renderHook(() => useResendCooldown());
    expect(result.current.secondsLeft).toBe(30);
  });
});

describe("useOtpCodeEntry", () => {
  it("submits once when the code is complete, and re-arms on a fresh error", () => {
    const onSubmit = vi.fn();
    const onCleared = vi.fn();
    const { result, rerender } = renderHook(
      ({ error }: { error: unknown }) =>
        useOtpCodeEntry({ length: 4, error: error as never, submitting: false, onSubmit, onCleared }),
      { initialProps: { error: undefined as unknown } }
    );
    act(() => result.current.onChange("123"));
    expect(onSubmit).not.toHaveBeenCalled();
    act(() => result.current.onChange("1234"));
    act(() => result.current.onChange("1234"));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    rerender({ error: ERR });
    expect(result.current.code).toBe("");
    expect(onCleared).toHaveBeenCalledTimes(1);
    act(() => result.current.onChange("5678"));
    expect(onSubmit).toHaveBeenCalledTimes(2);
  });
});
