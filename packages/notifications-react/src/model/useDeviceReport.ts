/**
 * `useDeviceReport` — mounts the device report (`model/deviceReport.ts`) for
 * the signed-in account and wires the browser's triggers to it:
 *
 * | Trigger | Browser signal |
 * |---|---|
 * | sign-in | `accountKey` goes from null (or another account) to this one — sent even when fresh |
 * | start | the first mount for an account already signed in — sent once per page load even when fresh |
 * | foreground | `visibilitychange` to visible, `pageshow` from the back/forward cache — also covers "came back from the browser's settings" |
 * | permission | the Permissions API's `change` on `notifications`, where the browser has it |
 * | subscribed | the `stapel:push-subscribed` window event `@stapel/pwa` dispatches after a grant and a subscription — clears this account's opt-out and reports at once |
 * | token | a token that differs from the acknowledged one is a different report, so it is sent at the next trigger (the web has no rotation event; the FCM SDK refreshes inside `getToken`) |
 *
 * Mount it once, high in the signed-in tree. `unregister()` is the half to
 * call BEFORE signing out (the request needs the session that is about to
 * end); the server also drops session-bound rows when the session is revoked.
 * A sign-out that fails after it must call `resume()`: in development, a
 * trigger answered `stopped` more than five seconds after `unregister()`,
 * while the same account is still mounted, logs a warning
 * once.
 */
import { useCallback, useEffect, useRef } from "react";
import { getAuthSeam, isDevBuild, toStapelApiError } from "@stapel/core";
import type { Platform, PushPermission } from "../api/types.js";
import type { NotificationsApi } from "../api/notificationsApi.js";
import { useNotificationsApi } from "./context.js";
import {
  browserLocale,
  browserNotificationPermission,
  createDeviceReporter,
  pushInstallationId,
  pushOptedOut,
  setPushOptedOut,
} from "./deviceReport.js";
import type {
  DeviceReportOutcome,
  DeviceReporter,
  DeviceReportTrigger,
  ReportStorage,
} from "./deviceReport.js";

/**
 * The window event `@stapel/pwa` dispatches once `enablePush` (also
 * `offerPush`, `getPushToken`, the launch offer) has a granted permission and
 * a subscription. A string contract, so neither package depends on the other.
 */
export const PUSH_SUBSCRIBED_EVENT = "stapel:push-subscribed";

/** What {@link useDeviceReport} takes. */
export interface UseDeviceReportOptions {
  /** The signed-in account (its id); null while signed out — nothing is reported. */
  readonly accountKey: string | null;
  /** The token this device already holds, or null. Must not prompt (`pushTokenSeams().currentToken`, `fcmTokenSeams().currentToken`). */
  readonly currentToken: () => Promise<string | null>;
  /**
   * Deletes the token at the push provider (`fcmTokenSeams().deleteToken`).
   * When given, `unregister()` calls it after the server let go of the
   * installation, as the server's sign-out sequence says. The browser then
   * holds no subscription, so the next account here starts with push off
   * until it turns it on. Omit it to keep the subscription for the next
   * account (the switch never deletes it: one account's "off" is not
   * another's).
   */
  readonly deleteToken?: () => Promise<unknown>;
  /** The permission now. Default `Notification.permission`. */
  readonly permission?: () => PushPermission;
  /** Default `"web"`. */
  readonly platform?: Platform;
  /** The app's version string, sent as `app_version`. */
  readonly appVersion?: string;
  /** Default the browser's language; pass the app's UI locale when it has its own. */
  readonly locale?: () => string | undefined;
  /**
   * The session marker the acknowledgement is keyed by. Default the `sid`
   * claim of the access token the registered auth seam hands out (null in
   * cookie mode, where every page load reports anyway).
   */
  readonly sessionKey?: () => string | null | undefined | Promise<string | null | undefined>;
  /** Default {@link pushInstallationId}. */
  readonly deviceId?: string;
  readonly freshForMs?: number;
  /** Read when the reporter is built (per account); a new array each render is fine. */
  readonly retryDelaysMs?: readonly number[];
  /** Default `localStorage`; null keeps acknowledgements in memory. Read when the reporter is built (per account). */
  readonly storage?: ReportStorage | null;
  /** Every outcome, for a host that logs them. Never needed for correctness. */
  readonly onOutcome?: (outcome: DeviceReportOutcome, trigger: DeviceReportTrigger) => void;
}

