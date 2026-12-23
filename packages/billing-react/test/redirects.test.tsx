/**
 * Where the skin sends the browser after checkout and the customer portal
 * answer: a web address, in its resolved form, or the failed state.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { SubscriptionCard, WalletPanel } from "../src/default/index.js";
import {
  PricingTable,
  Subscription,
  useCreateCheckout,
  useOpenCustomerPortal,
} from "../src/index.js";
import {
  CATALOG,
  SUBSCRIPTION_ACTIVE,
  TRANSACTIONS,
  WALLET,
} from "./fixtures.js";
import { TestProviders, mockServer } from "./harness.js";

const NOT_WEB = "data:text/html,x";
const AS_SENT = " HTTPS://Pay.Example/s/1?x=1";
const RESOLVED = "https://pay.example/s/1?x=1";

const assign = vi.fn();

beforeEach(() => {
  assign.mockReset();
  vi.stubGlobal("location", {
    assign,
    origin: window.location.origin,
    href: window.location.href,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Mounts `ui` over a server whose next redirect answer is `answer.url`. */
function mount(
  ui: ReactElement,
  answer: { url?: string },
  queryClient?: QueryClient
) {
  const server = mockServer({
    "GET /wallet/transactions": { body: TRANSACTIONS },
    "GET /wallet": { body: WALLET },
    "GET /products": { body: CATALOG },
    "GET /subscription": { body: SUBSCRIPTION_ACTIVE },
    "GET /portal": () => ({ body: { portal_url: answer.url } }),
    "POST /checkout": () => ({ body: { checkout_url: answer.url } }),
  });
  render(
    <TestProviders server={server}>
      {queryClient ? (
        <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>
      ) : (
        ui
      )}
    </TestProviders>
  );
  return server;
}

async function press(testId: string): Promise<void> {
  await waitFor(() => expect(screen.getByTestId(testId)).toBeTruthy());
  fireEvent.click(screen.getByTestId(testId));
}

const FLOWS = [
  {
    name: "checkout, host callback",
    button: "billing-offer-buy-credits-500",
    failed: "billing-checkout-failed",
    ui: (go: (url: string) => void) => (
      <WalletPanel mode="light" onCheckoutUrl={go} />
    ),
    hosted: true,
  },
  {
    name: "checkout, default navigation",
    button: "billing-offer-buy-credits-500",
    failed: "billing-checkout-failed",
    ui: () => <WalletPanel mode="light" />,
    hosted: false,
  },
  {
    name: "portal, host callback",
    button: "billing-subscription-manage",
    failed: "billing-portal-failed",
    ui: (go: (url: string) => void) => (
      <SubscriptionCard mode="light" onPortalUrl={go} />
    ),
    hosted: true,
  },
  {
    name: "portal, default navigation",
    button: "billing-subscription-manage",
    failed: "billing-portal-failed",
    ui: () => <SubscriptionCard mode="light" />,
    hosted: false,
  },
  {
    name: "portal inside the panel, host callback",
    button: "billing-subscription-manage",
    failed: "billing-portal-failed",
    ui: (go: (url: string) => void) => (
      <WalletPanel mode="light" onCheckoutUrl={go} />
    ),
    hosted: true,
  },
] as const;

