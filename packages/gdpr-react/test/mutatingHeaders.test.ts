import { describe, expect, it, vi } from "vitest";
import { createStapelClient } from "@stapel/core";
import { createGdprApi } from "../src/index.js";
import type { GdprApi } from "../src/index.js";

function harness(): { api: GdprApi; sent: () => Array<[string, string | null]> } {
  const fetch = vi.fn((_url: RequestInfo | URL, _init?: RequestInit) =>
    Promise.resolve(new Response("{}", { headers: { "content-type": "application/json" } }))
  );
  const baseUrl = "https://api.example/gdpr";
  return {
    api: createGdprApi(createStapelClient({ baseUrl, fetch }), { fetch }),
    sent: () =>
      fetch.mock.calls.map(([, init]) => [
        init?.method ?? "GET",
        new Headers(init?.headers).get("X-Requested-With"),
      ]),
  };
}

const writes: Array<[string, (api: GdprApi) => Promise<unknown>]> = [
  ["closing the account", (api) => api.initiateClosure()],
  ["cancelling it", (api) => api.cancelClosure()],
  ["asking for an export", (api) => api.requestExport()],
  ["downloading it", (api) => api.downloadExport("token")],
  ["an erasure", (api) => api.requestErasure({ subjectType: "file", subjectKey: "1" })],
  ["a data request", (api) => api.submitDsar({ kind: "access", contact: "a@b.example" } as never)],
  ["an answer to one", (api) => api.updateDsar(1, { note: "seen" })],
];

describe("X-Requested-With", () => {
  it.each(writes)("goes with %s", async (_name, call) => {
    const { api, sent } = harness();
    await call(api);
    expect(sent()).toHaveLength(1);
    expect(sent()[0]?.[0]).not.toBe("GET");
    expect(sent()[0]?.[1]).toBe("XMLHttpRequest");
  });

  it("does not go with a read", async () => {
    const { api, sent } = harness();
    await api.closureStatus();
    expect(sent()).toEqual([["GET", null]]);
  });
});
