/** What a client does with a 401: which codes are refreshed and repeated, and which stand. */
import { describe, expect, it, vi } from "vitest";
import { createStapelClient } from "../src/client.js";
import type { StapelClient, StapelClientOptions, StapelRequestOptions } from "../src/client.js";
import { StapelApiError } from "../src/errors.js";
import table from "./fixtures/cases-401.json";

interface Answer {
  readonly status: number;
  readonly code?: string | null;
}

/** As the server sends it; without a code, the page of something in front of it. */
function respond({ status, code }: Answer): Response {
  if (status === 200) return Response.json({ ok: true });
  if (code == null) {
    return new Response("<h1>Unauthorized</h1>", { status, headers: { "content-type": "text/html" } });
  }
  return Response.json({ localizable_error: code, error: "Refused", params: {}, status_code: status }, { status });
}

interface Sent {
  readonly bearer: string | null;
  readonly body: unknown;
}

/** A client before a server that gives `answers` in turn and fails the test on one more request. */
function before(answers: readonly Answer[], options: Partial<StapelClientOptions> = {}) {
  const sent: Sent[] = [];
  const onAuthRefresh = vi.fn<() => Promise<string | null>>(async () => "fresh");
  const client = createStapelClient({
    baseUrl: "https://api.example",
    getToken: () => "old",
    onAuthRefresh,
    fetch: async (_url, init) => {
      const answer = answers[sent.length];
      sent.push({ bearer: new Headers(init?.headers).get("authorization"), body: init?.body });
      if (!answer) throw new Error(`request ${sent.length} was not expected`);
      return respond(answer);
    },
    ...options,
  });
  return { client, sent, onAuthRefresh: options.onAuthRefresh ?? onAuthRefresh };
}

/** `null` for a success, the code of the error, `"none"` when the server gave none. */
async function resultOf(call: Promise<unknown>): Promise<string | null> {
  try {
    await call;
    return null;
  } catch (error) {
    if (!(error instanceof StapelApiError)) throw error;
    return error.code.startsWith("stapel.http.") ? "none" : error.code;
  }
}

const MODES = [
  ["bearer", () => ({}), ["Bearer old", "Bearer fresh"]],
  // The renewed cookie is in the browser: nothing to attach.
  ["cookie", () => ({ getToken: () => null, onAuthRefresh: vi.fn(async () => ""), credentials: "include" }), [null, null]],
] as const satisfies readonly (readonly [string, () => Partial<StapelClientOptions>, readonly (string | null)[]])[];

describe.each(MODES)("the table of 401s, %s mode", (_mode, options, bearers) => {
  it.each(table.cases.map((row) => [`${row.operation}: ${row.case}`, row] as const))("%s", async (_name, row) => {
    const { client, sent, onAuthRefresh } = before(row.answers, options());
    const path = `/${row.operation}/`;
    const call = row.checks_proof
      ? client.post(path, { value: "typed" }, { checksProof: true })
      : client.get(path);

    expect(await resultOf(call)).toBe(row.result);
    expect(sent).toHaveLength(row.requests);
    expect(onAuthRefresh).toHaveBeenCalledTimes(row.refresh ? 1 : 0);
    expect(sent.map(({ bearer }) => bearer)).toEqual(bearers.slice(0, row.requests));
    const body = row.checks_proof ? JSON.stringify({ value: "typed" }) : undefined;
    for (const one of sent) expect(one.body).toBe(body);
  });
});

describe("the rule of the table", () => {
  const { renew_and_repeat_once: always, never } = table.rule;
  const ASKS: readonly [string, StapelRequestOptions][] = [
    ["a call without the option", {}],
    ["a call that checks a proof", { checksProof: true }],
  ];

  it.each(ASKS)("%s", async (_name, options) => {
    const repeats = async (code: string | null): Promise<boolean> => {
      const { client, sent } = before([{ status: 401, code }, { status: 200 }]);
      const result = await resultOf(client.post("/a/", {}, options));
      expect(result === null).toBe(sent.length === 2);
      return sent.length === 2;
    };
    for (const code of always) expect([code, await repeats(code)]).toEqual([code, true]);
    for (const code of never) expect([code, await repeats(code)]).toEqual([code, false]);
    for (const code of ["error.401.something_new", null]) {
      expect([code, await repeats(code)]).toEqual([code, options.checksProof !== true]);
    }
  });
});

const REFUSED = { status: 401, code: "error.401.unauthorized" };
const WRONG = { status: 401, code: "error.401.invalid_credentials" };
const UNKNOWN = { status: 401, code: null };

