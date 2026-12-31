/**
 * The host's query cache under the capabilities: cleared at a sign-out or a
 * lost session, with the sign-in form as the next screen, and the defaults a
 * host sets for its queries.
 */
import { Component, Suspense } from "react";
import type { ReactElement, ReactNode } from "react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { setupServer } from "msw/node";
import { http, HttpResponse } from "msw";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { DefaultOptions } from "@tanstack/react-query";
import { I18nProvider, createI18n, createStapelQueryClient } from "@stapel/core";
import { AuthPanel } from "../src/default/index.js";
import { AuthProvider, authQueryKeys, createAuthRuntime, useCapabilities } from "../src/index.js";
import type { AuthRuntime } from "../src/index.js";
import { registerAuthI18n } from "../src/i18n/keys.js";
import { evenPauses, holdClock, pass, turn, until } from "./clock.js";
import { BASE, testUser } from "./helpers.js";
import { document_, holdCapabilities, mount, serveTheRest } from "./capabilitiesHarness.js";
import type { Capabilities, Mounted } from "./capabilitiesHarness.js";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterAll(() => server.close());
let caps: Capabilities;
beforeEach(() => {
  evenPauses();
  serveTheRest(server);
  caps = holdCapabilities(server);
});
afterEach(() => {
  vi.useRealTimers();
  server.resetHandlers();
});

const wait = (ms: number): Promise<void> => act(async () => new Promise((resolve) => setTimeout(resolve, ms)));
const form = (): HTMLElement | null => screen.queryByPlaceholderText("you@example.com");
/** Without a press. */
const formComes = (): Promise<void> => until(() => expect(form()).not.toBeNull());
/**
 * On a held clock, after the first read has failed: nothing is asked until the
 * second of its pause is over, then once, and `caps` answers with the document.
 */
async function formComesAfterThePause(client: QueryClient): Promise<void> {
  const nothingAsked = (): void => {
    expect(client.isFetching({ queryKey: authQueryKeys.capabilities() })).toBe(0);
    expect(caps.reads()).toBe(1);
  };
  await until(nothingAsked);
  caps.answer(200, document_());
  await turn();
  await pass(990);
  nothingAsked();
  expect(form()).toBeNull();
  await pass(10);
  await formComes();
  await pass(60_000);
  expect(caps.reads()).toBe(2);
}
const removals = ["clear", "removeQueries", "resetQueries", "cancelQueries"] as const;
const drop = (client: QueryClient, how: (typeof removals)[number]): Promise<void> =>
  act(async () => {
    // A reset waits for the answer of its own read.
    void (client[how] as () => unknown)();
    await Promise.resolve();
  });

