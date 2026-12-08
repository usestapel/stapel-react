/**
 * Installing the app, as a permission kind: `pwa.install` goes through the
 * same layer as notifications — our rationale first, a per-scenario cooldown,
 * the first trigger at once, "not now" costing nothing.
 *
 * Three ways a browser installs, told apart:
 *
 * - **Chromium** (Android, desktop) fires `beforeinstallprompt` once it
 *   considers the app installable. The event is captured and held
 *   ({@link captureInstallPrompt}); calling its `prompt()` from our rationale's
 *   main button shows the browser's install dialog. It is one-shot: after the
 *   person answers, the browser may fire a fresh event later.
 * - **iOS / iPadOS Safari** has no install API at all. The only way is Share →
 *   Add to Home Screen, so the ask step IS the instructions (its own copy keys,
 *   `pwa.install.ios`), and its main button just closes it.
 * - **Everything else** (Firefox desktop, an in-app webview): no install path
 *   this page can drive — `unsupported`, which lets a flow go on (to the
 *   notifications ask, which works without installing there).
 *
 * Installed = `display-mode: standalone` (or iOS's `navigator.standalone`):
 * the kind is `granted`.
 */
import { defineScenario, PermissionStatuses } from "@stapel/permissions-react";
import type { BrowserKindHandler, PermissionRequestResult, PermissionScenario } from "@stapel/permissions-react";

/** The kind id. */
export const PWA_INSTALL_KIND = "pwa.install";

/** Chromium's `beforeinstallprompt` event (not in the DOM lib). */
export interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ readonly outcome: "accepted" | "dismissed"; readonly platform?: string }>;
}

/** Which install path this browser has now. */
export type InstallPath =
  /** Already running as an installed app. */
  | "installed"
  /** Chromium's captured `beforeinstallprompt`: a real install dialog is one press away. */
  | "prompt"
  /** iOS / iPadOS Safari: Share → Add to Home Screen, by hand. */
  | "ios"
  /** No install path this page can drive. */
  | "unsupported";

let deferred: BeforeInstallPromptEvent | null = null;
let installedNow = false;
let capturing = false;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of [...listeners]) listener();
}

/**
 * Starts holding `beforeinstallprompt` (and suppresses Chromium's own
 * mini-infobar, so the first thing a person sees about installing is our
 * rationale). Idempotent. `PwaProvider` calls it; an app that mounts React
 * late may call it first thing in its entry module.
 */
export function captureInstallPrompt(): void {
  if (capturing || typeof window === "undefined") return;
  capturing = true;
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferred = event as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    installedNow = true;
    notify();
  });
}

/** Calls `listener` when the install path may have changed. */
export function subscribeInstall(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** True when the page runs as an installed app. */
export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  if ((navigator as Navigator & { standalone?: boolean }).standalone === true) return true;
  if (typeof window.matchMedia !== "function") return false;
  return ["standalone", "fullscreen", "minimal-ui", "window-controls-overlay"].some(
    (mode) => window.matchMedia(`(display-mode: ${mode})`).matches
  );
}

/**
 * iOS / iPadOS Safari (not Chrome or Firefox on iOS, which cannot add to the
 * home screen with a web app manifest before iOS 16.4 and still route it
 * through Safari's share sheet). iPadOS reports itself as a Mac with touch.
 */
export function isIosSafari(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  const ios = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const safari = /Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|YaBrowser/.test(ua);
  return ios && safari;
}

/** The install path now. */
export function installPath(): InstallPath {
  if (installedNow || isStandalone()) return "installed";
  if (deferred !== null) return "prompt";
  if (isIosSafari()) return "ios";
  return "unsupported";
}

/** Test seam: forget what was captured. */
export function resetInstallCapture(): void {
  deferred = null;
  installedNow = false;
  notify();
}

/**
 * The `pwa.install` handler for the browser permission platform. The request
 * calls `prompt()` synchronously — inside the click on our rationale's main
 * button, which is the gesture Chromium requires.
 */
export function pwaInstallHandler(): BrowserKindHandler {
  return {
    status: () => {
      const path = installPath();
      if (path === "installed") return Promise.resolve(PermissionStatuses.granted());
      if (path === "unsupported") return Promise.resolve(PermissionStatuses.unsupported("no_such_permission"));
      return Promise.resolve(PermissionStatuses.canAsk);
    },
    request: () => {
      const event = deferred;
      if (event === null) {
        // iOS: the instructions were the ask; nothing to request. Not a refusal.
        const path = installPath();
        return Promise.resolve<PermissionRequestResult>({
          status:
            path === "installed"
              ? PermissionStatuses.granted()
              : path === "unsupported"
                ? PermissionStatuses.unsupported("no_such_permission")
                : PermissionStatuses.canAsk,
          prompted: false,
        });
      }
      deferred = null;
      const shown = event.prompt();
      return shown
        .then(() => event.userChoice)
        .then(
          (choice): PermissionRequestResult =>
            choice.outcome === "accepted"
              ? { status: PermissionStatuses.granted(), prompted: true }
              : { status: PermissionStatuses.canAsk, prompted: true },
          (): PermissionRequestResult => ({ status: PermissionStatuses.canAsk, prompted: false })
        )
        .finally(notify);
    },
  };
}

/** What {@link pwaInstallScenario} takes. */
export interface InstallScenarioOptions {
  /** Default `"pwa.install"`; give each entry point its own id (its own cooldown). */
  readonly id?: string;
  /** Default `"opportunistic"`: an install offer is a nudge, not a gate. */
  readonly purpose?: "essential" | "opportunistic";
  /** Copy key prefix; default `pwa.install`, or `pwa.install.ios` on iOS Safari. */
  readonly texts?: string;
  readonly maxAsks?: number;
}

/**
 * The install scenario for this browser. On iOS Safari its copy is the
 * Share → Add to Home Screen instructions.
 */
export function pwaInstallScenario(options: InstallScenarioOptions = {}): PermissionScenario {
  return defineScenario({
    id: options.id ?? "pwa.install",
    kind: PWA_INSTALL_KIND,
    purpose: options.purpose ?? "opportunistic",
    texts: options.texts ?? (isIosSafari() ? "pwa.install.ios" : "pwa.install"),
    icon: PWA_INSTALL_KIND,
    ...(options.maxAsks !== undefined ? { maxAsks: options.maxAsks } : {}),
  });
}