describe("a 401", () => {
  const post = (client: StapelClient, body: unknown = {}) =>
    resultOf(client.post("/a/", body, { checksProof: true }));

  it("without a session to renew: one request and its own error", async () => {
    const { client, sent, onAuthRefresh } = before([REFUSED], {
      getToken: () => null,
      onAuthRefresh: vi.fn(async () => null),
    });
    expect(await post(client)).toBe(REFUSED.code);
    expect(sent).toHaveLength(1);
    expect(onAuthRefresh).toHaveBeenCalledTimes(1);
  });

  it("for a client that renews nothing: one request", async () => {
    const calls = vi.fn(async () => respond(WRONG));
    const client = createStapelClient({ baseUrl: "https://api.example", fetch: calls });
    expect(await post(client)).toBe(WRONG.code);
    expect(calls).toHaveBeenCalledTimes(1);
  });

  it("with omitToken: one request, with the option or without", async () => {
    for (const options of [{ omitToken: true }, { omitToken: true, checksProof: true }]) {
      const { client, sent, onAuthRefresh } = before([REFUSED]);
      expect(await resultOf(client.post("/a/", {}, options))).toBe(REFUSED.code);
      expect(sent).toHaveLength(1);
      expect(onAuthRefresh).not.toHaveBeenCalled();
    }
  });

  it.each([WRONG, UNKNOWN])("%o after the renewal is final", async (second) => {
    const { client, sent, onAuthRefresh } = before([REFUSED, second]);
    expect(await post(client)).toBe(second.code ?? "none");
    expect(sent).toHaveLength(2);
    expect(onAuthRefresh).toHaveBeenCalledTimes(1);
  });

  it("after a step-up is renewed once, and no more", async () => {
    const stepUp = Response.json(
      { localizable_error: "error.403.verification_required", verification: { challenge_id: "c", scope: "s", factors: [] } },
      { status: 403 }
    );
    const answers = [respond(REFUSED), stepUp, respond(REFUSED)];
    const fetch = vi.fn(async () => answers.shift() ?? respond({ status: 200 }));
    const { client, onAuthRefresh } = before([], {
      fetch,
      onVerificationChallenge: async () => ({ retry: true }),
    });
    expect(await post(client)).toBe(REFUSED.code);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(onAuthRefresh).toHaveBeenCalledTimes(1);
  });

  it("to a stream: the session is renewed for the next call, the stream is not sent again", async () => {
    const { client, sent, onAuthRefresh } = before([REFUSED]);
    expect(await resultOf(client.post("/files/", new ReadableStream()))).toBe(REFUSED.code);
    expect(sent).toHaveLength(1);
    expect(onAuthRefresh).toHaveBeenCalledTimes(1);
  });

  it("or a request for a step-up, to a stream: the caller gets it, and nobody is asked to confirm", async () => {
    const onVerificationChallenge = vi.fn(async () => ({ retry: true, token: "proof" }));
    const fetch = vi.fn(async () =>
      Response.json(
        { localizable_error: "error.403.verification_required", verification: { challenge_id: "c" } },
        { status: 403 }
      )
    );
    const { client } = before([], { fetch, onVerificationChallenge });
    expect(await resultOf(client.post("/files/", new ReadableStream()))).toBe("error.403.verification_required");
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(onVerificationChallenge).not.toHaveBeenCalled();
    // What can be sent again is.
    await resultOf(client.post("/files/", "text"));
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("to a named read is asked again as nobody, unless it is the answer to what was sent", async () => {
    const named = { getAccountId: () => "ann", accountHeader: "always" } as const;
    const answered = before([WRONG], named);
    expect(await resultOf(answered.client.get("/a/"))).toBe(WRONG.code);
    expect(answered.sent).toHaveLength(1);
    const refused = before([REFUSED, REFUSED, { status: 200 }], named);
    expect(await resultOf(refused.client.get("/a/"))).toBeNull();
    expect(refused.sent.map(({ bearer }) => bearer)).toEqual(["Bearer old", "Bearer fresh", null]);
  });

  it("the option is not sent to the server", async () => {
    const seen: RequestInit[] = [];
    const client = createStapelClient({
      baseUrl: "https://api.example",
      fetch: async (_url, init) => {
        seen.push(init ?? {});
        return respond({ status: 200 });
      },
    });
    await client.post("/a/", { n: 1 });
    await client.post("/a/", { n: 1 }, { checksProof: true });
    const [plain, marked] = seen.map((init) => ({ ...init, headers: [...new Headers(init.headers)] }));
    expect(marked).toEqual(plain);
  });
});