/** How {@link DeviceReportHandle.unregister} ended. */
export type DeviceUnregisterOutcome =
  /** The server removed this installation's rows. */
  | "removed"
  /** The server held none for this account. */
  | "absent"
  /** The server could not be reached or refused; its session-bound rows still go with the session. */
  | "failed";

/** What {@link useDeviceReport} returns. */
export interface DeviceReportHandle {
  /** Reports now, ignoring the freshness window (after enabling push, say). */
  report(): Promise<DeviceReportOutcome>;
  /**
   * Call it BEFORE signing out. Stops the reports and waits for the one in
   * flight, removes every row of this installation for the account
   * (`POST devices/unregister/ {device_id}`; a server without that route
   * gets the token-keyed `DELETE`), forgets the acknowledgement and, with
   * `deleteToken`, deletes the token at the provider. Never rejects. The
   * reports stay stopped: a sign-out that is cancelled or fails calls
   * {@link resume}; a new account (or the same one signing in again) gets a
   * fresh reporter anyway.
   */
  unregister(): Promise<DeviceUnregisterOutcome>;
  /** Takes reports again after {@link unregister} (the sign-out did not happen). */
  resume(): void;
}

let reportingAccount: string | null = null;
let reportingReporter: DeviceReporter | null = null;

/** The account the mounted {@link useDeviceReport} reports for, or null. */
export function deviceReportAccount(): string | null {
  return reportingAccount;
}

/** Resolves once the mounted report's request in flight, if any, has settled. */
export function deviceReportSettled(): Promise<void> {
  return reportingReporter?.settled() ?? Promise.resolve();
}

/** How long after `unregister()` a stopped trigger is taken for the sign-out itself, not a forgotten `resume()`. */
const RESUME_GRACE_MS = 5_000;

function base64UrlJson(segment: string): unknown {
  const padded = segment.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(segment.length / 4) * 4, "=");
  return JSON.parse(atob(padded)) as unknown;
}

/** The `sid` claim of the auth seam's access token, or null (cookie mode, an opaque token, no claim). */
export async function authSeamSessionKey(): Promise<string | null> {
  try {
    const token = await getAuthSeam()?.getToken();
    const payload = typeof token === "string" ? token.split(".")[1] : undefined;
    if (payload === undefined) return null;
    const claims = base64UrlJson(payload);
    if (typeof claims !== "object" || claims === null) return null;
    const sid = (claims as { sid?: unknown }).sid;
    return typeof sid === "string" && sid !== "" ? sid : null;
  } catch {
    return null;
  }
}

/**
 * Removes this installation's rows: by installation id, else (a server
 * without `devices/unregister/`) by the token the browser holds.
 */
export async function unregisterInstallation(
  api: NotificationsApi,
  deviceId: string,
  currentToken: () => Promise<string | null>
): Promise<DeviceUnregisterOutcome> {
  try {
    await api.unregisterInstallation(deviceId);
    return "removed";
  } catch (thrown) {
    const error = toStapelApiError(thrown);
    if (error.code === "error.404.device_not_found") return "absent";
    if (error.status !== 404 && error.status !== 405) return "failed";
  }
  let token: string | null;
  try {
    token = await currentToken();
  } catch {
    token = null;
  }
  if (token === null || token === "") return "failed";
  try {
    await api.unregisterDevice(token);
    return "removed";
  } catch (thrown) {
    return toStapelApiError(thrown).status === 404 ? "absent" : "failed";
  }
}