describe.each(FLOWS)("$name", (flow) => {
  it("shows the failed state and goes nowhere for a value that is not a web address", async () => {
    const go = vi.fn();
    mount(flow.ui(go), { url: NOT_WEB });
    await press(flow.button);
    // Either outcome ends the wait; the assertions below say which it has to be.
    await waitFor(() =>
      expect(
        go.mock.calls.length +
          assign.mock.calls.length +
          screen.queryAllByTestId(flow.failed).length
      ).toBeGreaterThan(0)
    );
    expect(go.mock.calls).toEqual([]);
    expect(assign.mock.calls).toEqual([]);
    expect(screen.getByTestId(flow.failed)).toBeTruthy();
  });

  it.each([
    ["an empty address", { url: "" }],
    ["no address at all", {}],
  ])("shows the failed state for an answer with %s", async (_, answer) => {
    const go = vi.fn();
    mount(flow.ui(go), answer);
    await press(flow.button);
    await waitFor(() => expect(screen.getByTestId(flow.failed)).toBeTruthy());
    expect(go).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });

  it("goes to the resolved form of a web address", async () => {
    const go = vi.fn();
    mount(flow.ui(go), { url: AS_SENT });
    await press(flow.button);
    const target = flow.hosted ? go : assign;
    await waitFor(() => expect(target).toHaveBeenCalledWith(RESOLVED));
    expect(target).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId(flow.failed)).toBeNull();
  });

  it("drops the failed state once a later answer is a web address", async () => {
    const go = vi.fn();
    const answer = { url: NOT_WEB };
    mount(flow.ui(go), answer);
    await press(flow.button);
    await waitFor(() => expect(screen.getByTestId(flow.failed)).toBeTruthy());
    answer.url = RESOLVED;
    await press(flow.button);
    const target = flow.hosted ? go : assign;
    await waitFor(() => expect(target).toHaveBeenCalledWith(RESOLVED));
    await waitFor(() => expect(screen.queryByTestId(flow.failed)).toBeNull());
  });
});

interface Seen {
  readonly url: string | null;
  readonly isError: boolean;
}

const BAGS = [
  {
    name: "<PricingTable/> bag",
    ui: (see: (seen: Seen) => void) => (
      <PricingTable>
        {(bag) => {
          see({ url: bag.checkoutUrl, isError: bag.isError });
          return (
            <button
              type="button"
              data-testid="go"
              onClick={() => bag.checkout({ package: "credits-500" })}
            />
          );
        }}
      </PricingTable>
    ),
  },
  {
    name: "<Subscription/> bag",
    ui: (see: (seen: Seen) => void) => (
      <Subscription>
        {(bag) => {
          see({ url: bag.portalUrl, isError: bag.isError });
          return (
            <button type="button" data-testid="go" onClick={bag.openPortal} />
          );
        }}
      </Subscription>
    ),
  },
] as const;

describe.each(BAGS)("$name, read by a host with its own skin", (headless) => {
  /** Presses the button and waits for the request to show up in the bag. */
  async function settle(answer: { url?: string }) {
    const seen: Seen[] = [];
    mount(headless.ui((value) => seen.push(value)), answer);
    await press("go");
    await waitFor(() => {
      const last = seen.at(-1);
      expect(last?.url !== null || last.isError).toBe(true);
    });
    return { urls: seen.map((value) => value.url), last: seen.at(-1) };
  }

  it.each([
    ["a value that is not a web address", { url: NOT_WEB }],
    ["an empty address", { url: "" }],
    ["no address at all", {}],
  ])("reports a failure and hands out nothing for %s", async (_, answer) => {
    const { urls, last } = await settle(answer);
    expect(urls.filter((url) => url !== null)).toEqual([]);
    expect(last).toEqual({ url: null, isError: true });
  });

  it("hands out the resolved form of a web address", async () => {
    const { urls, last } = await settle({ url: AS_SENT });
    expect([...new Set(urls)]).toEqual([null, RESOLVED]);
    expect(last).toEqual({ url: RESOLVED, isError: false });
  });
});

/** A host that retries every failed write twice. */
function retrying(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: 2, retryDelay: 0 },
    },
  });
}

describe.each(FLOWS)("$name, on a client that retries writes", (flow) => {
  it("sends one request for an answer that is not a web address", async () => {
    const go = vi.fn();
    const server = mount(flow.ui(go), { url: NOT_WEB }, retrying());
    await press(flow.button);
    await waitFor(() => expect(screen.getByTestId(flow.failed)).toBeTruthy());
    const path = flow.failed === "billing-portal-failed" ? "/portal" : "/checkout";
    expect(server.calls.filter((call) => call.url.endsWith(path))).toHaveLength(1);
  });
});

