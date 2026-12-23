/**
 * `usePushPermission` — may this device show notifications, and the one call
 * that asks. Nothing here prompts on mount: `request()` does, and only while
 * the question is still open.
 *
 * `denied` (refused, the browser will not ask again) and `unsupported` (no
 * Notification API, no service worker, no Push API) are separate statuses. An
 * iOS browser tab has no Push API, so it is `unsupported`; pass `pushStep`
 * from `@stapel/pwa` to have it told apart as `needs_install`.
 *
 * The status is re-read when the page becomes visible again, on the
 * Permissions API's `change`, and after every `request()`.
 */
import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import { usePermission } from "@stapel/core";
import type { PushPermission } from "../api/types.js";
import { browserNotificationPermission } from "../model/deviceReport.js";
import { classifyPushFailure } from "../model/pushFailure.js";
import { PUSH_SUBSCRIBED_EVENT } from "../model/useDeviceReport.js";

export type PushPermissionStatus =
  /** Server render and the hydration pass: not read yet. */
  | "unknown"
  /** No Notification API, service worker or Push API here. */
  | "unsupported"
  /** Push works once the app is on the home screen (only with `pushStep`). */
  | "needs_install"
  /** Not asked yet: `request()` shows the browser's prompt. */
  | "prompt"
  /** Refused; only the browser's settings change it. */
  | "denied"
  | "granted";

export interface UsePushPermissionOptions {
  /** The permission now. Default `Notification.permission`. Must not prompt. */
  readonly permission?: () => PushPermission;
  /**
   * Replaces the browser's own prompt — a rationale shown first, a native
   * bridge. Called only from {@link PushPermissionBag.request}.
   */
  readonly requestPermission?: () => Promise<PushPermission>;
  /** `false`: push cannot work here. `true`: it can, skip the browser check
   * (a native shell). Default: checked. */
  readonly supported?: boolean;
  /** `pushStep` from `@stapel/pwa`: tells `needs_install` from `unsupported`. */
  readonly pushStep?: () => "unsupported" | "install" | "ask" | "denied" | "granted";
}

export interface PushPermissionBag {
  readonly status: PushPermissionStatus;
  /** The prompt is open. */
  readonly asking: boolean;
  /**
   * Ask. Prompts only while the status is `prompt`; otherwise resolves with
   * the status as it is. A call while the prompt is open joins it. Never
   * rejects.
   */
  request(): Promise<PushPermissionStatus>;
  /** Re-read the status. */
  refresh(): void;
}

function webPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof Notification !== "undefined" &&
    typeof navigator !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window
  );
}

function fromPermission(permission: PushPermission): PushPermissionStatus {
  return permission === "unknown" ? "prompt" : permission;
}

function readStatus(options: UsePushPermissionOptions): PushPermissionStatus {
  if (options.supported === false) return "unsupported";
  if (options.pushStep !== undefined) {
    const step = options.pushStep();
    return step === "install" ? "needs_install" : step === "ask" ? "prompt" : step;
  }
  if (options.supported === undefined && !webPushSupported()) return "unsupported";
  return fromPermission((options.permission ?? browserNotificationPermission)());
}

// Every mounted hook re-reads together, so two of them never disagree.
const listeners = new Set<() => void>();
function announce(): void {
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  let live = true;
  let status: PermissionStatus | undefined;
  document.addEventListener("visibilitychange", listener);
  window.addEventListener("pageshow", listener);
  window.addEventListener(PUSH_SUBSCRIBED_EVENT, listener);
  navigator.permissions?.query({ name: "notifications" }).then(
    (result) => {
      if (!live) return;
      status = result;
      // Not `onchange`: the device report owns that slot on its own object.
      result.addEventListener?.("change", listener);
    },
    () => undefined
  );
  return () => {
    live = false;
    listeners.delete(listener);
    document.removeEventListener("visibilitychange", listener);
    window.removeEventListener("pageshow", listener);
    window.removeEventListener(PUSH_SUBSCRIBED_EVENT, listener);
    status?.removeEventListener?.("change", listener);
  };
}

const unread = (): PushPermissionStatus => "unknown";

export function usePushPermission(options: UsePushPermissionOptions = {}): PushPermissionBag {
  const status = useSyncExternalStore(subscribe, () => readStatus(options), unread);
  const { request: ask } = usePermission("notifications");
  const [asking, setAsking] = useState(false);

  // Seams are usually inline: read through a ref so `request` stays stable.
  const seams = useRef(options);
  seams.current = options;
  const open = useRef<Promise<PushPermissionStatus> | null>(null);

  const request = useCallback((): Promise<PushPermissionStatus> => {
    if (open.current !== null) return open.current;
    const now = readStatus(seams.current);
    if (now !== "prompt") return Promise.resolve(now);
    setAsking(true);
    const attempt = (async (): Promise<PushPermissionStatus> => {
      try {
        const own = seams.current.requestPermission;
        if (own !== undefined) return fromPermission(await own());
        const answer = await ask();
        return answer === "unknown" ? "prompt" : answer;
      } catch (thrown) {
        const reason = classifyPushFailure(thrown);
        return reason === null || reason === "token_unavailable" ? readStatus(seams.current) : reason;
      }
    })().finally(() => {
      open.current = null;
      setAsking(false);
      announce();
    });
    open.current = attempt;
    return attempt;
  }, [ask]);

  return { status, asking, request, refresh: announce };
}
