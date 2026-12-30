/**
 * The delayed contact change surface is shown only when the backend reports it
 * enabled: the rendered default skin first, then the headless layer a host's
 * own skin reads.
 *
 * With the surface off the server refuses new requests and keeps answering the
 * status read and the cancel, so only the two calls of the request can mean
 * "switched off". The request itself: `delayedContactChangeRequest.test.tsx`.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, dehydrate, focusManager, hydrate } from "@tanstack/react-query";
import type { ReactElement, ReactNode } from "react";
import { I18nProvider, createI18n, createStapelQueryClient } from "@stapel/core";
import {
  AuthDoorGate,
  AuthProvider,
  authDoorVerdict,
  createAuthRuntime,
  registerAuthI18n,
  useAuthDoor,
  useDelayedContactChange,
} from "../../src/index.js";
import type { AuthDoor, AuthRuntime, Capabilities, DelayedContactChange } from "../../src/index.js";
import { AuthenticatorChangePanel } from "../../src/default/security/AuthenticatorChangePanel.js";
import { TotpManager } from "../../src/default/security/TotpManager.js";
import { SecuritySettings } from "../../src/default/SecuritySettings.js";
import { registerAuthI18nEs } from "../../src/i18n/es.js";
import { registerAuthI18nRu } from "../../src/i18n/ru.js";
import { BASE, capabilitiesDoc, testUser } from "../helpers.js";
import { holdClock, pass, until } from "../clock.js";
import { cellNow } from "../codeCells.js";
import { enterValue, typeText } from "../typing.js";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  server.resetHandlers();
});
afterAll(() => server.close());

const DOOR = "delayedContactChange" as AuthDoor;
const UNAVAILABLE = "This option is not available right now.";
const CHANNELS = ["email", "phone"] as const;
type Channel = (typeof CHANNELS)[number];
type Axis = "on" | "off" | "absent" | "failed";
const CLOSED: readonly Axis[] = ["off", "absent", "failed"];

function newClient(retry: number | false = false): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry, retryDelay: 60_000 } } });
}

function wrap(
  children: ReactNode,
  options: { locale?: string; client?: QueryClient; baseUrl?: string; runtime?: AuthRuntime } = {}
): ReactElement {
  const i18n = createI18n({ locale: options.locale ?? "en" });
  registerAuthI18n(i18n);
  if (options.locale === "ru") registerAuthI18nRu(i18n);
  if (options.locale === "es") registerAuthI18nEs(i18n);
  return (
    <QueryClientProvider client={options.client ?? newClient()}>
      <I18nProvider i18n={i18n}>
        <AuthProvider runtime={options.runtime ?? createAuthRuntime({ baseUrl: options.baseUrl ?? BASE })}>
          {children}
        </AuthProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}

/** A route that is not mounted. */
function bareNotFound(): HttpResponse {
  return new HttpResponse("<h1>Not Found</h1>", {
    status: 404,
    headers: { "content-type": "text/html" },
  }) as HttpResponse;
}

function refusal(status: number, code: string): HttpResponse {
  return HttpResponse.json(
    { localizable_error: code, error: "", params: {} },
    { status }
  ) as HttpResponse;
}

const DISABLED_ANSWERS = [
  ["a bare 404", bareNotFound],
  ["the not-found envelope", () => refusal(404, "error.404.not_found")],
  ["the dedicated 403", () => refusal(403, "error.403.delayed_change_disabled")],
] as const;

const never = (): Promise<never> => new Promise<never>(() => undefined);

const CAPABILITIES_KEY = ["auth", "capabilities"];
const START = /^(loading )?Send code to new (email|phone)$/;

function pendingBody(channel: Channel): Record<string, string | number | boolean> {
  return {
    has_pending_change: true,
    change_request_id: "req_1",
    type: channel,
    new_value_masked: "n***",
    scheduled_at: "2026-08-01T00:00:00Z",
    days_remaining: 5,
  };
}

function capsDocument(axis: Axis | { contact_change: unknown }): Record<string, string> {
  const base = capabilitiesDoc({
    passkey: false,
    sso: false,
    email: true,
    phone: true,
    ...(axis === "on" || axis === "off" ? { delayedContactChange: axis === "on" } : {}),
  }) as Record<string, string>;
  return typeof axis === "object" ? { ...base, ...(axis as Record<string, string>) } : base;
}

interface Served {
  readonly caps: () => number;
  readonly status: (channel: Channel) => number;
  /** Calls to either endpoint of the request. */
  readonly initiate: () => number;
}