const HOOKS = [
  {
    name: "useCreateCheckout",
    path: "/checkout",
    field: "checkout_url",
    use: () => {
      const mutation = useCreateCheckout();
      return {
        send: () => mutation.mutateAsync({ package: "credits-500" }),
      };
    },
  },
  {
    name: "useOpenCustomerPortal",
    path: "/portal",
    field: "portal_url",
    use: () => {
      const mutation = useOpenCustomerPortal();
      return { send: () => mutation.mutateAsync() };
    },
  },
] as const;

describe.each(HOOKS)("$name result", (hook) => {
  it.each([
    ["a web address, resolved", AS_SENT, RESOLVED],
    ["null for a value that is not one", NOT_WEB, null],
  ])("carries %s and keeps the rest", async (_, sent, expected) => {
    const server = mockServer({
      [hook.path]: { body: { [hook.field]: sent, reference: "r-1" } },
    });
    const queryClient = retrying();
    const { result } = renderHook(hook.use, {
      wrapper: ({ children }) => (
        <TestProviders server={server}>
          <QueryClientProvider client={queryClient}>
            {children}
          </QueryClientProvider>
        </TestProviders>
      ),
    });
    let data: unknown;
    await act(async () => {
      data = await result.current.send();
    });
    expect(data).toEqual({ [hook.field]: expected, reference: "r-1" });
    expect(server.calls).toHaveLength(1);
  });
});

const NO_BODY = [
  ["a 204", () => new Response(null, { status: 204 })],
  ["an empty 200", () => new Response("", { status: 200 })],
  [
    "a JSON null",
    () =>
      new Response("null", {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
  ],
] as const;

/** A server whose checkout and portal answers are `reply`, byte for byte. */
function bare(reply: () => Response) {
  const rest = mockServer({
    "GET /wallet/transactions": { body: TRANSACTIONS },
    "GET /wallet": { body: WALLET },
    "GET /products": { body: CATALOG },
    "GET /subscription": { body: SUBSCRIPTION_ACTIVE },
  });
  const sent: string[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!/\/(checkout|portal)$/.test(url)) return rest.fetch(input, init);
    sent.push(url);
    return reply();
  }) as typeof globalThis.fetch;
  return { server: { fetch: fetchImpl, calls: rest.calls }, sent };
}

describe.each(NO_BODY)("an answer that is %s, on a client that retries writes", (_, reply) => {
  it.each(FLOWS)("$name: one request and the failed state", async (flow) => {
    const go = vi.fn();
    const { server, sent } = bare(reply);
    render(
      <TestProviders server={server}>
        <QueryClientProvider client={retrying()}>
          {flow.ui(go)}
        </QueryClientProvider>
      </TestProviders>
    );
    await press(flow.button);
    await waitFor(() => expect(screen.getByTestId(flow.failed)).toBeTruthy());
    expect(sent).toHaveLength(1);
    expect(go).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });

  it.each(HOOKS)("$name: one request, a result with a null address", async (hook) => {
    const { server, sent } = bare(reply);
    const queryClient = retrying();
    const { result } = renderHook(hook.use, {
      wrapper: ({ children }) => (
        <TestProviders server={server}>
          <QueryClientProvider client={queryClient}>
            {children}
          </QueryClientProvider>
        </TestProviders>
      ),
    });
    let data: unknown;
    await act(async () => {
      data = await result.current.send();
    });
    expect(data).toEqual({ [hook.field]: null });
    expect(sent).toHaveLength(1);
  });
});

it("quotes no HTTP status for an answer without an address", async () => {
  mount(<WalletPanel mode="light" />, { url: NOT_WEB });
  await press("billing-offer-buy-credits-500");
  const alert = await screen.findByTestId("billing-checkout-failed");
  expect(alert.textContent).not.toMatch(/HTTP/);
});
