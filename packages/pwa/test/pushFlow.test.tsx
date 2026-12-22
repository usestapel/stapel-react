/**
 * The push flow per platform (desktop, iOS Safari tab, the installed app,
 * Android with an install prompt), the offer's "don't ask again", the
 * first-launch offer, the flow's endings as named rejections, and the page's
 * half of a forwarded push.
 */
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  browserPermissionPlatform,
  createPermissions,
  memoryPromptStore,
  PermissionsProvider,
} from "@stapel/permissions-react";
import type { Permissions, PermissionPromptStore } from "@stapel/permissions-react";
import { PermissionsHost, PERMISSION_PROMPT_TESTIDS } from "@stapel/permissions-react/default";
import {
  FOREGROUND_PUSH_MESSAGE,
  onForegroundPush,
  onPushOpen,
  onPushSubscribed,
  PUSH_OPEN_MESSAGE,
  PUSH_SUBSCRIBED_EVENT,
  pushFlowError,
  pushStep,
  PwaProvider,
  resetInstallCapture,
  useOfferPushOnLaunch,
  usePwa,
} from "../src/index.js";
import type { EnablePushResult, PwaBag } from "../src/index.js";

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";
const ANDROID =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const DESKTOP =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

let bag: PwaBag | null = null;
function Probe() {
  bag = usePwa();
  return null;
}

function Launch(props: { when: boolean; onResult: (r: EnablePushResult) => void }) {
  useOfferPushOnLaunch({ vapidPublicKey: "AAAA", when: props.when }, props.onResult);
  return null;
}

/** A browser with Notification, PushManager and a service worker. */
function stubBrowser(options: {
  ua: string;
  permission?: NotificationPermission;
  standalone?: boolean;
  answer?: NotificationPermission;
}) {
  const requestPermission = vi.fn(() => Promise.resolve(options.answer ?? "granted"));
  const subscription = { toJSON: () => ({ endpoint: "https://push.example/9", keys: {} }) };
  const reg = {
    pushManager: {
      getSubscription: () => Promise.resolve(null),
      subscribe: vi.fn(() => Promise.resolve(subscription)),
    },
  };
  vi.stubGlobal("navigator", {
    ...navigator,
    userAgent: options.ua,
    maxTouchPoints: options.ua === IPHONE ? 5 : 0,
    ...(options.standalone === true ? { standalone: true } : {}),
    serviceWorker: { register: () => Promise.resolve(reg), ready: Promise.resolve(reg) },
  });
  vi.stubGlobal("Notification", { permission: options.permission ?? "default", requestPermission });
  vi.stubGlobal("PushManager", function PushManager() {});
  vi.stubGlobal("isSecureContext", true);
  return { requestPermission, reg };
}

function mount(permissions: Permissions, extra: React.ReactNode = null) {
  render(
    <PermissionsProvider permissions={permissions}>
      <PwaProvider enabled>
        <Probe />
        {extra}
        <PermissionsHost surface="sheet" />
      </PwaProvider>
    </PermissionsProvider>
  );
}

function browserPermissions(store: PermissionPromptStore = memoryPromptStore()): Permissions {
  return createPermissions({ platform: browserPermissionPlatform(), store });
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

async function press(testId: string): Promise<void> {
  await act(async () => {
    fireEvent.click(screen.getByTestId(testId));
    await new Promise((r) => setTimeout(r, 0));
  });
}

function fireBeforeInstallPrompt(outcome: "accepted" | "dismissed") {
  const prompt = vi.fn(() => Promise.resolve());
  window.dispatchEvent(
    Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
      prompt,
      userChoice: Promise.resolve({ outcome }),
    })
  );
  return prompt;
}