/** Capabilities as asked, both contact doors open, nothing pending. */
function serve(axis: Axis | { contact_change: unknown }): Served {
  const n = { caps: 0, email: 0, phone: 0, initiate: 0 };
  server.use(
    http.get(`${BASE}/capabilities/`, () => {
      n.caps += 1;
      return axis === "failed"
        ? refusal(500, "error.500.internal")
        : HttpResponse.json(capsDocument(axis));
    }),
    http.get(`${BASE}/me/`, () =>
      HttpResponse.json(testUser({ email: "ada@example.com", phone: "+442079460958" }))
    ),
    ...CHANNELS.flatMap((channel) => [
      http.get(`${BASE}/${channel}/change/delayed/status/`, () => {
        n[channel] += 1;
        return HttpResponse.json({ has_pending_change: false });
      }),
      http.post(`${BASE}/${channel}/change/delayed/request-new/`, () => {
        n.initiate += 1;
        return HttpResponse.json({ message: "sent" });
      }),
      http.post(`${BASE}/${channel}/change/delayed/initiate/`, () => {
        n.initiate += 1;
        return bareNotFound();
      }),
      http.post(`${BASE}/${channel}/change/instant/request-old/`, () =>
        HttpResponse.json({ message: "sent", target: "a***" })
      ),
    ])
  );
  return { caps: () => n.caps, status: (channel) => n[channel], initiate: () => n.initiate };
}

/** Let pending requests settle before asserting something did NOT appear. */
async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 100));
  });
}

const noAccess = (channel: Channel): string => `No access to your old ${channel}?`;

async function openJourney(channel: Channel): Promise<void> {
  fireEvent.click(await until(() => screen.getByRole("button", { name: `Change ${channel}` })));
  await until(() => screen.getByRole("button", { name: "Send code" }));
}

async function openForm(channel: Channel): Promise<void> {
  await openJourney(channel);
  fireEvent.click(await screen.findByRole("button", { name: noAccess(channel) }));
  await screen.findByRole("button", { name: START });
}

async function submitForm(channel: Channel): Promise<void> {
  await openForm(channel);
  enterValue(
    screen.getByLabelText<HTMLInputElement>(`New ${channel}`),
    channel === "email" ? "new@example.com" : "+442079460000"
  );
  fireEvent.click(screen.getByRole("button", { name: START }));
}

async function submitCode(): Promise<void> {
  typeText(await waitFor(() => cellNow(0)), "123456");
}

/** Drive the instant change to its first code step. */
async function openCodeStep(channel: Channel): Promise<void> {
  await openJourney(channel);
  fireEvent.click(screen.getByRole("button", { name: "Send code" }));
  await screen.findByText("Enter the code sent to a***");
}

function expectNoSurface(channel: Channel): void {
  expect(screen.queryByRole("button", { name: noAccess(channel) })).toBeNull();
  expect(screen.queryByRole("button", { name: START })).toBeNull();
}

/** Press the banner's cancel action, then the dialog's confirmation. */
async function cancelPending(name = "Cancel"): Promise<void> {
  fireEvent.click(await screen.findByRole("button", { name }));
  await waitFor(() => expect(screen.getAllByRole("button", { name }).length).toBeGreaterThan(1));
  const buttons = screen.getAllByRole("button", { name });
  fireEvent.click(buttons[buttons.length - 1] as HTMLElement);
}

/** On a held clock: the first read has failed, one repeat comes when its pause ends, and none before. */
async function expectOneRepeatAfterThePause(client: QueryClient, reads: () => number): Promise<void> {
  const failed = (): void => {
    const state = client.getQueryState(CAPABILITIES_KEY);
    expect([state?.status, state?.fetchStatus]).toEqual(["error", "idle"]);
  };
  await until(failed);
  expect(reads()).toBe(1);
  await pass(990);
  // Neither answered nor on its way.
  failed();
  expect(reads()).toBe(1);
  await pass(10);
  await until(() => expect(reads()).toBe(2));
  await until(failed);
  // The next pause is two seconds.
  await pass(1_990);
  failed();
  expect(reads()).toBe(2);
}