/** Reports this device's push state to the server, on every trigger. */
export function useDeviceReport(options: UseDeviceReportOptions): DeviceReportHandle {
  const api = useNotificationsApi();
  const { accountKey, platform, appVersion, freshForMs } = options;
  const deviceId = options.deviceId;

  // Seams are usually inline arrows and literals: read through a ref so a
  // re-render of the host does not rebuild the reporter (and drop a pending
  // retry).
  const seams = useRef(options);
  seams.current = options;

  const reporterRef = useRef<DeviceReporter | null>(null);
  // The account the last report ran for, and whether this mount has seen
  // the signed-out state: either makes the next account a sign-in.
  const previousAccount = useRef<string | null>(null);
  const sawSignedOut = useRef(false);
  // When unregister() stopped the current reporter (null: running), and
  // whether the forgotten-resume warning was already given.
  const drainedAt = useRef<number | null>(null);
  const warned = useRef(false);

  useEffect(() => {
    if (accountKey === null) {
      previousAccount.current = null;
      sawSignedOut.current = true;
      return undefined;
    }
    const { storage, retryDelaysMs } = seams.current;
    const reporter = createDeviceReporter({
      send: (report) => api.reportDevice(report),
      snapshot: async () => {
        const permission = (seams.current.permission ?? browserNotificationPermission)();
        const optedOut = await pushOptedOut(accountKey, storage === undefined ? undefined : storage);
        const token = optedOut || permission !== "granted" ? null : await seams.current.currentToken();
        return { token, permission };
      },
      accountKey,
      sessionKey: () => (seams.current.sessionKey ?? authSeamSessionKey)(),
      ...(deviceId !== undefined ? { deviceId } : {}),
      ...(platform !== undefined ? { platform } : {}),
      ...(appVersion !== undefined ? { appVersion } : {}),
      locale: () => (seams.current.locale ?? browserLocale)(),
      ...(freshForMs !== undefined ? { freshForMs } : {}),
      ...(retryDelaysMs !== undefined ? { retryDelaysMs } : {}),
      ...(storage !== undefined ? { storage } : {}),
      onOutcome: (outcome, trigger) => {
        const since = drainedAt.current;
        if (
          outcome.type === "stopped" &&
          since !== null &&
          reporterRef.current === reporter &&
          Date.now() - since >= RESUME_GRACE_MS &&
          !warned.current &&
          isDevBuild()
        ) {
          warned.current = true;
          console.warn(
            "useDeviceReport: a report was skipped because unregister() stopped the reports, and the same account is still signed in. A sign-out that failed or was cancelled must call resume()."
          );
        }
        seams.current.onOutcome?.(outcome, trigger);
      },
    });
    reporterRef.current = reporter;
    reportingReporter = reporter;
    drainedAt.current = null;
    reportingAccount = accountKey;
    const signedInNow =
      sawSignedOut.current || (previousAccount.current !== null && previousAccount.current !== accountKey);
    previousAccount.current = accountKey;
    sawSignedOut.current = false;
    void reporter.report(signedInNow ? "sign_in" : "start");

    const onVisibility = (): void => {
      if (document.visibilityState === "visible") void reporter.report("foreground");
    };
    const onPageShow = (event: PageTransitionEvent): void => {
      if (event.persisted) void reporter.report("foreground");
    };
    const onSubscribed = (): void => {
      void setPushOptedOut(false, accountKey, storage === undefined ? undefined : storage).then(() =>
        reporter.report("manual")
      );
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener(PUSH_SUBSCRIBED_EVENT, onSubscribed);

    let permissionStatus: PermissionStatus | null = null;
    let live = true;
    const query = typeof navigator === "undefined" ? undefined : navigator.permissions?.query.bind(navigator.permissions);
    if (query !== undefined) {
      query({ name: "notifications" }).then(
        (status) => {
          if (!live) return;
          permissionStatus = status;
          status.onchange = () => {
            void reporter.report("permission");
          };
        },
        () => undefined
      );
    }

    return () => {
      live = false;
      reporter.dispose();
      if (reporterRef.current === reporter) reporterRef.current = null;
      if (reportingReporter === reporter) reportingReporter = null;
      if (reportingAccount === accountKey) reportingAccount = null;
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener(PUSH_SUBSCRIBED_EVENT, onSubscribed);
      if (permissionStatus !== null) permissionStatus.onchange = null;
    };
  }, [api, accountKey, deviceId, platform, appVersion, freshForMs]);

  const report = useCallback((): Promise<DeviceReportOutcome> => {
    const reporter = reporterRef.current;
    return reporter === null ? Promise.resolve({ type: "stopped" }) : reporter.report("manual");
  }, []);

  const unregister = useCallback(async (): Promise<DeviceUnregisterOutcome> => {
    const reporter = reporterRef.current;
    if (reporter !== null) {
      await reporter.drain();
      drainedAt.current = Date.now();
    }
    const { storage } = seams.current;
    const installation =
      reporter !== null
        ? await reporter.installationId()
        : (seams.current.deviceId ?? (await pushInstallationId(storage === undefined ? undefined : storage)));
    const outcome = await unregisterInstallation(api, installation, () => seams.current.currentToken());
    if (outcome === "failed") return outcome;
    await reporter?.forget();
    const deleteToken = seams.current.deleteToken;
    if (deleteToken !== undefined) {
      try {
        await deleteToken();
      } catch {
        /* the provider's copy expires on its own; the server already let go */
      }
    }
    return outcome;
  }, [api]);

  const resume = useCallback((): void => {
    drainedAt.current = null;
    reporterRef.current?.resume();
  }, []);

  return { report, unregister, resume };
}