beforeEach(() => {
  resetInstallCapture();
  bag = null;
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("pushStep", () => {
  it("reads the state machine without prompting", () => {
    stubBrowser({ ua: IPHONE });
    expect(pushStep()).toBe("install");
    vi.unstubAllGlobals();
    const { requestPermission } = stubBrowser({ ua: DESKTOP });
    expect(pushStep()).toBe("ask");
    vi.stubGlobal("Notification", { permission: "denied", requestPermission });
    expect(pushStep()).toBe("denied");
    vi.stubGlobal("Notification", { permission: "granted", requestPermission });
    expect(pushStep()).toBe("granted");
    expect(requestPermission).not.toHaveBeenCalled();
  });
});

describe("the flow per platform", () => {
  it("desktop: our rationale first, the browser prompt only from its button, then subscribe", async () => {
    const { requestPermission, reg } = stubBrowser({ ua: DESKTOP });
    mount(browserPermissions());
    await settle();
    let result: EnablePushResult | undefined;
    await act(async () => {
      void bag?.enablePush({ vapidPublicKey: "AAAA" }).then((r) => {
        result = r;
      });
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(screen.getByTestId(PERMISSION_PROMPT_TESTIDS.prompt)).toBeTruthy();
    expect(requestPermission).not.toHaveBeenCalled();
    await press(PERMISSION_PROMPT_TESTIDS.primary);
    await settle();
    expect(requestPermission).toHaveBeenCalledTimes(1);
    expect(reg.pushManager.subscribe).toHaveBeenCalledTimes(1);
    expect(result?.type).toBe("subscribed");
  });

  it("iOS Safari in a tab: the install instructions, needs_install, never a notifications ask", async () => {
    const { requestPermission } = stubBrowser({ ua: IPHONE });
    mount(browserPermissions());
    await settle();
    let rejection: unknown;
    await act(async () => {
      bag?.getPushToken({ vapidPublicKey: "AAAA" }).catch((e: unknown) => {
        rejection = e;
      });
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(screen.getByText("Add to Home Screen")).toBeTruthy();
    await press(PERMISSION_PROMPT_TESTIDS.primary);
    await settle();
    expect(requestPermission).not.toHaveBeenCalled();
    expect((rejection as Error).name).toBe("PushNeedsInstallError");
  });

  it("iOS installed app (launched from the home screen): rationale → prompt → subscribed", async () => {
    const { requestPermission } = stubBrowser({ ua: IPHONE, standalone: true });
    mount(browserPermissions());
    await settle();
    let result: EnablePushResult | undefined;
    await act(async () => {
      void bag?.enablePush({ vapidPublicKey: "AAAA" }).then((r) => {
        result = r;
      });
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(screen.queryByText("Add to Home Screen")).toBeNull();
    expect(requestPermission).not.toHaveBeenCalled();
    await press(PERMISSION_PROMPT_TESTIDS.primary);
    await settle();
    expect(requestPermission).toHaveBeenCalledTimes(1);
    expect(result?.type).toBe("subscribed");
  });

  it("Android with an install prompt: install offered first; declined, the push ask follows", async () => {
    const { requestPermission } = stubBrowser({ ua: ANDROID });
    mount(browserPermissions());
    await settle();
    const prompt = fireBeforeInstallPrompt("dismissed");
    await settle();
    let result: EnablePushResult | undefined;
    await act(async () => {
      void bag?.enablePush({ vapidPublicKey: "AAAA" }).then((r) => {
        result = r;
      });
      await new Promise((r) => setTimeout(r, 0));
    });
    // The install rationale, then the browser's install dialog from its button.
    await press(PERMISSION_PROMPT_TESTIDS.primary);
    await settle();
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(requestPermission).not.toHaveBeenCalled();
    // Declined: the notifications rationale comes next.
    await press(PERMISSION_PROMPT_TESTIDS.primary);
    await settle();
    expect(requestPermission).toHaveBeenCalledTimes(1);
    expect(result?.type).toBe("subscribed");
  });

  it("Android: an accepted install ends the tab's flow as installed", async () => {
    const { requestPermission } = stubBrowser({ ua: ANDROID });
    mount(browserPermissions());
    await settle();
    fireBeforeInstallPrompt("accepted");
    await settle();
    let result: EnablePushResult | undefined;
    await act(async () => {
      void bag?.enablePush({ vapidPublicKey: "AAAA" }).then((r) => {
        result = r;
      });
      await new Promise((r) => setTimeout(r, 0));
    });
    await press(PERMISSION_PROMPT_TESTIDS.primary);
    await settle();
    expect(result?.type).toBe("installed");
    expect(requestPermission).not.toHaveBeenCalled();
  });

  it("installFirst: false (a native app is offered instead) goes straight to the push ask", async () => {
    const { requestPermission } = stubBrowser({ ua: ANDROID });
    mount(browserPermissions());
    await settle();
    const prompt = fireBeforeInstallPrompt("accepted");
    await settle();
    await act(async () => {
      void bag?.enablePush({ vapidPublicKey: "AAAA", installFirst: false });
      await new Promise((r) => setTimeout(r, 0));
    });
    await press(PERMISSION_PROMPT_TESTIDS.primary);
    await settle();
    expect(prompt).not.toHaveBeenCalled();
    expect(requestPermission).toHaveBeenCalledTimes(1);
  });
});

describe("the offer", () => {
  it("'Not now' is kept: a second offer right after shows nothing", async () => {
    const { requestPermission } = stubBrowser({ ua: DESKTOP });
    const store = memoryPromptStore();
    mount(browserPermissions(store));
    await settle();
    let first: EnablePushResult | undefined;
    await act(async () => {
      void bag?.offerPush({ vapidPublicKey: "AAAA" }).then((r) => {
        first = r;
      });
      await new Promise((r) => setTimeout(r, 0));
    });
    await press(PERMISSION_PROMPT_TESTIDS.secondary);
    await settle();
    expect(first?.type).toBe("not_granted");
    let second: EnablePushResult | undefined;
    await act(async () => {
      second = await bag?.offerPush({ vapidPublicKey: "AAAA" });
    });
    expect(screen.queryByTestId(PERMISSION_PROMPT_TESTIDS.prompt)).toBeNull();
    expect(second).toMatchObject({ type: "not_granted", outcome: { type: "suppressed" } });
    expect(requestPermission).not.toHaveBeenCalled();
  });

  it("the installed app's first launch offers push once signed in — never in a tab", async () => {
    stubBrowser({ ua: IPHONE, standalone: true });
    const onResult = vi.fn();
    const { rerender } = render(
      <PermissionsProvider permissions={browserPermissions()}>
        <PwaProvider enabled>
          <Launch when={false} onResult={onResult} />
          <PermissionsHost surface="sheet" />
        </PwaProvider>
      </PermissionsProvider>
    );
    await settle();
    expect(screen.queryByTestId(PERMISSION_PROMPT_TESTIDS.prompt)).toBeNull();
    const permissions = browserPermissions();
    rerender(
      <PermissionsProvider permissions={permissions}>
        <PwaProvider enabled>
          <Launch when onResult={onResult} />
          <PermissionsHost surface="sheet" />
        </PwaProvider>
      </PermissionsProvider>
    );
    await settle();
    expect(screen.getByTestId(PERMISSION_PROMPT_TESTIDS.prompt)).toBeTruthy();
  });

  it("under StrictMode the launch offer still asks once", async () => {
    const { requestPermission } = stubBrowser({ ua: IPHONE, standalone: true });
    const permissions = browserPermissions();
    const request = vi.spyOn(permissions, "request");
    render(
      <StrictMode>
        <PermissionsProvider permissions={permissions}>
          <PwaProvider enabled>
            <Launch when onResult={vi.fn()} />
            <PermissionsHost surface="sheet" />
          </PwaProvider>
        </PermissionsProvider>
      </StrictMode>
    );
    await settle();
    expect(request).toHaveBeenCalledTimes(1);
    await press(PERMISSION_PROMPT_TESTIDS.primary);
    await settle();
    expect(requestPermission).toHaveBeenCalledTimes(1);
  });

  it("a browser tab (not launched from the home screen) gets no launch offer", async () => {
    stubBrowser({ ua: DESKTOP });
    mount(browserPermissions(), <Launch when onResult={vi.fn()} />);
    await settle();
    expect(screen.queryByTestId(PERMISSION_PROMPT_TESTIDS.prompt)).toBeNull();
  });
});

describe("the subscribed event", () => {
  it("enablePush announces the token once subscribed, so the device report can register it at once", async () => {
    stubBrowser({ ua: DESKTOP });
    mount(browserPermissions());
    await settle();
    const heard = vi.fn();
    const stop = onPushSubscribed(heard);
    const raw = vi.fn();
    window.addEventListener("stapel:push-subscribed", raw);
    await act(async () => {
      void bag?.enablePush({ vapidPublicKey: "AAAA", toToken: () => Promise.resolve("fcm-1") });
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(heard).not.toHaveBeenCalled();
    await press(PERMISSION_PROMPT_TESTIDS.primary);
    await settle();
    expect(heard).toHaveBeenCalledWith({ token: "fcm-1" });
    expect(raw).toHaveBeenCalledTimes(1);
    expect(PUSH_SUBSCRIBED_EVENT).toBe("stapel:push-subscribed");
    stop();
    window.removeEventListener("stapel:push-subscribed", raw);
  });

  it("a refusal announces nothing", async () => {
    stubBrowser({ ua: DESKTOP, answer: "denied" });
    mount(browserPermissions());
    await settle();
    const heard = vi.fn();
    const stop = onPushSubscribed(heard);
    await act(async () => {
      void bag?.enablePush({ vapidPublicKey: "AAAA" });
      await new Promise((r) => setTimeout(r, 0));
    });
    await press(PERMISSION_PROMPT_TESTIDS.primary);
    await settle();
    expect(heard).not.toHaveBeenCalled();
    stop();
  });
});

describe("onPushOpen — a tap routed inside the open app", () => {
  function tap(target: EventTarget, url: string) {
    const channel = new MessageChannel();
    const answers: unknown[] = [];
    channel.port1.onmessage = (event: MessageEvent) => answers.push(event.data);
    target.dispatchEvent(new MessageEvent("message", { data: { type: PUSH_OPEN_MESSAGE, url }, ports: [channel.port2] }));
    return {
      answers: async () => {
        await new Promise((r) => setTimeout(r, 10));
        channel.port1.close();
        return answers;
      },
    };
  }

  it("routes the path and answers the worker; a path the app refuses gets no answer", async () => {
    const target = new EventTarget();
    vi.stubGlobal("navigator", { ...navigator, serviceWorker: target });
    const routed: string[] = [];
    const stop = onPushOpen((path) => {
      routed.push(path);
      return path !== "/unknown";
    });
    const first = tap(target, `${window.location.origin}/chat/1?x=2#m`);
    expect(await first.answers()).toEqual([{ type: "stapel.push.opened" }]);
    const refused = tap(target, `${window.location.origin}/unknown`);
    expect(await refused.answers()).toEqual([]);
    const foreign = tap(target, "https://evil.example/x");
    expect(await foreign.answers()).toEqual([]);
    expect(routed).toEqual(["/chat/1?x=2#m", "/unknown"]);
    stop();
  });

  it("<PwaProvider onPushOpen> wires the app's router", async () => {
    const reg = { pushManager: { getSubscription: () => Promise.resolve(null) } };
    const target = Object.assign(new EventTarget(), { register: () => Promise.resolve(reg), ready: Promise.resolve(reg) });
    vi.stubGlobal("navigator", { ...navigator, userAgent: DESKTOP, serviceWorker: target });
    const navigate = vi.fn();
    render(
      <PermissionsProvider permissions={browserPermissions()}>
        <PwaProvider enabled onPushOpen={navigate}>
          <Probe />
        </PwaProvider>
      </PermissionsProvider>
    );
    await settle();
    const opened = tap(target, `${window.location.origin}/polls/4`);
    expect(await opened.answers()).toEqual([{ type: "stapel.push.opened" }]);
    expect(navigate).toHaveBeenCalledWith("/polls/4");
  });
});

describe("pushFlowError", () => {
  it("names every ending the way DeviceRegistration reads it", () => {
    const name = (e: unknown) => (e as Error).name;
    expect(name(pushFlowError({ type: "needs_install" }))).toBe("PushNeedsInstallError");
    expect(name(pushFlowError({ type: "not_granted", outcome: { type: "denied" } }))).toBe("NotAllowedError");
    expect(name(pushFlowError({ type: "not_granted", outcome: { type: "dismissed" } }))).toBe("AbortError");
    expect(name(pushFlowError({ type: "installed" }))).toBe("AbortError");
    expect(name(pushFlowError({ type: "unsupported" }))).toBe("NotSupportedError");
    const own = new Error("push service down");
    expect(pushFlowError({ type: "subscribe_failed", error: own })).toBe(own);
  });
});

describe("onForegroundPush", () => {
  it("hears the worker's forwarded pushes and nothing else", () => {
    const target = new EventTarget();
    vi.stubGlobal("navigator", { ...navigator, serviceWorker: target });
    const heard = vi.fn();
    const stop = onForegroundPush(heard);
    target.dispatchEvent(
      new MessageEvent("message", {
        data: { type: FOREGROUND_PUSH_MESSAGE, push: { title: "T", body: "B", url: "/x", data: { v: "1" } } },
      })
    );
    target.dispatchEvent(new MessageEvent("message", { data: { type: "other" } }));
    expect(heard).toHaveBeenCalledTimes(1);
    expect(heard).toHaveBeenCalledWith({ title: "T", body: "B", url: "/x", data: { v: "1" } });
    stop();
    target.dispatchEvent(new MessageEvent("message", { data: { type: FOREGROUND_PUSH_MESSAGE, push: {} } }));
    expect(heard).toHaveBeenCalledTimes(1);
  });
});
