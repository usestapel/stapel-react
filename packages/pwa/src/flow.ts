/**
 * The push flow's state machine, readable without running it:
 *
 * | Where | `pushStep()` | What the app does |
 * |---|---|---|
 * | iOS / iPadOS Safari in a tab | `install` | the install instructions (Share → Add to Home Screen); nothing to ask — there is no web push in a Safari tab |
 * | the installed app, never asked | `ask` | on its first launch, signed in: our rationale, then the browser's prompt from that tap (`useOfferPushOnLaunch`) |
 * | a desktop browser, never asked | `ask` | after the first meaningful action, not at launch (`offerPush`) |
 * | an Android tab with an install prompt, never asked | `ask` | `enablePush` offers installing first; declined, it goes on to the ask |
 * | refused | `denied` | the settings screen says where to turn it back on; the device reports `permission: denied` |
 * | allowed | `granted` | subscribe and register (no prompt) |
 * | no Push API, no Notification, no service worker | `unsupported` | nothing |
 */
import { installPath } from "./install.js";
import { pushSupported } from "./push.js";

/** Where the push flow stands on this device. */
export type PushStep = "unsupported" | "install" | "ask" | "denied" | "granted";

/** Where the push flow stands now. Never prompts. */
export function pushStep(): PushStep {
  if (installPath() === "ios") return "install";
  if (typeof Notification === "undefined" || !pushSupported()) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  if (Notification.permission === "granted") return "granted";
  return "ask";
}

/** Android (phone or tablet), from the user agent. */
export function isAndroid(): boolean {
  return typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);
}

/** The endings of `enablePush` that do not produce a token. */
export type PushFlowEnding =
  | { readonly type: "off" }
  | { readonly type: "unsupported" }
  | { readonly type: "needs_install" }
  | { readonly type: "installed" }
  | { readonly type: "not_granted"; readonly outcome: { readonly type: string } }
  | { readonly type: "subscribe_failed"; readonly error: unknown };

function named(name: string, message: string): Error {
  const error = new Error(message);
  error.name = name;
  return error;
}

/**
 * The rejection a token source throws for an ending, named the way
 * notifications-react's `<DeviceRegistration>` tells them apart:
 * `NotAllowedError` (refused in the browser), `AbortError` (our rationale
 * closed, the ask suppressed, or the app just installed — nothing to say),
 * `PushNeedsInstallError` (iOS Safari in a tab), `NotSupportedError`; a
 * failed subscription rethrows its own error: the push service's, or
 * `ServiceWorkerNotActiveError` when no service worker got active in time.
 */
export function pushFlowError(ending: PushFlowEnding): unknown {
  switch (ending.type) {
    case "needs_install":
      return named("PushNeedsInstallError", "Web push needs the app added to the home screen");
    case "not_granted":
      return ending.outcome.type === "denied" || ending.outcome.type === "settings_opened"
        ? named("NotAllowedError", "Notifications are not allowed for this site")
        : named("AbortError", "The notifications prompt was closed");
    case "installed":
      return named("AbortError", "The app was installed; its first launch asks for notifications");
    case "subscribe_failed":
      return ending.error;
    case "off":
    case "unsupported":
      return named("NotSupportedError", "Web push is not available here");
  }
}
