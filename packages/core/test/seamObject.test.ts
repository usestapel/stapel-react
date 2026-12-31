/** A seam may be an object of a class: its members are called on it. */
import { afterEach, describe, expect, it } from "vitest";
import { registerAuthSeam } from "../src/authSeam.js";
import { createStapelClient } from "../src/client.js";
import { createModuleRuntime } from "../src/module.js";
import { createSessionManager } from "../src/session.js";
import type { RefreshOutcome } from "../src/session.js";
import { deferred, settle } from "./fixtures/accountServer.js";

class Seam {
  user = "ann";
  asked = 0;
  getToken(): string | null {
    return null;
  }
  async onAuthRefresh(): Promise<string | null> {
    return null;
  }
  getAccountId(): string {
    return this.user;
  }
  async onAccountMismatch(): Promise<string> {
    this.asked += 1;
    return this.user;
  }
}

/** Refuses the account once, then answers. */
function server() {
  const named: (string | null)[] = [];
  const fetch = (async (_url: string, init: RequestInit) => {
    named.push(new Headers(init.headers).get("x-stapel-expected-account"));
    return named.length === 1
      ? new Response(JSON.stringify({ localizable_error: "error.409.account_mismatch" }), { status: 409 })
      : new Response("{}", { status: 200 });
  }) as unknown as typeof globalThis.fetch;
  return { named, fetch };
}

afterEach(() => registerAuthSeam(null));

describe("a seam of a class", () => {
  it("as the auth seam: the request is named, and repeated once the person is confirmed", async () => {
    const seam = new Seam();
    registerAuthSeam(seam);
    const { named, fetch } = server();
    const { client } = createModuleRuntime((c) => c, { baseUrl: "/api", fetch });
    await expect(client.get("/x/")).resolves.toEqual({});
    expect(named).toEqual(["ann", "ann"]);
    expect(seam.asked).toBe(1);
  });

  it("as the options of a client", async () => {
    const { named, fetch } = server();
    class Options extends Seam {
      baseUrl = "/api";
      fetch = fetch;
    }
    const options = new Options();
    await expect(createStapelClient(options).get("/x/")).resolves.toEqual({});
    expect(named).toEqual(["ann", "ann"]);
    expect(options.asked).toBe(1);
  });

  it("as the auth seam of a session: a late refusal does not end the next person's", async () => {
    const seam = new Seam();
    const answer = deferred<RefreshOutcome>();
    const manager = createSessionManager({ initialStatus: "authenticated", doRefresh: () => answer.promise });
    registerAuthSeam(seam);
    const refreshing = manager.refresh();
    await settle();
    seam.user = "bob";
    manager.markAuthenticated();
    answer.resolve(null);
    await expect(refreshing).resolves.toBe(false);
    expect(manager.getStatus()).toBe("authenticated");
  });
});
