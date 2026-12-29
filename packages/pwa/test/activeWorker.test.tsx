/**
 * A registration whose worker is not active yet (a first visit): push waits
 * for the active worker, for a bounded time, and the permission prompt is
 * asked inside the press.
 */
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  browserPermissionPlatform,
  createPermissions,
  defineScenario,
  memoryPromptStore,
  PermissionsProvider,
} from "@stapel/permissions-react";
import type { Permissions } from "@stapel/permissions-react";
import { PermissionsHost, PERMISSION_PROMPT_TESTIDS } from "@stapel/permissions-react/default";
import { pushTokenSeams, PwaProvider, resetInstallCapture, subscribePush, usePwa } from "../src/index.js";
import type { EnablePushOptions, EnablePushResult, PwaBag } from "../src/index.js";
import { fcmTokenSeams } from "../src/fcm/index.js";
import { activeRegistration } from "../src/active.js";
import type { FcmSdk } from "../src/fcm/index.js";

const LIMIT = 10_000;
const NOT_ACTIVE = "ServiceWorkerNotActiveError";

/** An EventTarget that knows how many listeners it holds. */
class Counted extends EventTarget {
  private readonly held = new Set<string>();
  private readonly ids = new Map<unknown, number>();
  private key(type: string, listener: unknown): string {
    if (!this.ids.has(listener)) this.ids.set(listener, this.ids.size);
    return `${type}:${String(this.ids.get(listener))}`;
  }
  override addEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
    this.held.add(this.key(type, listener));
    super.addEventListener(type, listener);
  }
  override removeEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
    this.held.delete(this.key(type, listener));
    super.removeEventListener(type, listener);
  }
  get listeners(): number {
    return this.held.size;
  }
}

class Worker_ extends Counted {
  state: ServiceWorkerState = "installing";
}

class Registration extends Counted {
  installing: Worker_ | null = null;
  waiting: Worker_ | null = null;
  active: Worker_ | null = null;
  subscription: unknown = null;
  onActive: () => void = () => undefined;
  readonly pushManager = {
    getSubscription: vi.fn(() => Promise.resolve(this.subscription as PushSubscription | null)),
    subscribe: vi.fn(() => {
      if (this.active === null) {
        return Promise.reject(new DOMException("no active Service Worker", "AbortError"));
      }
      return Promise.resolve({ toJSON: () => ({ endpoint: "https://push.example/1" }) } as unknown as PushSubscription);
    }),
  };
  get dom(): ServiceWorkerRegistration {
    return this as unknown as ServiceWorkerRegistration;
  }
  get listenerCount(): number {
    return this.listeners + this.workers.reduce((n, w) => n + w.listeners, 0);
  }
  readonly workers: Worker_[] = [];
  install(): Worker_ {
    const worker = new Worker_();
    this.workers.push(worker);
    this.installing = worker;
    this.dispatchEvent(new Event("updatefound"));
    return worker;
  }
  /** installing → installed (waiting) → activating → activated, as a browser does it. */
  activate(): void {
    const worker = this.installing ?? this.waiting;
    if (worker === null) throw new Error("no worker to activate");
    this.installing = null;
    this.waiting = worker;
    worker.state = "installed";
    worker.dispatchEvent(new Event("statechange"));
    this.waiting = null;
    this.active = worker;
    worker.state = "activating";
    worker.dispatchEvent(new Event("statechange"));
    worker.state = "activated";
    worker.dispatchEvent(new Event("statechange"));
    this.onActive();
  }
  /** A failed install: the event arrives before the registration drops the worker. */
  fail(): void {
    const worker = this.installing as Worker_;
    worker.state = "redundant";
    worker.dispatchEvent(new Event("statechange"));
    this.installing = null;
  }
}

function firstVisit(): Registration {
  const registration = new Registration();
  registration.install();
  return registration;
}

