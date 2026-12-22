/**
 * `useDeviceReport` — mounts the device report (`model/deviceReport.ts`) for
 * the signed-in account and wires the browser's triggers to it:
 *
 * | Trigger | Browser signal |
 * |---|---|
 * | sign-in | `accountKey` goes from null (or another account) to this one — sent even when fresh |
 * | start | the first mount for an account already signed in |
 * | foreground | `visibilitychange` to visible, `pageshow` from the back/forward cache — also covers "came back from the browser's settings" |
 * | permission | the Permissions API's `change` on `notifications`, where the browser has it |
 * | token | a token that differs from the acknowledged one is a different report, so it is sent at the next trigger (the web has no rotation event; the FCM SDK refreshes inside `getToken`) |
 *
 * Mount it once, high in the signed-in tree. `unregister()` is the half to
 * call BEFORE signing out (the request needs the session that is about to
 * end); the server also drops session-bound rows when the session is revoked.
 */
import { useCallback, useEffect, useRef } from "react";
import type { Platform, PushPermission } from "../api/types.js";
import { useNotificationsApi } from "./context.js";
import {
  browserLocale,
  browserNotificationPermission,
  createDeviceReporter,
  pushOptedOut,
} from "./deviceReport.js";
import type {
  DeviceReportOutcome,
  DeviceReporter,
  DeviceReportTrigger,
  ReportStorage,
} from "./deviceReport.js";

/** What {@link useDeviceReport} takes. */
export interface UseDeviceReportOptions {
  /** The signed-in account (its id); null while signed out — nothing is reported. */
  readonly accountKey: string | null;
  /** The token this device already holds, or null. Must not prompt (`pushTokenSeams().currentToken`, `fcmTokenSeams().currentToken`). */
  readonly currentToken: () => Promise<string | null>;
  /** The permission now. Default `Notification.permission`. */
  readonly permission?: () => PushPermission;
  /** Default `"web"`. */
  readonly platform?: Platform;
  /** The app's version string, sent as `app_version`. */
  readonly appVersion?: string;
  /** Default the browser's language; pass the app's UI locale when it has its own. */
  readonly locale?: () => string | undefined;
  /** Default {@link pushInstallationId}. */
  readonly deviceId?: string;
  readonly freshForMs?: number;
  readonly retryDelaysMs?: readonly number[];
  /** Default `localStorage`; null keeps acknowledgements in memory. */
  readonly storage?: ReportStorage | null;
  /** Every outcome, for a host that logs them. Never needed for correctness. */
  readonly onOutcome?: (outcome: DeviceReportOutcome, trigger: DeviceReportTrigger) => void;
}

/** What {@link useDeviceReport} returns. */
export interface DeviceReportHandle {
  /** Reports now, ignoring the freshness window (after enabling push, say). */
  report(): Promise<DeviceReportOutcome>;
  /**
   * Removes this device's row (by its token) and forgets the acknowledgement.
   * Call it before signing out. Never rejects: a row already gone is fine.
   */
  unregister(): Promise<void>;
}

/** Reports this device's push state to the server, on every trigger. */
export function useDeviceReport(options: UseDeviceReportOptions): DeviceReportHandle {
  const api = useNotificationsApi();
  const { accountKey, platform, appVersion, freshForMs, retryDelaysMs } = options;
  const storage = options.storage;
  const deviceId = options.deviceId;

  // Seams are usually inline arrows: read through a ref so a re-render of
  // the host does not rebuild the reporter (and drop a pending retry).
  const seams = useRef(options);
  seams.current = options;

  const reporterRef = useRef<DeviceReporter | null>(null);
  // The account the last report ran for, and whether this mount has seen
  // the signed-out state: either makes the next account a sign-in.
  const previousAccount = useRef<string | null>(null);
  const sawSignedOut = useRef(false);

  useEffect(() => {
    if (accountKey === null) {
      previousAccount.current = null;
      sawSignedOut.current = true;
      return undefined;
    }
    const reporter = createDeviceReporter({
      send: (report) => api.reportDevice(report),
      snapshot: async () => {
        const permission = (seams.current.permission ?? browserNotificationPermission)();
        const optedOut = await pushOptedOut(storage === undefined ? undefined : storage);
        const token = optedOut || permission !== "granted" ? null : await seams.current.currentToken();
        return { token, permission };
      },
      accountKey,
      ...(deviceId !== undefined ? { deviceId } : {}),
      ...(platform !== undefined ? { platform } : {}),
      ...(appVersion !== undefined ? { appVersion } : {}),
      locale: () => (seams.current.locale ?? browserLocale)(),
      ...(freshForMs !== undefined ? { freshForMs } : {}),
      ...(retryDelaysMs !== undefined ? { retryDelaysMs } : {}),
      ...(storage !== undefined ? { storage } : {}),
      onOutcome: (outcome, trigger) => seams.current.onOutcome?.(outcome, trigger),
    });
    reporterRef.current = reporter;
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
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pageshow", onPageShow);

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
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pageshow", onPageShow);
      if (permissionStatus !== null) permissionStatus.onchange = null;
    };
  }, [api, accountKey, deviceId, platform, appVersion, freshForMs, retryDelaysMs, storage]);

  const report = useCallback((): Promise<DeviceReportOutcome> => {
    const reporter = reporterRef.current;
    return reporter === null ? Promise.resolve({ type: "stopped" }) : reporter.report("manual");
  }, []);

  const unregister = useCallback(async (): Promise<void> => {
    const reporter = reporterRef.current;
    reporter?.dispose();
    await reporter?.forget();
    let token: string | null = null;
    try {
      token = await seams.current.currentToken();
    } catch {
      token = null;
    }
    if (token === null || token === "") return;
    try {
      await api.unregisterDevice(token);
    } catch {
      // 404: the row is already gone. Anything else: the server drops a
      // session-bound row when the session is revoked, so sign-out goes on.
    }
  }, [api]);

  return { report, unregister };
}
