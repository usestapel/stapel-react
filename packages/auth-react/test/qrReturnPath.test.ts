/** The QR request carries the return path as it was resolved. */
import { afterEach, expect, it, vi } from "vitest";
import type { AuthApi } from "../src/api/authApi.js";
import { createQrLoginFlow } from "../src/flows/qrLoginFlow.js";
import { authI18nBundleEn } from "../src/i18n/keys.js";
import { makeApi } from "./helpers.js";

const CODE = "error.400.invalid_redirect_url";

afterEach(() => {
  vi.useRealTimers();
});

function flowWith(): {
  flow: ReturnType<typeof createQrLoginFlow>;
  sent: ReturnType<typeof vi.fn>;
  polled: ReturnType<typeof vi.fn>;
} {
  const sent = vi.fn(() =>
    Promise.resolve({ key: "k1", scan_url: "https://app.example/qr/k1/scan/", expires_in: 300 })
  );
  const polled = vi.fn(() => Promise.resolve({ status: "pending" }));
  const api = { ...makeApi(), qrGenerate: sent, qrStatus: polled } as unknown as AuthApi;
  return { flow: createQrLoginFlow({ api, pollIntervalMs: 1000 }), sent, polled };
}

it.each([
  ["/", "/"],
  ["/call/room-42", "/call/room-42"],
  ["/x/../inbox", "/inbox"],
  ["/a b?q=1#h", "/a%20b?q=1#h"],
  // Blank names no return path; the server reads it that way.
  ["", ""],
])("%j is sent as %j", async (raw, path) => {
  const { flow, sent } = flowWith();
  await flow.start("session_share", raw, true);
  expect(sent.mock.calls).toEqual([["session_share", path, true]]);
  expect(flow.machine.getState()).toMatchObject({ step: "awaitingScan", key: "k1" });
  flow.dispose();
});

it.each([
  "//other.example",
  "/\\other.example",
  "/\t/other.example",
  "https://other.example/x",
  "inbox",
])("%j is refused and nothing is sent", async (raw) => {
  const { flow, sent } = flowWith();
  await flow.start("session_share", raw);
  expect(sent).not.toHaveBeenCalled();
  expect(flow.machine.getState()).toMatchObject({ step: "error", error: { code: CODE } });
});

it("a refused start ends the polling of the code before it", async () => {
  vi.useFakeTimers();
  const { flow, sent, polled } = flowWith();
  await flow.start("session_share", "/app");
  await flow.start("session_share", "//other.example");
  await vi.advanceTimersByTimeAsync(5000);
  expect(sent).toHaveBeenCalledTimes(1);
  expect(polled).not.toHaveBeenCalled();
  expect(flow.machine.getState()).toMatchObject({ step: "error", error: { code: CODE } });
});

it("the refusal has words", () => {
  expect(authI18nBundleEn).toHaveProperty([CODE]);
});