function page(runtime: AuthRuntime, client: QueryClient, children: ReactNode = <AuthPanel />): ReactElement {
  return (
    <QueryClientProvider client={client}>
      <I18nProvider i18n={i18n}>
        <AuthProvider runtime={runtime}>{children}</AuthProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}
function show(runtime: AuthRuntime, client: QueryClient): void {
  render(page(runtime, client));
}
const i18n = createI18n({ locale: "en" });
registerAuthI18n(i18n);
/** A runtime whose capabilities are read by `read`. */
function reading(read: () => Promise<never>): AuthRuntime {
  const runtime = createAuthRuntime({ baseUrl: BASE });
  return { ...runtime, api: { ...runtime.api, capabilities: read } };
}

describe("the host clears its cache", () => {
  const MOMENTS = ["before the read starts", "in flight", "right after the answer", "right after a failure"] as const;
  describe.each(MOMENTS)("%s", (moment) => {
    it.each(["is on the screen", "comes straight after"] as const)("and the form %s", async (when) => {
      holdClock();
      const demand = moment === "before the read starts";
      const panel = when === "is on the screen" ? <AuthPanel /> : <p />;
      const early = demand ? <p /> : panel;
      const view: Mounted = mount(early, demand ? { capabilities: { read: "demand" } } : {});
      if (!demand) await until(() => expect(caps.reads()).toBe(1));
      if (moment === "right after the answer" || moment === "right after a failure") {
        caps.answer(moment === "right after the answer" ? 200 : 500, moment === "right after the answer" ? document_() : undefined);
        await until(() =>
          expect(view.client.getQueryState(authQueryKeys.capabilities())?.status).toBe(
            moment === "right after the answer" ? "success" : "error"
          )
        );
      }
      act(() => {
        view.client.clear();
        view.show(<AuthPanel />);
      });
      if (moment === "right after the answer") {
        // The document belongs to the server: nothing to wait for.
        expect(form()).not.toBeNull();
      }
      if (moment === "right after a failure") {
        await formComesAfterThePause(view.client);
        return;
      }
      caps.answer(200, document_());
      await formComes();
      await pass(60_000);
      expect(caps.reads()).toBe(1);
    });
  });

  it.each(removals)("%s in flight: the read goes on", async (how) => {
    holdClock();
    const view = mount(<AuthPanel />);
    await until(() => expect(caps.reads()).toBe(1));
    await drop(view.client, how);
    await turn();
    caps.answer(200, document_());
    await formComes();
    await pass(60_000);
    expect(caps.reads()).toBe(1);
  });

  it.each(removals)("%s after a failure: read again, without a press", async (how) => {
    holdClock();
    caps.answer(500);
    const view = mount(<AuthPanel />);
    await until(() => screen.getByRole("alert"));
    await drop(view.client, how);
    await formComesAfterThePause(view.client);
  });

  it("over and over after a failure: nothing is asked before the pause is over", async () => {
    vi.useFakeTimers();
    const read = vi.fn(async (): Promise<never> => Promise.reject(new Error("down")));
    const view = mount(<AuthPanel />, { read });
    await pass(0);
    for (let time = 0; time < 9; time += 1) {
      act(() => {
        view.client.clear();
        view.client.clear();
      });
      await pass(100);
      expect(read).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("alert")).toBeTruthy();
    }
    await pass(100);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("a widget on the screen sees the document again", async () => {
    caps.answer(200, document_());
    const seen: boolean[] = [];
    function Host(): null {
      seen.push(useCapabilities().data !== undefined);
      return null;
    }
    const view = mount(<Host />);
    await waitFor(() => expect(seen.at(-1)).toBe(true));
    act(() => view.client.clear());
    await waitFor(() => expect(view.client.getQueryData(authQueryKeys.capabilities())).toBeDefined());
    expect(seen.at(-1)).toBe(true);
    expect(caps.reads()).toBe(1);
  });
});

describe("the host clears its cache on a failed query", () => {
  const failing = (status: number): ReturnType<typeof vi.fn<() => Promise<never>>> =>
    vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
      throw Object.assign(new Error("refused"), { status });
    });
  const clearing = (when: (status: number) => boolean): QueryClient => {
    const client: QueryClient = new QueryClient({
      queryCache: new QueryCache({
        onError: (error) => {
          if (when((error as unknown as { status: number }).status)) client.clear();
        },
      }),
    });
    return client;
  };

  it.each([
    ["on any error", 500, () => true],
    ["on 401 only", 401, (status: number) => status === 401],
  ] as const)("%s: the pauses hold and the failure is told", async (_name, status, when) => {
    vi.useFakeTimers();
    const read = failing(status);
    const client = clearing(when);
    const view = mount(<AuthPanel />, { read: read as never, client });
    await pass(200);
    expect(screen.getByRole("alert")).toBeTruthy();
    await pass(60_000);
    // At 0, 1, 3, 7, 15 and 31 seconds.
    expect(read).toHaveBeenCalledTimes(6);
    expect(screen.getByRole("alert")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await pass(0);
    expect(read).toHaveBeenCalledTimes(7);
    // The next form is told as well, and asks nothing before its time.
    await pass(100);
    view.show(<p />);
    await pass(0);
    view.show(<AuthPanel />);
    await pass(100);
    expect(screen.getByRole("button", { name: /Try again/ })).toBeTruthy();
    expect(read).toHaveBeenCalledTimes(7);
    read.mockImplementation(async () => document_() as never);
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await pass(50);
    expect(form()).not.toBeNull();
  });

  it("over a document that was read: no request in the pause, and the form stays", async () => {
    vi.useFakeTimers();
    const read = vi.fn(async () => document_() as never);
    const client = clearing(() => true);
    mount(<AuthPanel />, { read, client });
    await pass(0);
    await pass(6 * 60_000);
    read.mockImplementation(failing(500));
    await act(async () => void client.invalidateQueries({ queryKey: authQueryKeys.capabilities() }));
    await pass(900);
    expect(read).toHaveBeenCalledTimes(2);
    expect(form()).not.toBeNull();
  });
});

describe("the host replaces its client under a form that is mounted", () => {
  /** Down until told otherwise; answers after 50 ms. */
  const slow = (): { read: ReturnType<typeof vi.fn<() => Promise<never>>>; down: boolean } => {
    const state = {
      down: true,
      read: vi.fn(async (): Promise<never> => {
        await new Promise((resolve) => setTimeout(resolve, 50));
        if (state.down) throw new Error("down");
        return document_() as never;
      }),
    };
    return state;
  };
  const on = (runtime: AuthRuntime, client = new QueryClient()): ReactElement => page(runtime, client);

  it.each([500, 4_000, 20_000])("%i ms after it failed first: the form comes with the next read", async (at) => {
    vi.useFakeTimers();
    const state = slow();
    const runtime = reading(state.read);
    const view = render(on(runtime));
    await pass(at);
    const before = state.read.mock.calls.length;
    state.down = false;
    view.rerender(on(runtime));
    await pass(16_000);
    expect(form()).not.toBeNull();
    expect(state.read).toHaveBeenCalledTimes(before + 1);
  });

  it("while the read that will fail is in flight", async () => {
    vi.useFakeTimers();
    const state = slow();
    const runtime = reading(state.read);
    const view = render(on(runtime));
    await pass(20);
    view.rerender(on(runtime));
    await pass(100);
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(state.read).toHaveBeenCalledTimes(1);
    state.down = false;
    await pass(1_100);
    expect(form()).not.toBeNull();
    expect(state.read).toHaveBeenCalledTimes(2);
  });

  it('"Try again" asks through the new one', async () => {
    vi.useFakeTimers();
    const state = slow();
    const runtime = reading(state.read);
    const view = render(on(runtime));
    await pass(20_000);
    const before = state.read.mock.calls.length;
    view.rerender(on(runtime));
    await pass(10);
    state.down = false;
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await pass(100);
    expect(state.read).toHaveBeenCalledTimes(before + 1);
    expect(form()).not.toBeNull();
  });

  it("what was typed stays, in the same field, and the hook tells the new client's answer", async () => {
    vi.useFakeTimers();
    const state = slow();
    state.down = false;
    const runtime = reading(state.read);
    const seen: unknown[] = [];
    function Told(): null {
      seen.push(useCapabilities().data);
      return null;
    }
    const both = (
      <>
        <AuthPanel />
        <Told />
      </>
    );
    const view = render(page(runtime, new QueryClient(), both));
    await pass(100);
    const field = form() as HTMLInputElement;
    fireEvent.input(field, { target: { value: "ada@b.example" } });
    const next = new QueryClient();
    view.rerender(page(runtime, next, both));
    await pass(100);
    expect(form()).toBe(field);
    expect(field.value).toBe("ada@b.example");
    expect(state.read).toHaveBeenCalledTimes(1);
    act(() => void next.setQueryData(authQueryKeys.capabilities(), document_({ email: 7 })));
    await pass(10);
    expect(seen.at(-1)).toMatchObject({ otp: { email_code_length: 7 } });
    expect(form()).toBe(field);
    expect(field.value).toBe("ada@b.example");
  });
});

describe("two apis on one client", () => {
  it("one in its pause does not hold up the other", async () => {
    vi.useFakeTimers();
    const down = vi.fn(async (): Promise<never> => Promise.reject(new Error("down")));
    const up = vi.fn(async () => document_() as never);
    const client = new QueryClient();
    show(reading(down), client);
    show(reading(up), client);
    await pass(1_100);
    expect(up).toHaveBeenCalledTimes(1);
    expect(screen.getAllByPlaceholderText("you@example.com")).toHaveLength(2);
  });
});

describe("one api", () => {
  it("a clock set back does not make the pause longer", async () => {
    vi.useFakeTimers();
    const read = vi.fn(async (): Promise<never> => Promise.reject(new Error("down")));
    mount(<AuthPanel />, { read });
    await pass(0);
    vi.setSystemTime(Date.now() - 3_600_000);
    await pass(1_010);
    expect(read).toHaveBeenCalledTimes(2);
    await pass(2_010);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it("in two clients: one row of pauses", async () => {
    vi.useFakeTimers();
    const read = vi.fn(async (): Promise<never> => Promise.reject(new Error("down")));
    const shared = reading(read);
    show(shared, new QueryClient());
    show(shared, new QueryClient());
    await pass(60_000);
    expect(read).toHaveBeenCalledTimes(6);
    expect(screen.getAllByRole("alert")).toHaveLength(2);
  });

  it("in the pause a provider that mounts and a widget's own `refetch` send nothing", async () => {
    vi.useFakeTimers();
    const read = vi.fn(async (): Promise<never> => Promise.reject(new Error("down")));
    let refetch: (() => unknown) | undefined;
    function Host(): null {
      refetch = useCapabilities().refetch;
      return null;
    }
    const { runtime } = mount(<Host />, { read });
    await pass(0);
    show(runtime, new QueryClient());
    await act(async () => void refetch?.());
    await pass(500);
    expect(read).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alert")).toBeTruthy();
  });

  it("an older request that is answered last does not replace the newer answer", async () => {
    vi.useFakeTimers();
    const older = document_() as { login: object; methods: { id: string }[] };
    let answer: (document: object) => void = () => {};
    const read = vi
      .fn(async () => document_() as never)
      .mockImplementationOnce(() => new Promise((resolve) => (answer = resolve as never)));
    const view = mount(<AuthPanel />, { read });
    // 45 s without an answer, a pause, and the answer to the second request.
    await pass(46_100);
    expect(form()).not.toBeNull();
    answer({ ...older, login: { ...older.login, email: false }, methods: older.methods.slice(1) });
    await pass(0);
    view.show(<p />);
    act(() => view.client.clear());
    view.show(<AuthPanel />);
    await pass(100);
    expect(screen.getByRole("tab", { name: "Email" })).toBeTruthy();
    expect(read).toHaveBeenCalledTimes(2);
  });
});

describe("the session changes and the cache goes while the read is in flight", () => {
  const memory = (): NonNullable<Parameters<typeof createStapelQueryClient>[0]>["storage"] & object => {
    const kept = new Map<string, unknown>();
    return {
      get: async (key: string) => kept.get(key),
      set: async (key: string, value: unknown) => void kept.set(key, value),
      del: async (key: string) => void kept.delete(key),
      keys: async () => [...kept.keys()],
    } as never;
  };
  const refused = (): Response =>
    HttpResponse.json({ localizable_error: "error.401.expired", error: "Expired.", params: {} }, { status: 401 });

  it.each(["clear", "purgePersistedCache"] as const)("a stored session has expired, `onTeardown` calls %s", async (how) => {
    const query = createStapelQueryClient({ storage: memory() });
    let torn = 0;
    const options = {
      baseUrl: BASE,
      storage: memory(),
      cookieMode: false,
      onTeardown: () => {
        torn += 1;
        if (how === "clear") query.queryClient.clear();
        else void query.purgePersistedCache();
      },
    };
    createAuthRuntime(options).session.adopt({
      status: "LOGGED_IN",
      user: testUser(),
      tokens: { access: "a", refresh: "r" },
    });
    await wait(20);
    server.use(http.get(`${BASE}/me/`, refused), http.post(`${BASE}/token/refresh/`, refused));
    const runtime = createAuthRuntime(options);
    show(runtime, query.queryClient);
    await waitFor(() => expect(caps.reads()).toBe(1));
    await act(async () => void (await runtime.session.onAuthRefresh().catch(() => null)));
    await waitFor(() => expect(torn).toBe(1));
    caps.answer(200, document_());
    await formComes();
    expect(caps.reads()).toBeLessThanOrEqual(2);
  });

  it.each(["a sign-out", "a sign-in as another person"])("%s", async (what) => {
    const client = new QueryClient();
    server.use(http.post(`${BASE}/logout/`, () => HttpResponse.json({ status: "ok" })));
    const view = mount(<p />, { client, signedInAs: testUser(), onTeardown: () => client.clear() });
    await waitFor(() => expect(caps.reads()).toBe(1));
    await act(async () => {
      if (what === "a sign-out") await view.runtime.session.logout();
      else {
        view.runtime.session.adopt({
          status: "LOGGED_IN",
          user: testUser({ id: "u_2", email: "other@b.example" }),
          tokens: { access: "b", refresh: "s" },
        });
        client.clear();
      }
    });
    view.show(<AuthPanel />);
    caps.answer(200, document_());
    await formComes();
    expect(caps.reads()).toBeLessThanOrEqual(2);
  });
});

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  override render(): ReactNode {
    return this.state.failed ? <p>the host's error page</p> : this.props.children;
  }
}

describe("the defaults a host sets for its queries", () => {
  const DEFAULTS: readonly DefaultOptions["queries"][] = [
    { throwOnError: true },
    { suspense: true } as never,
    { throwOnError: true, suspense: true } as never,
    { select: () => ({ login: {} }) } as never,
    { placeholderData: { login: {} } } as never,
    { initialData: { login: {} } } as never,
    { refetchOnMount: "always" },
    { refetchInterval: 20 },
    { enabled: false },
    { retry: 5, networkMode: "online", gcTime: 0, retryOnMount: true },
    { notifyOnChangeProps: ["fetchStatus"] },
  ];
  it.each(DEFAULTS)("%o: a failed read is told, and the form comes", async (queries) => {
    holdClock();
    caps.answer(500);
    const client = new QueryClient({ defaultOptions: { queries } });
    mount(
      <Boundary>
        <Suspense fallback={<p>the host's spinner</p>}>
          <AuthPanel />
        </Suspense>
      </Boundary>,
      { client }
    );
    await until(() => screen.getByRole("alert"));
    expect(screen.queryByText(/the host's/)).toBeNull();
    await formComesAfterThePause(client);
  });

  it("`refetchOnMount: false` still reads a handed-in document again", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { refetchOnMount: false } } });
    mount(<AuthPanel />, { client, capabilities: { initial: document_() as never, read: "demand" } });
    expect(form()).not.toBeNull();
    await waitFor(() => expect(caps.reads()).toBe(1));
  });
});

describe("an answer that is not the document counts as a failed read", () => {
  const whole = document_() as Record<string, object>;
  const without = (key: string): object => Object.fromEntries(Object.entries(whole).filter(([name]) => name !== key));
  it.each([
    ["{}", {}],
    ["[]", []],
    ["no login", without("login")],
    ["no registration", without("registration")],
    ["no methods", without("methods")],
    ["an empty list of methods", { ...whole, methods: [] }],
    ["methods that are no list", { ...whole, methods: "email" }],
    ["login without its providers", { ...whole, login: { email: true } }],
  ])("%s", async (_name, body) => {
    holdClock();
    caps.answer(200, body);
    const { client } = mount(<AuthPanel />);
    await until(() => screen.getByRole("alert"));
    expect(document.querySelector("input")).toBeNull();
    await formComesAfterThePause(client);
  });

  it("nor is such a document taken from the host", async () => {
    mount(<AuthPanel />, { capabilities: { initial: {} as never, readAt: Date.now() } });
    expect(screen.getByTestId("auth-form-wait")).toBeTruthy();
    caps.answer(200, document_());
    await formComes();
  });

  // What stapel-auth 0.57 and 0.58 send whatever is on: every method, with its flags.
  it.each(["password", "oauth", "passkey", "none"])("a server with only %s is a valid one", async (only) => {
    const off = { phone: false, email: false, password: false, oauth: [], sso: false };
    const on = only === "oauth" ? { oauth: [{ id: "example", name: "Example ID" }] } : only === "none" ? {} : { [only]: true };
    const ids = ["email", "phone", "password", "passkey", "qr", "magic_link", "sso", "oauth"];
    caps.answer(200, {
      ...whole,
      registration: { ...off, anonymous: false },
      login: { ...off, qr: false, passkey: false, magic_link: false, ...on },
      methods: ids.map((id, order) => ({
        id, enabled: id === only, placement: "main", order, interaction: "inline", icon_svg: "", can_login: id === only, can_register: false,
      })),
    });
    const view = mount(<AuthPanel />);
    await waitFor(() => expect(view.client.getQueryData(authQueryKeys.capabilities())).toBeDefined());
    await wait(30);
    expect(screen.queryByTestId("auth-form-wait")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    if (only === "password") expect(document.querySelector("input[type=password]")).not.toBeNull();
    if (only !== "none") expect(document.querySelectorAll("a[href], button").length).toBeGreaterThan(0);
  });
});
