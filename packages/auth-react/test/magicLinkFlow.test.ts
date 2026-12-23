/** The magic-link request carries the return path as it was validated. */
import { expect, it, vi } from "vitest";
import type { AuthApi } from "../src/api/authApi.js";
import { createMagicLinkFlow } from "../src/flows/magicLinkFlow.js";
import { makeApi } from "./helpers.js";

const EMAIL = "ada@app.example";

function flowWith(): {
  flow: ReturnType<typeof createMagicLinkFlow>;
  sent: ReturnType<typeof vi.fn>;
} {
  const sent = vi.fn(() => Promise.resolve({ status: "ok" }));
  const api = { ...makeApi(), magicRequest: sent } as unknown as AuthApi;
  return { flow: createMagicLinkFlow({ api }), sent };
}

it.each([
  ["/inbox", "/inbox"],
  ["/x/../inbox", "/inbox"],
  ["/a/../../b", "/b"],
  ["/a b?q=1#h", "/a%20b?q=1#h"],
  [undefined, undefined],
])("%j is sent as %j", async (raw, path) => {
  const { flow, sent } = flowWith();
  await flow.request(EMAIL, raw);
  expect(sent.mock.calls).toEqual([[EMAIL, path]]);
  expect(flow.machine.getState()).toEqual({ step: "sent", email: EMAIL });
});

it.each([
  "",
  "inbox",
  "//other.example",
  "/\\other.example",
  "/\t/other.example",
  "https://other.example/x",
  "//origin.invalid/x",
  "/\\origin.invalid/x",
  "/\t/origin.invalid/x",
])("%j is refused and nothing is sent", async (raw) => {
  const { flow, sent } = flowWith();
  await flow.request(EMAIL, raw);
  expect(flow.machine.getState()).toEqual({ step: "invalidRedirect", email: EMAIL });
  expect(sent).not.toHaveBeenCalled();
});