describe.each(CHANNELS)("<AuthenticatorChangePanel channel=%s/>", (channel) => {
  it("offers the entry and the form when the axis is on", async () => {
    serve("on");
    render(wrap(<AuthenticatorChangePanel channel={channel} />));
    await openForm(channel);
    expect(screen.getByLabelText(`New ${channel}`)).toBeDefined();
  });

  it.each(CLOSED)("offers neither when the axis is %s; the instant change stays", async (axis) => {
    holdClock();
    const served = serve(axis);
    const client = newClient();
    render(wrap(<AuthenticatorChangePanel channel={channel} />, { client }));
    await openJourney(channel);
    if (axis === "failed") await expectOneRepeatAfterThePause(client, served.caps);
    else {
      await until(() => expect(client.isFetching()).toBe(0));
      await pass(60_000);
      expect(served.caps()).toBe(1);
    }
    expectNoSurface(channel);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(served.initiate()).toBe(0);
    expect(served.status(channel)).toBe(1);
  });

  it.each([
    { delayed: "true" },
    { delayed: 1 },
    { delayed: null },
    { delayed: {} },
    { delayed: [] },
    { delayed: [true] },
    {},
    null,
    true,
    "true",
    [true],
  ])("offers neither when the document carries %j", async (value) => {
    const served = serve({ contact_change: value });
    render(wrap(<AuthenticatorChangePanel channel={channel} />));
    await openJourney(channel);
    await settle();
    expectNoSurface(channel);
    expect(served.initiate()).toBe(0);
  });

  it("offers nothing while the first capabilities read has no answer", async () => {
    const served = serve("on");
    server.use(http.get(`${BASE}/capabilities/`, never));
    const { container } = render(wrap(<AuthenticatorChangePanel channel={channel} />));
    await settle();
    expect(container.textContent).toBe("Loading the form");
    expect(served.status(channel)).toBe(0);
  });

  describe("an open form", () => {
    async function withOpenForm(): Promise<QueryClient> {
      serve("on");
      const client = newClient();
      render(wrap(<AuthenticatorChangePanel channel={channel} />, { client }));
      await openForm(channel);
      return client;
    }
    async function reread(client: QueryClient): Promise<void> {
      await act(async () => {
        await client.invalidateQueries({ queryKey: CAPABILITIES_KEY });
      });
      await settle();
    }

    it("closes when a later answer turns the axis off", async () => {
      const client = await withOpenForm();
      serve("off");
      await reread(client);
      expectNoSurface(channel);
    });

    it("stays when a re-read answers 500", async () => {
      const client = await withOpenForm();
      serve("failed");
      await reread(client);
      expect(screen.getByRole("button", { name: START })).toBeDefined();
    });

    it.each(["resetQueries", "clear"] as const)("stays when the cache goes (%s) and the re-read hangs", async (how) => {
      const client = await withOpenForm();
      server.use(http.get(`${BASE}/capabilities/`, never));
      await act(async () => {
        void client[how]();
        await new Promise((resolve) => setTimeout(resolve, 100));
      });
      expect(screen.getByRole("button", { name: START })).toBeDefined();
    });

    it("stays when a document of another session is put in its place and the re-read fails", async () => {
      const client = await withOpenForm();
      serve("failed");
      await act(async () => {
        const document = client.getQueryData<object>(CAPABILITIES_KEY);
        client.setQueryData(CAPABILITIES_KEY, { ...document, restored: true });
      });
      await reread(client);
      expect(screen.getByRole("button", { name: START })).toBeDefined();
    });
  });

  it("typed text survives a successful background re-read", async () => {
    const served = serve("on");
    const client = newClient();
    render(wrap(<AuthenticatorChangePanel channel={channel} />, { client }));
    await openForm(channel);
    const field = screen.getByLabelText<HTMLInputElement>(`New ${channel}`);
    enterValue(field, "2345");
    const typed = field.value;
    expect(typed).toBe(channel === "email" ? "2345" : "+1 234 5");
    const reread = (): Promise<void> =>
      act(async () => {
        await client.invalidateQueries({ queryKey: CAPABILITIES_KEY });
      });
    await reread();
    // Again with a document that differs elsewhere, so the cached object changes.
    server.use(
      http.get(`${BASE}/capabilities/`, () =>
        HttpResponse.json({ ...capsDocument("on"), methods: [{ id: "email" }] } as object)
      )
    );
    await reread();
    await settle();
    expect(served.caps()).toBe(2);
    expect(screen.getByLabelText(`New ${channel}`)).toBe(field);
    expect(field.value).toBe(typed);
  });

  describe("a document put in the cache after a real read", () => {
    /** One successful read through `client`; the server reports the axis off. */
    async function readOnce(client: QueryClient): Promise<Served> {
      const served = serve("off");
      const view = render(wrap(<AuthenticatorChangePanel channel={channel} />, { client }));
      await openJourney(channel);
      await settle();
      view.unmount();
      return served;
    }

    async function expectReadAgainAndClosed(client: QueryClient, served: Served): Promise<void> {
      const before = served.caps();
      render(wrap(<AuthenticatorChangePanel channel={channel} />, { client }));
      await openJourney(channel);
      expectNoSurface(channel);
      await settle();
      expectNoSurface(channel);
      expect(served.caps()).toBe(before + 1);
    }

    it("is not trusted after the cache was cleared and restored", async () => {
      const client = newClient();
      const served = await readOnce(client);
      const saved = newClient();
      saved.setQueryData(CAPABILITIES_KEY, capsDocument("on"));
      client.clear();
      hydrate(client, dehydrate(saved));
      await expectReadAgainAndClosed(client, served);
    });

    it("is not trusted when it is the very object that was read before the clear", async () => {
      serve("on");
      const client = newClient();
      const view = render(wrap(<AuthenticatorChangePanel channel={channel} />, { client }));
      await openForm(channel);
      view.unmount();
      const saved = dehydrate(client);
      client.clear();
      hydrate(client, saved);
      await expectReadAgainAndClosed(client, serve("off"));
    });

    it("is not trusted when another user's cache is restored in the same tab", async () => {
      const store = new Map<string, unknown>();
      const runtime = createStapelQueryClient({
        storage: {
          get: (key: string) => Promise.resolve(store.get(key)),
          set: (key: string, value: unknown) => Promise.resolve(void store.set(key, value)),
          del: (key: string) => Promise.resolve(void store.delete(key)),
          keys: () => Promise.resolve([...store.keys()]),
        },
      });
      await runtime.setPersistUser("b");
      runtime.queryClient.setQueryData(CAPABILITIES_KEY, capsDocument("on"));
      await runtime.flushPersist();
      await runtime.setPersistUser(null);
      runtime.queryClient.clear();
      const served = await readOnce(runtime.queryClient);
      runtime.queryClient.clear();
      await runtime.setPersistUser("b");
      await expectReadAgainAndClosed(runtime.queryClient, served);
      await runtime.setPersistUser(null);
    });

    it("is not trusted when it was read from another server", async () => {
      serve("on");
      const other = "https://other.example/auth/api/v1";
      let otherReads = 0;
      server.use(
        http.get(`${other}/capabilities/`, () => {
          otherReads += 1;
          return HttpResponse.json(capsDocument("off"));
        }),
        http.get(`${other}/me/`, () => HttpResponse.json(testUser())),
        http.get(`${other}/${channel}/change/delayed/status/`, () =>
          HttpResponse.json({ has_pending_change: false })
        )
      );
      const client = newClient();
      const view = render(wrap(<AuthenticatorChangePanel channel={channel} />, { client }));
      await openForm(channel);
      view.unmount();
      render(wrap(<AuthenticatorChangePanel channel={channel} />, { client, baseUrl: other }));
      await openJourney(channel);
      await settle();
      expectNoSurface(channel);
      expect(otherReads).toBe(1);
    });

    it("a late answer of another server is not taken for this one's", async () => {
      const OTHER = "https://other.example/auth/api/v1";
      serve("on");
      let release: () => void = () => undefined;
      let reads = 0;
      server.use(
        http.get(`${OTHER}/capabilities/`, async () => {
          reads += 1;
          if (reads > 1) return never();
          await new Promise<void>((resolve) => {
            release = resolve;
          });
          return HttpResponse.json(capsDocument("off"));
        })
      );
      const seen: Record<string, string> = {};
      function Probe(props: { at: string }): null {
        seen[props.at] = useAuthDoor(DOOR);
        return null;
      }
      const client = newClient();
      client.setQueryData(CAPABILITIES_KEY, capsDocument("off"), { updatedAt: 1 });
      const runtimes: Record<string, AuthRuntime> = {
        [OTHER]: createAuthRuntime({ baseUrl: OTHER }),
        [BASE]: createAuthRuntime({ baseUrl: BASE }),
      };
      const tree = (at: string): ReactElement =>
        wrap(<Probe at={at} />, { client, runtime: runtimes[at] as AuthRuntime });
      render(tree(OTHER));
      await settle();
      render(tree(BASE));
      await act(async () => {
        void client.refetchQueries({ queryKey: CAPABILITIES_KEY }, { cancelRefetch: true });
        await new Promise((resolve) => setTimeout(resolve, 100));
      });
      expect(client.getQueryData(CAPABILITIES_KEY)).toMatchObject({
        contact_change: { delayed: true },
      });
      release();
      await settle();
      act(() => {
        client.setQueryData(["unrelated"], 1);
      });
      cleanup();
      render(tree(OTHER));
      expect(seen[OTHER]).not.toBe("open");
      await settle();
      expect(seen[OTHER]).not.toBe("open");
    });

    it("two providers over one cache do not keep re-reading over each other", async () => {
      const served = serve("on");
      const client = newClient();
      render(
        <>
          {wrap(<AuthenticatorChangePanel channel={channel} />, { client })}
          {wrap(<AuthenticatorChangePanel channel={channel} />, { client })}
        </>
      );
      await settle();
      await settle();
      const reads = served.caps();
      expect(reads).toBeLessThan(8);
      await settle();
      expect(served.caps()).toBe(reads);
    });
  });

  it.each([["null", null], ["a string", "nope"]])(
    "a capabilities body of %s is no read: nothing is offered, and it is asked again after the pause, not before",
    async (_name, body) => {
      holdClock();
      const served = serve("on");
      let reads = 0;
      server.use(
        http.get(`${BASE}/capabilities/`, () => {
          reads += 1;
          return HttpResponse.json(body);
        })
      );
      const client = newClient();
      render(wrap(<AuthenticatorChangePanel channel={channel} />, { client }));
      await openJourney(channel);
      await expectOneRepeatAfterThePause(client, () => reads);
      expectNoSurface(channel);
      expect(served.initiate()).toBe(0);
    }
  );

  describe("a document restored from an earlier session", () => {
    /** Fresh by `staleTime`, or old enough to be read again on mount. */
    function restored(ageMs: number): QueryClient {
      const before = newClient();
      before.setQueryData(CAPABILITIES_KEY, capsDocument("on"), {
        updatedAt: Date.now() - ageMs,
      });
      const client = newClient();
      hydrate(client, JSON.parse(JSON.stringify(dehydrate(before))));
      return client;
    }

    it.each([
      ["fresh", 1_000],
      ["stale", 3_600_000],
    ])("(%s) is not trusted while the read hangs", async (_name, age) => {
      serve("on");
      server.use(http.get(`${BASE}/capabilities/`, never));
      render(wrap(<AuthenticatorChangePanel channel={channel} />, { client: restored(age) }));
      await openJourney(channel);
      await settle();
      expectNoSurface(channel);
    });

    it.each([
      ["fresh", 1_000],
      ["stale", 3_600_000],
    ])("(%s) is not trusted when the read fails", async (_name, age) => {
      holdClock();
      const served = serve("failed");
      const client = restored(age);
      render(wrap(<AuthenticatorChangePanel channel={channel} />, { client }));
      await openJourney(channel);
      await expectOneRepeatAfterThePause(client, served.caps);
      expectNoSurface(channel);
    });

    it.each([
      ["fresh", 1_000],
      ["stale", 3_600_000],
    ])("(%s) is offered after one successful read", async (_name, age) => {
      const served = serve("on");
      render(wrap(<AuthenticatorChangePanel channel={channel} />, { client: restored(age) }));
      await openForm(channel);
      expect(served.caps()).toBe(1);
    });
  });

  it.each([
    ["on", "Changing to n***"],
    ["off", "A change to n*** was requested. It is on hold and will not be applied"],
    ["absent", "Changing to n***"],
    ["failed", "A change to n*** was requested for"],
  ] as const)(
    "a pending request with the axis %s reads '%s' and can be cancelled",
    async (axis, text) => {
      serve(axis);
      let pending = true;
      const cancelled: unknown[] = [];
      server.use(
        http.get(`${BASE}/${channel}/change/delayed/status/`, () =>
          HttpResponse.json(pending ? pendingBody(channel) : { has_pending_change: false })
        ),
        http.post(`${BASE}/${channel}/change/delayed/cancel/`, async ({ request }) => {
          cancelled.push(await request.json());
          pending = false;
          return HttpResponse.json({ status: "cancelled" });
        })
      );
      const { container } = render(wrap(<AuthenticatorChangePanel channel={channel} />));
      await waitFor(() => expect(container.textContent).toContain(text));
      // On hold shows no date; only a scheduled change counts the days.
      expect(/2026/.test(container.textContent ?? "")).toBe(axis !== "off");
      expect(/5 days/.test(container.textContent ?? "")).toBe(axis === "on" || axis === "absent");
      expect(screen.queryByRole("button", { name: noAccess(channel) })).toBeNull();
      expect(screen.queryByRole("button", { name: `Change ${channel}` })).toBeNull();
      await cancelPending();
      await waitFor(() => expect(cancelled).toEqual([{ change_request_id: "req_1" }]));
      await screen.findByRole("button", { name: `Change ${channel}` });
    }
  );

  it.each([
    ["a bare 404", bareNotFound],
    ["a 403", () => refusal(403, "error.403.forbidden")],
    ["a 500", () => refusal(500, "error.500.internal")],
  ])("a status read answered with %s is stated beside a working panel", async (_name, answer) => {
    serve("off");
    server.use(http.get(`${BASE}/${channel}/change/delayed/status/`, answer));
    render(wrap(<AuthenticatorChangePanel channel={channel} />));
    expect(await screen.findByRole("alert")).toBeDefined();
    expect(screen.queryByText(UNAVAILABLE)).toBeNull();
    await openCodeStep(channel);
    expect(screen.getByRole("alert")).toBeDefined();
  });

  it("a status read still being retried neither holds the panel nor states an error", async () => {
    serve("off");
    server.use(
      http.get(`${BASE}/${channel}/change/delayed/status/`, () =>
        refusal(500, "error.500.internal")
      )
    );
    render(wrap(<AuthenticatorChangePanel channel={channel} />, { client: newClient(3) }));
    await openJourney(channel);
    await settle();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a settled status error stays while it is read again, and goes when that succeeds", async () => {
    serve("off");
    let release: (() => void) | undefined;
    let reads = 0;
    server.use(
      http.get(`${BASE}/${channel}/change/delayed/status/`, async () => {
        reads += 1;
        if (reads === 1) return bareNotFound();
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        return HttpResponse.json({ has_pending_change: false });
      })
    );
    const client = newClient();
    render(wrap(<AuthenticatorChangePanel channel={channel} />, { client }));
    await screen.findByRole("alert");
    void client.invalidateQueries({ queryKey: ["auth", "change"] });
    await waitFor(() => expect(reads).toBe(2));
    await settle();
    expect(screen.getByRole("alert")).toBeDefined();
    release?.();
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it.each([
    ["200", [200, 200]],
    ["200, then an error", [200, 500]],
    ["404", [404, 404]],
  ] as const)("a status refetch (%s) leaves an open code step alone", async (_name, answers) => {
    serve("off");
    let reads = 0;
    server.use(
      http.get(`${BASE}/${channel}/change/delayed/status/`, async () => {
        const status = reads === 0 ? answers[0] : answers[1];
        reads += 1;
        await new Promise((resolve) => setTimeout(resolve, 40));
        return status === 200
          ? HttpResponse.json({ has_pending_change: false })
          : status === 404
            ? bareNotFound()
            : refusal(500, "error.500.internal");
      })
    );
    const { queryClient: client } = createStapelQueryClient();
    client.setDefaultOptions({
      queries: { ...client.getDefaultOptions().queries, staleTime: 0, retry: false },
    });
    render(wrap(<AuthenticatorChangePanel channel={channel} />, { client }));
    await openCodeStep(channel);
    const field = cellNow(0);
    const before = reads;
    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    // Mid-refetch and after it: the same DOM node, so nothing was remounted.
    expect(cellNow(0)).toBe(field);
    await settle();
    focusManager.setFocused(undefined);
    expect(reads).toBeGreaterThan(before);
    expect(cellNow(0)).toBe(field);
  });

  it.each(
    DISABLED_ANSWERS.flatMap(([name, answer]) =>
      (["request-new", "initiate"] as const).map((call) => [name, call, answer] as const)
    )
  )(
    "%s to %s closes the form with a message and no retry",
    async (_name, call, answer) => {
      const served = serve("on");
      server.use(http.post(`${BASE}/${channel}/change/delayed/${call}/`, answer));
      const { container } = render(wrap(<AuthenticatorChangePanel channel={channel} />));
      await submitForm(channel);
      if (call === "initiate") await submitCode();

      await screen.findByText(UNAVAILABLE);
      expect(screen.queryByRole("button", { name: START })).toBeNull();
      expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
      expect(container.textContent).not.toMatch(/40[34]|error\.|stapel\.http/);
      // The answer contradicts the cached document, so it is read again.
      await waitFor(() => expect(served.caps()).toBe(2));

      // The instant change is still there, the message too; the entry is not.
      await openJourney(channel);
      await settle();
      expectNoSurface(channel);
      expect(screen.getByText(UNAVAILABLE)).toBeDefined();
    }
  );

  it.each([
    [400, "error.400.not_available"],
    [403, "error.403.forbidden"],
    [404, "error.404.change_not_found"],
    [409, `error.409.${channel}_taken`],
    [410, "error.410.gone"],
    [500, "error.500.internal"],
  ])("a %i %s refusal keeps the form open with its own message", async (status, code) => {
    serve("on");
    server.use(
      http.post(`${BASE}/${channel}/change/delayed/request-new/`, () => refusal(status, code))
    );
    render(wrap(<AuthenticatorChangePanel channel={channel} />));
    await submitForm(channel);
    await screen.findByRole("alert");
    expect(screen.queryByText(UNAVAILABLE)).toBeNull();
    expect(screen.getByRole("button", { name: START })).toBeDefined();
  });

  it.each([
    ["a bare 404", bareNotFound],
    ["change_not_found", () => refusal(404, "error.404.change_not_found")],
    ["a 500", () => refusal(500, "error.500.internal")],
  ])("a cancel answered with %s states the error and keeps the action", async (_name, answer) => {
    serve("off");
    server.use(
      http.get(`${BASE}/${channel}/change/delayed/status/`, () =>
        HttpResponse.json(pendingBody(channel))
      ),
      http.post(`${BASE}/${channel}/change/delayed/cancel/`, answer)
    );
    const { container } = render(wrap(<AuthenticatorChangePanel channel={channel} />));
    await cancelPending();
    await waitFor(() => expect(container.querySelectorAll('[role="alert"]').length).toBe(2));
    expect(screen.queryByText(UNAVAILABLE)).toBeNull();
    expect(container.textContent).toContain("A change to n*** was requested. It is on hold");
    expect(screen.getAllByRole("button", { name: "Cancel" }).length).toBeGreaterThan(0);
  });

  it("a pending request found with the journey at its first step closes the journey", async () => {
    serve("on");
    let pending = false;
    server.use(
      http.get(`${BASE}/${channel}/change/delayed/status/`, () =>
        HttpResponse.json(pending ? pendingBody(channel) : { has_pending_change: false })
      )
    );
    const client = newClient();
    render(wrap(<AuthenticatorChangePanel channel={channel} />, { client }));
    await openJourney(channel);
    await screen.findByRole("button", { name: noAccess(channel) });
    pending = true;
    await act(async () => {
      await client.invalidateQueries({ queryKey: ["auth", "change"] });
    });
    await screen.findByText(/Changing to n\*\*\*/);
    expectNoSurface(channel);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Send code" })).toBeNull());
  });

  it("a request found while the instant change is open is shown above it, cancellable", async () => {
    serve("on");
    let pending = false;
    server.use(
      http.get(`${BASE}/${channel}/change/delayed/status/`, () =>
        HttpResponse.json(pending ? pendingBody(channel) : { has_pending_change: false })
      )
    );
    const client = newClient();
    render(wrap(<AuthenticatorChangePanel channel={channel} />, { client }));
    await openCodeStep(channel);
    pending = true;
    await act(async () => {
      await client.invalidateQueries({ queryKey: ["auth", "change"] });
    });
    await screen.findByText(/Changing to n\*\*\*/);
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDefined();
    expect(cellNow(0)).toBeDefined();
  });
});

it.each([
  ["ru", "Сейчас эта возможность недоступна.", /приостановлена и не будет применена/],
  ["es", "Esta opción no está disponible en este momento.", /en pausa y no se aplicará/],
])("the messages are localised in %s", async (locale, unavailable, onHold) => {
  serve("off");
  server.use(
    http.get(`${BASE}/email/change/delayed/status/`, () => HttpResponse.json(pendingBody("email")))
  );
  render(wrap(<AuthenticatorChangePanel channel="email" />, { locale }));
  await screen.findByText(onHold);
  const i18n = createI18n({ locale });
  registerAuthI18n(i18n);
  (locale === "ru" ? registerAuthI18nRu : registerAuthI18nEs)(i18n);
  expect(i18n.t("auth.sec.change.delayed_unavailable")).toBe(unavailable);
});

it("<SecuritySettings/> offers the entry in neither contact panel when the axis is off", async () => {
  const served = serve("off");
  server.use(
    http.get(`${BASE}/security/status/`, () =>
      HttpResponse.json({ totp: { is_enabled: false, backup_codes_remaining: 0 } })
    ),
    http.get(`${BASE}/totp/change/delayed/status/`, () =>
      HttpResponse.json({ has_pending_change: false })
    ),
    http.get(`${BASE}/password/methods/`, () =>
      HttpResponse.json({ methods: [], has_password: false })
    ),
    http.get(`${BASE}/sessions/`, () => HttpResponse.json([])),
    http.get(`${BASE}/verification/preferences/`, () => HttpResponse.json({ preferences: [] })),
    http.get(`${BASE}/security/audit/`, () =>
      HttpResponse.json({ results: [], count: 0, next: null })
    )
  );
  render(wrap(<SecuritySettings />));
  for (const channel of CHANNELS) {
    fireEvent.click(await screen.findByRole("button", { name: `Change ${channel}` }));
  }
  await settle();
  for (const channel of CHANNELS) {
    expectNoSurface(channel);
    expect(served.status(channel)).toBe(1);
  }
  expect(served.initiate()).toBe(0);
  expect(served.caps()).toBe(1);
});

describe("the delayed TOTP removal does not follow this axis", () => {
  it.each(["on", "off", "absent", "failed"] as const)("is shown when the axis is %s", async (axis) => {
    serve(axis);
    server.use(
      http.get(`${BASE}/security/status/`, () =>
        HttpResponse.json({ totp: { is_enabled: true, backup_codes_remaining: 8 } })
      ),
      http.get(`${BASE}/totp/change/delayed/status/`, () =>
        HttpResponse.json({ has_pending_change: false })
      ),
      http.post(`${BASE}/totp/setup/`, () =>
        HttpResponse.json(
          { localizable_error: "error.400.totp_proof_required", error: "", params: {} },
          { status: 400 }
        )
      )
    );
    render(wrap(<TotpManager />));
    fireEvent.click(await screen.findByRole("button", { name: "Replace" }));
    fireEvent.click(await screen.findByRole("button", { name: "Lost your authenticator?" }));
    expect(await screen.findByRole("button", { name: "Request removal" })).toBeDefined();
  });
});

describe("the headless layer", () => {
  const caps = (doc: unknown): Partial<Capabilities> => doc as Partial<Capabilities>;
  const AXES = [
    ["on", true],
    ["off", false],
    ["absent", false],
    ["failed", false],
  ] as const;

  it("the door's verdict is on only for an explicit true", () => {
    const doc = (value?: boolean): Partial<Capabilities> =>
      caps(
        capabilitiesDoc({
          passkey: true,
          sso: true,
          ...(value === undefined ? {} : { delayedContactChange: value }),
        })
      );
    expect(authDoorVerdict(doc(true), DOOR)).toBe(true);
    expect(authDoorVerdict(doc(false), DOOR)).toBe(false);
    expect(authDoorVerdict(doc(), DOOR)).toBe(false);
    expect(authDoorVerdict(undefined, DOOR)).toBe(false);
    expect(authDoorVerdict(null, DOOR)).toBe(false);
    expect(authDoorVerdict(caps({ contact_change: null }), DOOR)).toBe(false);
    expect(authDoorVerdict(caps({ contact_change: { delayed: "yes" } }), DOOR)).toBe(false);
  });

  it.each(AXES)("<AuthDoorGate> with the axis %s: children mounted %s", async (axis, mounted) => {
    serve(axis);
    render(
      wrap(
        <AuthDoorGate door={DOOR} closed={<i data-testid="closed" />}>
          <i data-testid="open" />
        </AuthDoorGate>
      )
    );
    await screen.findByTestId(mounted ? "open" : "closed");
    expect(screen.queryByTestId(mounted ? "closed" : "open")).toBeNull();
  });

  function probe(): { bag: () => DelayedContactChange; node: ReactElement } {
    let current: DelayedContactChange | undefined;
    function Probe(): null {
      current = useDelayedContactChange("email");
      return null;
    }
    return { bag: () => current as DelayedContactChange, node: <Probe /> };
  }

  it.each(AXES)("useDelayedContactChange with the axis %s: available %s", async (axis, available) => {
    const served = serve(axis);
    const { bag, node } = probe();
    render(wrap(node));
    await waitFor(() => {
      expect(served.caps()).toBe(1);
      expect(bag().loading).toBe(false);
    });
    await settle();
    expect(bag()).toMatchObject({ available, pending: null, error: null, refused: false });
  });

  it("reports a pending request whatever the axis says", async () => {
    serve("off");
    server.use(
      http.get(`${BASE}/email/change/delayed/status/`, () => HttpResponse.json(pendingBody("email")))
    );
    const { bag, node } = probe();
    render(wrap(node));
    await waitFor(() => expect(bag().pending?.change_request_id).toBe("req_1"));
    expect(bag().available).toBe(false);
  });

  it("a failed status read is reported and leaves the axis to decide", async () => {
    serve("on");
    server.use(http.get(`${BASE}/email/change/delayed/status/`, bareNotFound));
    const { bag, node } = probe();
    render(wrap(node));
    await waitFor(() => expect(bag().error).not.toBeNull());
    await waitFor(() => expect(bag().available).toBe(true));
    expect(bag()).toMatchObject({ loading: false, pending: null, refused: false });
  });

  it("only a disabled answer to the request is taken as a refusal", async () => {
    serve("on");
    const { bag, node } = probe();
    render(wrap(node));
    await waitFor(() => expect(bag().available).toBe(true));
    const envelope = (code: string): unknown => ({ localizable_error: code });
    let taken: boolean | undefined;
    act(() => {
      taken = bag().reportRequestError(envelope("error.400.invalid_code"));
    });
    expect(taken).toBe(false);
    expect(bag()).toMatchObject({ available: true, refused: false });
    act(() => {
      taken = bag().reportRequestError(envelope("error.403.forbidden"));
    });
    expect(taken).toBe(false);
    act(() => {
      taken = bag().reportRequestError(envelope("error.403.delayed_change_disabled"));
    });
    expect(taken).toBe(true);
    expect(bag()).toMatchObject({ available: false, refused: true });
  });
});