function stubBrowser(register: () => Promise<ServiceWorkerRegistration>, ready: Registration, permission = "granted") {
  const requestPermission = vi.fn(() => Promise.resolve<NotificationPermission>("granted"));
  const registerSpy = vi.fn(register);
  vi.stubGlobal("navigator", {
    ...navigator,
    userAgent: "Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15",
    maxTouchPoints: 0,
    serviceWorker: {
      register: registerSpy,
      // As in a browser: settles only once a worker is active.
      ready: new Promise<ServiceWorkerRegistration>((resolve) => {
        ready.onActive = () => resolve(ready.dom);
        if (ready.active !== null) resolve(ready.dom);
      }),
    },
  });
  vi.stubGlobal("Notification", { permission, requestPermission });
  vi.stubGlobal("PushManager", function PushManager() {});
  vi.stubGlobal("isSecureContext", true);
  return { requestPermission, register: registerSpy };
}

let bag: PwaBag | null = null;
function Probe() {
  bag = usePwa();
  return null;
}

function browserPermissions(): Permissions {
  return createPermissions({ platform: browserPermissionPlatform(), store: memoryPromptStore() });
}

async function tick(ms = 0): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function mount(options: { host?: boolean; strict?: boolean } = {}) {
  const tree = (
    <PermissionsProvider permissions={browserPermissions()}>
      <PwaProvider enabled>
        <Probe />
        {options.host === true ? <PermissionsHost surface="sheet" /> : null}
      </PwaProvider>
    </PermissionsProvider>
  );
  const view = render(options.strict === true ? <StrictMode>{tree}</StrictMode> : tree);
  await tick();
  return view;
}

/** Presses; `.result` fills in when the flow ends. */
function press(extra: Partial<EnablePushOptions> = {}) {
  const pressed: { result?: EnablePushResult } = {};
  void bag?.enablePush({ vapidPublicKey: "AAAA", ...extra }).then((result) => {
    pressed.result = result;
  });
  return pressed;
}

function errorName(result: EnablePushResult | undefined): string | undefined {
  return result?.type === "subscribe_failed" ? (result.error as Error).name : result?.type;
}

