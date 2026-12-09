/**
 * The browser platform against stubbed Web APIs: every kind answers as data
 * (never a throw), and each browser quirk kept from core's `usePermission`
 * has a case.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { browserPermissionPlatform, PermissionStatuses } from "../src/index.js";

type QueryAnswers = Record<string, "granted" | "denied" | "prompt" | "throws">;

function stubQuery(answers: QueryAnswers): void {
  vi.stubGlobal("navigator", {
    ...navigator,
    permissions: {
      query: ({ name }: { name: string }) => {
        const state = answers[name];
        if (state === undefined || state === "throws") return Promise.reject(new TypeError("unknown name"));
        return Promise.resolve({ state });
      },
    },
    mediaDevices: (globalThis as { __media?: unknown }).__media,
    geolocation: (globalThis as { __geo?: unknown }).__geo,
    clipboard: (globalThis as { __clipboard?: unknown }).__clipboard,
    storage: (globalThis as { __storage?: unknown }).__storage,
  });
}

function domError(name: string): Error {
  return Object.assign(new Error(name), { name });
}

beforeEach(() => {
  vi.stubGlobal("isSecureContext", true);
});

afterEach(() => {
  vi.unstubAllGlobals();
  const g = globalThis as { __media?: unknown; __geo?: unknown; __clipboard?: unknown; __storage?: unknown };
  delete g.__media;
  delete g.__geo;
  delete g.__clipboard;
  delete g.__storage;
});

describe("notifications", () => {
  it("no Notification (iOS Safari outside an installed web app) is unsupported, not a refusal", async () => {
    vi.stubGlobal("Notification", undefined);
    const p = browserPermissionPlatform();
    expect(await p.status("notifications", null)).toEqual(PermissionStatuses.unsupported("no_such_permission"));
  });

  it("maps Notification.permission and records a dismissed prompt as may-ask-again material", async () => {
    const requestPermission = vi.fn(() => Promise.resolve("default" as NotificationPermission));
    vi.stubGlobal("Notification", { permission: "default", requestPermission });
    const p = browserPermissionPlatform();
    expect(await p.status("notifications", null)).toEqual(PermissionStatuses.canAsk);
    expect(await p.request("notifications", null)).toEqual({ status: PermissionStatuses.canAsk, prompted: true });
    vi.stubGlobal("Notification", { permission: "denied", requestPermission });
    expect(await p.status("notifications", null)).toEqual(PermissionStatuses.denied);
  });

  it("calls requestPermission synchronously (the click is the gesture)", () => {
    const requestPermission = vi.fn(() => Promise.resolve("granted" as NotificationPermission));
    vi.stubGlobal("Notification", { permission: "default", requestPermission });
    void browserPermissionPlatform().request("notifications", null);
    expect(requestPermission).toHaveBeenCalledTimes(1);
  });

  it("an insecure origin is misconfigured — named, not asked", async () => {
    vi.stubGlobal("isSecureContext", false);
    const requestPermission = vi.fn();
    vi.stubGlobal("Notification", { permission: "default", requestPermission });
    const p = browserPermissionPlatform();
    expect(await p.status("notifications", null)).toEqual(PermissionStatuses.misconfigured(["secure-context"]));
    expect((await p.request("notifications", null)).prompted).toBe(false);
    expect(requestPermission).not.toHaveBeenCalled();
  });
});

describe("camera and microphone", () => {
  it("Safari's TypeError on query is 'ask and find out' — unless the layer remembers a refusal", async () => {
    (globalThis as { __media?: unknown }).__media = { getUserMedia: vi.fn() };
    stubQuery({ camera: "throws" });
    const p = browserPermissionPlatform();
    expect(await p.status("camera", null)).toEqual(PermissionStatuses.canAsk);
    expect(await p.status("camera", "final")).toEqual(PermissionStatuses.denied);
  });

  it("a granted stream is stopped at once", async () => {
    const stop = vi.fn();
    (globalThis as { __media?: unknown }).__media = {
      getUserMedia: vi.fn(() => Promise.resolve({ getTracks: () => [{ stop }] })),
    };
    stubQuery({ microphone: "prompt" });
    expect(await browserPermissionPlatform().request("microphone", null)).toEqual({
      status: PermissionStatuses.granted(),
      prompted: true,
    });
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("NotAllowedError after a dismissed prompt asks again; after a block it is final", async () => {
    (globalThis as { __media?: unknown }).__media = {
      getUserMedia: vi.fn(() => Promise.reject(domError("NotAllowedError"))),
    };
    stubQuery({ camera: "prompt" });
    expect(await browserPermissionPlatform().request("camera", null)).toEqual({
      status: PermissionStatuses.canAsk,
      prompted: true,
    });
    stubQuery({ camera: "denied" });
    expect(await browserPermissionPlatform().request("camera", null)).toEqual({
      status: PermissionStatuses.denied,
      prompted: true,
    });
  });

  it("a grant the page received holds while the Permissions API still says prompt", async () => {
    (globalThis as { __media?: unknown }).__media = {
      getUserMedia: vi.fn(() => Promise.resolve({ getTracks: () => [] })),
    };
    stubQuery({ camera: "prompt", microphone: "prompt" });
    const p = browserPermissionPlatform();
    expect(await p.status("camera", null)).toEqual(PermissionStatuses.canAsk);
    await p.request("camera", null);
    expect(await p.status("camera", null)).toEqual(PermissionStatuses.granted());
    expect(await p.status("microphone", null)).toEqual(PermissionStatuses.canAsk);
  });

  it("a grant holds when the Permissions API has no media answer (Safari)", async () => {
    (globalThis as { __media?: unknown }).__media = {
      getUserMedia: vi.fn(() => Promise.resolve({ getTracks: () => [] })),
    };
    stubQuery({ microphone: "throws" });
    const p = browserPermissionPlatform();
    await p.request("microphone", null);
    expect(await p.status("microphone", null)).toEqual(PermissionStatuses.granted());
  });

  it("a later denied answer wins and the in-page grant is forgotten", async () => {
    (globalThis as { __media?: unknown }).__media = {
      getUserMedia: vi.fn(() => Promise.resolve({ getTracks: () => [] })),
    };
    stubQuery({ camera: "prompt" });
    const p = browserPermissionPlatform();
    await p.request("camera", null);
    expect(await p.status("camera", null)).toEqual(PermissionStatuses.granted());
    stubQuery({ camera: "denied" });
    expect(await p.status("camera", null)).toEqual(PermissionStatuses.denied);
    stubQuery({ camera: "prompt" });
    expect(await p.status("camera", null)).toEqual(PermissionStatuses.canAsk);
  });

  it("no device is absent, not refused", async () => {
    (globalThis as { __media?: unknown }).__media = {
      getUserMedia: vi.fn(() => Promise.reject(domError("NotFoundError"))),
    };
    stubQuery({});
    expect((await browserPermissionPlatform().request("camera", null)).status).toEqual(
      PermissionStatuses.unsupported("no_such_permission")
    );
  });
});

describe("geolocation", () => {
  it("an unanswered prompt settles after the decision timeout as can_ask, not prompted", async () => {
    (globalThis as { __geo?: unknown }).__geo = { getCurrentPosition: vi.fn() }; // never calls back
    stubQuery({ geolocation: "prompt" });
    const p = browserPermissionPlatform({ decisionTimeoutMs: 20 });
    expect(await p.request("location.when_in_use", null)).toEqual({ status: PermissionStatuses.canAsk, prompted: false });
  });

  it("code 1 with the query now denied is a final refusal", async () => {
    (globalThis as { __geo?: unknown }).__geo = {
      getCurrentPosition: (_ok: unknown, fail: (e: { code: number }) => void) => {
        fail({ code: 1 });
      },
    };
    stubQuery({ geolocation: "denied" });
    expect(await browserPermissionPlatform().request("location.when_in_use", null)).toEqual({
      status: PermissionStatuses.denied,
      prompted: true,
    });
  });
});

describe("clipboard-read and persistent-storage", () => {
  it("clipboard without a query name (Safari, Firefox) is undetectable — allowed per use", async () => {
    (globalThis as { __clipboard?: unknown }).__clipboard = { readText: vi.fn() };
    stubQuery({});
    expect(await browserPermissionPlatform().status("clipboard-read", null)).toEqual(
      PermissionStatuses.unsupported("undetectable")
    );
  });

  it("persist() false without a prompt (Chromium) is not a refusal", async () => {
    (globalThis as { __storage?: unknown }).__storage = {
      persist: vi.fn(() => Promise.resolve(false)),
      persisted: vi.fn(() => Promise.resolve(false)),
    };
    stubQuery({ "persistent-storage": "prompt" });
    expect(await browserPermissionPlatform().request("persistent-storage", null)).toEqual({
      status: PermissionStatuses.canAsk,
      prompted: false,
    });
  });
});

describe("the open registry", () => {
  it("an unknown kind is unsupported as data; a registered one answers through its handler", async () => {
    const p = browserPermissionPlatform();
    expect(await p.status("acme.nfc", null)).toEqual(PermissionStatuses.unsupported("no_such_permission"));
    p.register("acme.nfc", {
      status: () => Promise.resolve(PermissionStatuses.canAsk),
      request: () => Promise.resolve({ status: PermissionStatuses.granted(), prompted: true }),
    });
    expect(await p.status("acme.nfc", null)).toEqual(PermissionStatuses.canAsk);
    expect(await p.openSettings("acme.nfc")).toBe(false);
  });

  it("a handler that throws answers instead of throwing", async () => {
    const p = browserPermissionPlatform({
      handlers: {
        "acme.broken": {
          status: () => Promise.reject(new Error("boom")),
          request: () => Promise.reject(new Error("boom")),
        },
      },
    });
    expect(await p.status("acme.broken", null)).toEqual(PermissionStatuses.unsupported("no_such_permission"));
    expect(await p.request("acme.broken", null)).toEqual({ status: PermissionStatuses.canAsk, prompted: false });
  });
});