beforeEach(() => {
  vi.useFakeTimers();
  resetInstallCapture();
  bag = null;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("enablePush before the worker is active", () => {
  it("first visit, first press: waits through installing and waiting, then subscribes", async () => {
    const reg = firstVisit();
    stubBrowser(() => Promise.resolve(reg.dom), reg);
    await mount();
    const pressed = press();
    await tick();
    expect(pressed.result).toBeUndefined();
    expect(reg.pushManager.subscribe).not.toHaveBeenCalled();
    await act(async () => reg.activate());
    await tick();
    expect(pressed.result?.type).toBe("subscribed");
    expect(reg.pushManager.subscribe).toHaveBeenCalledTimes(1);
    expect(reg.listenerCount).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("`registration` is null until the worker is active", async () => {
    const reg = firstVisit();
    stubBrowser(() => Promise.resolve(reg.dom), reg);
    await mount({ strict: true });
    expect(bag?.registration).toBeNull();
    // Past the limit of a press: the registration itself is waited on as long as it takes.
    await tick(LIMIT * 3);
    await act(async () => reg.activate());
    await tick();
    expect(bag?.registration).toBe(reg);
    expect(reg.listenerCount).toBe(0);
  });

  it("a worker that never gets active ends the press at the limit; a press after activation works", async () => {
    const reg = firstVisit();
    stubBrowser(() => Promise.resolve(reg.dom), reg);
    await mount();
    const first = press();
    await tick(LIMIT - 1);
    expect(first.result).toBeUndefined();
    await tick(1);
    expect(errorName(first.result)).toBe(NOT_ACTIVE);
    expect(vi.getTimerCount()).toBe(0);
    await act(async () => reg.activate());
    const second = press();
    await tick();
    expect(second.result?.type).toBe("subscribed");
  });

  it("a rejected register() ends the press at once and is tried again on the next one", async () => {
    const reg = firstVisit();
    reg.activate();
    let calls = 0;
    const cause = new TypeError("script fetch failed");
    const { register } = stubBrowser(
      () => (++calls < 3 ? Promise.reject(cause) : Promise.resolve(reg.dom)),
      new Registration()
    );
    await mount();
    expect(register).toHaveBeenCalledTimes(1);
    const first = press();
    await tick();
    expect(errorName(first.result)).toBe(NOT_ACTIVE);
    expect((first.result as { error: Error }).error.cause).toBe(cause);
    expect(register).toHaveBeenCalledTimes(2);
    const second = press();
    await tick();
    expect(second.result?.type).toBe("subscribed");
    expect(register).toHaveBeenCalledTimes(3);
    expect(bag?.registration).toBe(reg);
  });

  it("a worker unregistered in an open tab: the next press registers again", async () => {
    const gone = firstVisit();
    gone.activate();
    const fresh = firstVisit();
    fresh.activate();
    let calls = 0;
    const { register } = stubBrowser(() => Promise.resolve(++calls === 1 ? gone.dom : fresh.dom), gone);
    await mount();
    (gone.active as Worker_).state = "redundant";
    gone.active = null;
    const pressed = press();
    await tick();
    expect(pressed.result?.type).toBe("subscribed");
    expect(register).toHaveBeenCalledTimes(2);
    expect(fresh.pushManager.subscribe).toHaveBeenCalledTimes(1);
    expect(bag?.registration).toBe(fresh);
  });

  it("getPushToken rejects with the named error", async () => {
    const reg = firstVisit();
    stubBrowser(() => Promise.resolve(reg.dom), reg);
    await mount();
    let rejection: unknown;
    void bag?.getPushToken({ vapidPublicKey: "AAAA" }).catch((error: unknown) => {
      rejection = error;
    });
    await tick(LIMIT);
    expect((rejection as Error).name).toBe(NOT_ACTIVE);
  });

  it("a worker that turns redundant ends the press at once; the next press registers again", async () => {
    const broken = firstVisit();
    const good = firstVisit();
    good.activate();
    let calls = 0;
    const { register } = stubBrowser(() => Promise.resolve(++calls === 1 ? broken.dom : good.dom), new Registration());
    await mount();
    const first = press();
    await tick();
    await act(async () => broken.fail());
    await tick();
    expect(errorName(first.result)).toBe(NOT_ACTIVE);
    expect(broken.listenerCount).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    const second = press();
    await tick();
    expect(second.result?.type).toBe("subscribed");
    expect(register).toHaveBeenCalledTimes(2);
  });

  it("a redundant worker replaced by a newer one: the newer one is waited on", async () => {
    const reg = firstVisit();
    stubBrowser(() => Promise.resolve(reg.dom), reg);
    await mount();
    const pressed = press();
    await tick();
    const old = reg.installing as Worker_;
    await act(async () => {
      reg.install();
      old.state = "redundant";
      old.dispatchEvent(new Event("statechange"));
    });
    await act(async () => reg.activate());
    await tick();
    expect(pressed.result?.type).toBe("subscribed");
    expect(reg.listenerCount).toBe(0);
  });

  it("an update with the tab open (active + installing) subscribes at once", async () => {
    const reg = firstVisit();
    reg.activate();
    reg.install();
    stubBrowser(() => Promise.resolve(reg.dom), reg);
    await mount();
    expect(bag?.registration).toBe(reg);
    const pressed = press();
    await tick();
    expect(pressed.result?.type).toBe("subscribed");
    expect(reg.listenerCount).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("unmount while waiting: the press ends, and no listener or timer is left", async () => {
    const reg = firstVisit();
    stubBrowser(() => Promise.resolve(reg.dom), reg);
    const view = await mount({ strict: true });
    const pressed = press();
    await tick();
    view.unmount();
    await tick();
    expect(errorName(pressed.result)).toBe("AbortError");
    expect(reg.listenerCount).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("unmount before register() answers leaves nothing behind", async () => {
    const reg = firstVisit();
    let answer: (r: ServiceWorkerRegistration) => void = () => undefined;
    stubBrowser(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
      reg
    );
    const view = await mount();
    view.unmount();
    answer(reg.dom);
    await tick();
    expect(reg.listenerCount).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("the seams with a registration that is not active", () => {
  function settle<T>(promise: Promise<T>) {
    const state: { value?: T; error?: Error } = {};
    promise.then(
      (value) => {
        state.value = value;
      },
      (error: unknown) => {
        state.error = error as Error;
      }
    );
    return state;
  }

  it("subscribePush waits, and refuses by name at the limit", async () => {
    vi.stubGlobal("navigator", { ...navigator });
    const reg = firstVisit();
    const late = settle(subscribePush(reg.dom, "AAAA"));
    await tick(LIMIT);
    expect(late.error?.name).toBe(NOT_ACTIVE);
    expect(reg.pushManager.subscribe).not.toHaveBeenCalled();
    const next = settle(subscribePush(reg.dom, "AAAA"));
    await tick();
    reg.activate();
    await tick();
    expect(next.value).toBeDefined();
    expect(reg.listenerCount).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a seam that answers no registration is refused at once, by name", async () => {
    vi.stubGlobal("Notification", { permission: "granted" });
    const none = () => Promise.resolve(null as unknown as ServiceWorkerRegistration);
    for (const getToken of [
      pushTokenSeams({ registration: none, vapidPublicKey: "AAAA" }).getToken,
      fcm(none).seams.getToken,
    ]) {
      const token = settle(getToken());
      await tick();
      expect(token.error?.name).toBe(NOT_ACTIVE);
    }
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a wait that ends takes its listener off the abort signal", async () => {
    const { signal } = new AbortController();
    const added = vi.spyOn(signal, "addEventListener");
    const removed = vi.spyOn(signal, "removeEventListener");
    const reg = firstVisit();
    reg.activate();
    await activeRegistration(reg.dom, { signal });
    expect(added).toHaveBeenCalledTimes(1);
    expect(removed).toHaveBeenCalledWith("abort", added.mock.calls[0]?.[1]);
  });

  it("subscribePush answers a subscription already held without waiting", async () => {
    const reg = firstVisit();
    reg.subscription = { endpoint: "held" };
    expect(await subscribePush(reg.dom, "AAAA")).toBe(reg.subscription);
  });

  it("pushTokenSeams: getToken waits, currentToken answers at once", async () => {
    vi.stubGlobal("Notification", { permission: "granted" });
    const reg = firstVisit();
    const seams = pushTokenSeams({ registration: () => Promise.resolve(reg.dom), vapidPublicKey: "AAAA" });
    expect(await seams.currentToken()).toBeNull();
    const token = settle(seams.getToken());
    await tick();
    expect(token.value).toBeUndefined();
    reg.activate();
    await tick();
    expect(token.value).toContain("push.example");
  });

  it("pushTokenSeams: a `ready` that never settles is bounded", async () => {
    const seams = pushTokenSeams({ registration: () => new Promise(() => undefined), vapidPublicKey: "AAAA" });
    const token = settle(seams.getToken());
    await tick(LIMIT);
    expect(token.error?.name).toBe(NOT_ACTIVE);
  });

  function fcm(registration: () => Promise<ServiceWorkerRegistration>) {
    const sdk: FcmSdk = {
      initializeApp: (_config, name) => ({ name }),
      getApps: () => [],
      getMessaging: () => ({}),
      getToken: vi.fn((_m, options) => {
        const reg = options.serviceWorkerRegistration;
        return reg.active === null ? Promise.reject(new Error("no active worker")) : Promise.resolve("fcm-1");
      }),
      deleteToken: () => Promise.resolve(true),
      isSupported: () => Promise.resolve(true),
    };
    const config = { apiKey: "k", projectId: "p", messagingSenderId: "1", appId: "a" };
    const seams = fcmTokenSeams({
      firebaseConfig: config,
      vapidKey: "BAQ",
      registration,
      sdk: () => Promise.resolve(sdk),
    });
    return { sdk, seams };
  }

  it("fcm: getToken and toToken reach the SDK only with an active worker", async () => {
    vi.stubGlobal("Notification", { permission: "granted" });
    const reg = firstVisit();
    const { sdk, seams } = fcm(() => Promise.resolve(reg.dom));
    const early = settle(seams.getToken());
    await tick(LIMIT);
    expect(early.error?.name).toBe(NOT_ACTIVE);
    expect(sdk.getToken).not.toHaveBeenCalled();
    const made = settle(seams.toToken({} as PushSubscription, reg.dom));
    await tick();
    expect(sdk.getToken).not.toHaveBeenCalled();
    reg.activate();
    await tick();
    expect(made.value).toBe("fcm-1");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("fcm: currentToken without a subscription answers null at once", async () => {
    vi.stubGlobal("Notification", { permission: "granted" });
    const reg = firstVisit();
    const { seams } = fcm(() => Promise.resolve(reg.dom));
    expect(await seams.currentToken()).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("fcm: a `ready` that never settles is bounded; without permission the refusal comes at once", async () => {
    vi.stubGlobal("Notification", { permission: "granted" });
    const { seams } = fcm(() => new Promise(() => undefined));
    const token = settle(seams.getToken());
    await tick(LIMIT);
    expect(token.error?.name).toBe(NOT_ACTIVE);
    vi.stubGlobal("Notification", { permission: "default" });
    const refused = settle(seams.getToken());
    await tick();
    expect(refused.error?.name).toBe("NotAllowedError");
  });
});

describe("the permission prompt is asked inside the press", () => {
  async function ready(host: boolean) {
    const reg = firstVisit();
    reg.activate();
    const browser = stubBrowser(() => Promise.resolve(reg.dom), reg, "default");
    await mount({ host });
    return browser;
  }

  it("no prompt host: requestPermission runs before enablePush returns", async () => {
    const { requestPermission } = await ready(false);
    const pressed = press();
    expect(requestPermission).toHaveBeenCalledTimes(1);
    await tick();
    expect(pressed.result?.type).toBe("subscribed");
    expect(requestPermission).toHaveBeenCalledTimes(1);
  });

  it("a scenario without an explanation: the same, with a host mounted", async () => {
    const { requestPermission } = await ready(true);
    press({ scenario: defineScenario({ id: "t.bare", kind: "notifications", purpose: "essential", explain: false }) });
    expect(requestPermission).toHaveBeenCalledTimes(1);
  });

  it("our sheet: nothing is asked by the press, the sheet's button asks inside its click", async () => {
    const { requestPermission } = await ready(true);
    press();
    expect(requestPermission).not.toHaveBeenCalled();
    await tick(100);
    expect(requestPermission).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId(PERMISSION_PROMPT_TESTIDS.primary));
    expect(requestPermission).toHaveBeenCalledTimes(1);
    await tick(1000);
  });

  it("two quick presses without a sheet share one browser prompt; a later press asks again", async () => {
    const { requestPermission } = await ready(false);
    let answer: (permission: NotificationPermission) => void = () => undefined;
    requestPermission.mockImplementation(
      () =>
        new Promise<NotificationPermission>((resolve) => {
          answer = resolve;
        })
    );
    const first = press();
    const second = press();
    expect(requestPermission).toHaveBeenCalledTimes(1);
    // Closed without an answer: the permission stays "default".
    answer("default");
    await tick();
    expect(first.result?.type).toBe("not_granted");
    expect(second.result?.type).toBe("not_granted");
    press();
    expect(requestPermission).toHaveBeenCalledTimes(2);
  });

  it.each(["granted", "denied"] as const)("permission already %s: no prompt is asked for", async (permission) => {
    const reg = firstVisit();
    reg.activate();
    const { requestPermission } = stubBrowser(() => Promise.resolve(reg.dom), reg, permission);
    await mount();
    const pressed = press();
    await tick();
    expect(requestPermission).not.toHaveBeenCalled();
    expect(pressed.result?.type).toBe(permission === "granted" ? "subscribed" : "not_granted");
  });

  it("an offer without a host stays suppressed", async () => {
    const { requestPermission } = await ready(false);
    let result: EnablePushResult | undefined;
    void bag?.offerPush({ vapidPublicKey: "AAAA" }).then((r) => {
      result = r;
    });
    await tick();
    expect(requestPermission).not.toHaveBeenCalled();
    expect(result).toMatchObject({ type: "not_granted", outcome: { type: "suppressed" } });
  });
});
