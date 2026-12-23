/**
 * `useDeviceRegistration` / `<DeviceRegistration/>` — "is push on for THIS device?", answered by the
 * server.
 *
 * ── What was wrong, and why it was not a polish item ──────────────────────
 *
 * Until stapel-notifications 0.17.0 the device registry was write-only: a
 * client could POST a token and DELETE a token, and nothing could ask what was
 * registered. So this pair's toggle held a `useState(false)`, which meant:
 *
 *   - on every mount the switch rendered OFF whether or not this device was
 *     receiving push, and
 *   - after a reload it held no token, so turning the switch OFF sent **no
 *     request at all** while telling the person push was disabled. The server
 *     kept sending.
 *
 * `GET /devices/` closes it, and the shape below is built so the old bug
 * cannot be re-introduced: there is no boolean to set. {@link PushState} is
 * DERIVED — from the device list, from this device's fingerprint, and from
 * whether the browser would even give us a token. A write cannot move it; only
 * the invalidated read can.
 *
 * ── Finding THIS device in a list that never echoes tokens ────────────────
 *
 * The raw token is a bearer credential for one device's push channel, so the
 * list carries `token_fingerprint` (SHA-256 hex) instead. The client hashes
 * the token it already holds and matches. `currentToken()` is the seam for
 * "the token this device already holds, WITHOUT prompting" — a
 * `PushSubscription` a service worker already has, an FCM token cached by a
 * native bridge. It is optional, and a host that omits it gets the honest
 * `"unknown"` state rather than a switch drawn from a guess.
 *
 * ── The three ways this can fail, told apart ──────────────────────────────
 *
 * `denied` (the permission prompt was refused), `unsupported` (no Web Crypto —
 * an insecure origin — or the host reporting no push support at all), and an
 * ordinary API failure. Each has its own sentence beside the control. The one
 * outcome that is not allowed is the old one: a rejected promise swallowed by
 * `void handleChange(next)`, a switch that springs back, and no message.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  actionAvailable,
  actionBlocked,
  actionBlockedByFailure,
  loadStateFromQuery,
} from "@stapel/core";
import type { ActionAvailability, LoadState, StapelApiError } from "@stapel/core";
import type { DeviceListItem, DeviceTokenResponse, Platform } from "../api/types.js";
import {
  useRegisterDevice,
  useUnregisterDevice,
  useUnregisterDeviceById,
} from "../model/mutations.js";
import { useDevices } from "../model/queries.js";
import { canFingerprint, tokenFingerprint } from "../model/fingerprint.js";
import {
  browserLocale,
  browserTimezone,
  pushInstallationId,
  pushOptedOut,
  setPushOptedOut,
} from "../model/deviceReport.js";
import { deviceReportAccount, deviceReportSettled } from "../model/useDeviceReport.js";
import { classifyPushFailure } from "../model/pushFailure.js";
import type { PushBlockedReason } from "../model/pushFailure.js";
import { NOTIFICATIONS_I18N_KEYS } from "../i18n/keys.js";
import { usePushPermission } from "./usePushPermission.js";
import type { PushPermissionBag, UsePushPermissionOptions } from "./usePushPermission.js";

export type { PushBlockedReason } from "../model/pushFailure.js";

/**
 * What the push switch is allowed to say. Every arm is a state the SERVER (or
 * the browser) put us in — none of them is a local flag.
 */
export type PushState =
  /** Reading `GET /devices/`. */
  | "loading"
  /** The read failed — the switch must not claim either position. */
  | "failed"
  /** Push cannot work here at all (no Web Crypto / the host says unsupported). */
  | "unsupported"
  /** The browser refused the permission prompt. */
  | "denied"
  /** iOS Safari in a tab: push needs the app on the home screen first. */
  | "needs_install"
  /** The list was read, but this device holds no token we can match against
   * it — so we know what the ACCOUNT has and not what THIS device has. */
  | "unknown"
  /** This device is registered and being delivered to. */
  | "on"
  /** Registered, but the push provider rejected the token: it receives
   * nothing. Registered-and-silent is not "on". */
  | "inactive"
  /** This device is not registered. */
  | "off";

/** What {@link useDeviceRegistration} returns. */
export interface DeviceRegistrationBag {
  /** The one state a skin renders. Derived; never assigned. */
  readonly state: PushState;
  /** Whether the switch can be operated, and the i18n key of the reason when
   * it cannot. Available while `loading`: draw a busy switch there. */
  readonly gate: ActionAvailability;
  /** The permission alone, and the call that asks for it without registering
   * anything ({@link enable} obtains a token, which may ask by itself). */
  readonly permission: PushPermissionBag;
  /** The account's registered devices, as a load state a skin cannot
   * flatten — "no devices" and "could not ask" are different screens. */
  readonly devices: LoadState<readonly DeviceListItem[]>;
  /** This device's row, when its fingerprint matched one. */
  readonly thisDevice: DeviceListItem | null;
  /** A write is in flight (register / unregister / remove). */
  readonly busy: boolean;
  /** {@link enable} is running: the token is being obtained (a prompt may be
   * open) or the registration is in flight. */
  readonly enabling: boolean;
  /** Obtain a token (this MAY prompt) and register it with `device_id` and
   * `permission`. A repeat refreshes the same row; a call while an `enable`
   * or a `disable` is running is ignored. No-op without `getToken`. */
  enable(): void;
  /** Unregister THIS device — by row id when the list gave one, else by the
   * token this session minted. Never a silent no-op: when neither is
   * available the state is `"unknown"` and a skin must not offer the action.
   * Ignored while an `enable` or a `disable` is running. */
  disable(): void;
  /** Unregister any listed device by the id the list handed out. */
  remove(deviceId: number): void;
  /** A non-API refusal with its own sentence, else null. */
  readonly blocked: PushBlockedReason | null;
  /** The last API failure from either mutation (a localizable
   * `StapelApiError`), else null. */
  readonly error: StapelApiError | null;
  /** Re-read the device list. */
  refetch(): void;
  /** Clear the mutations' and the block's state, and release an `enable` or a
   * `disable` still running; a token that arrives for it later is dropped. */
  reset(): void;

  // ── low-level seam ────────────────────────────────────────────────────────
  /** Register (or re-bind) a bare push token for the current user, without
   * `device_id` or `permission`; prefer {@link enable}. A token already being
   * registered is not sent twice. */
  register(token: string, platform: Platform): void;
  /** Unregister a push token by value. */
  unregister(token: string): void;
  /** A register call is in flight. */
  readonly isRegistering: boolean;
  /** An unregister call is in flight. */
  readonly isUnregistering: boolean;
  /** The last successful registration echoed by the server, else null. */
  readonly registered: DeviceTokenResponse | null;
  /** Either mutation failed. */
  readonly isError: boolean;
}

export interface UseDeviceRegistrationOptions extends UsePushPermissionOptions {
  /**
   * Obtain a push token for this device — VAPID/APNs/FCM wiring is a host
   * concern, not a headless module's. MAY prompt: it is called only from
   * {@link DeviceRegistrationBag.enable}, which is a deliberate user action.
   */
  getToken?: () => Promise<string>;
  /**
   * The token this device ALREADY holds, or `null` when it holds none. Must
   * not prompt — it is called on mount, and a permission dialog nobody asked
   * for is worse than an unknown switch. Omit it and the bag reports
   * `"unknown"` after a reload instead of guessing.
   */
  currentToken?: () => Promise<string | null>;
  /** Device platform sent with the registration. Default `"web"`. */
  platform?: Platform;
  /** This installation's id, sent as `device_id` and used to find this
   * device's row (also a tokenless `denied` one). Default
   * `pushInstallationId()`, the id `useDeviceReport` sends. */
  deviceId?: string;
  /** The app's version, sent as `app_version` when push is turned on. */
  appVersion?: string;
  /**
   * The signed-in account, whose opt-out the switch records (`disable` sets
   * it before asking the server to let go of this device and restores it if
   * that fails, `enable` clears it), so the device report does not register
   * the browser's token again for this account. Default the account the
   * mounted `useDeviceReport` reports for; with neither, nothing
   * re-registers the token, so nothing is recorded.
   */
  accountKey?: string | null;
  /**
   * `false` where push cannot work (an embedded webview): the state is
   * `unsupported`. `true` skips the browser check. The hook checks by default
   * on `platform: "web"`; `<DeviceRegistration>` defaults to `true`.
   */
  supported?: boolean;
}

export interface DeviceRegistrationProps extends UseDeviceRegistrationOptions {
  children: (bag: DeviceRegistrationBag) => ReactNode;
}

/** Why the switch cannot be operated. `unknown` is a gate too: a control that
 * answers and sends no request must not be offered. */
function gateFor(state: PushState, error: unknown): ActionAvailability {
  switch (state) {
    case "unsupported":
      return actionBlocked(NOTIFICATIONS_I18N_KEYS.pushUnsupportedHint);
    case "denied":
      return actionBlocked(NOTIFICATIONS_I18N_KEYS.pushDeniedHint);
    case "needs_install":
      return actionBlocked(NOTIFICATIONS_I18N_KEYS.pushNeedsInstallHint);
    case "unknown":
      return actionBlocked(NOTIFICATIONS_I18N_KEYS.pushUnknownHint);
    case "failed":
      return actionBlockedByFailure(error);
    default:
      return actionAvailable();
  }
}

/**
 * Push on this device: the switch's state, turning it on and off, and the
 * account's devices. Renders nothing and never prompts on mount.
 *
 * ```tsx
 * const push = useDeviceRegistration({ getToken: mintToken, currentToken: readSubscription });
 * <button disabled={!push.gate.available} onClick={push.state === "on" ? push.disable : push.enable} />
 * ```
 */
export function useDeviceRegistration(
  options: UseDeviceRegistrationOptions = {}
): DeviceRegistrationBag {
  const { getToken, currentToken, appVersion, accountKey } = options;
  const platform = options.platform ?? "web";
  const supported = options.supported ?? (platform === "web" ? undefined : true);
  const permission = usePushPermission({
    ...options,
    ...(supported !== undefined ? { supported } : {}),
  });
  const [storedDeviceId, setStoredDeviceId] = useState<string | undefined>(undefined);
  const deviceId = options.deviceId ?? storedDeviceId;
  useEffect(() => {
    if (options.deviceId !== undefined) return undefined;
    let live = true;
    void pushInstallationId().then((id) => {
      if (live) setStoredDeviceId(id);
    });
    return () => {
      live = false;
    };
  }, [options.deviceId]);

  const devicesQuery = useDevices();
  const registerMutation = useRegisterDevice();
  const unregisterMutation = useUnregisterDevice();
  const removeMutation = useUnregisterDeviceById();

  // The token this device holds, once something has produced one — either
  // `currentToken()` on mount or `getToken()` on enable. `undefined` means "we
  // have not been told"; that is the `unknown` arm, not `off`.
  const [token, setToken] = useState<string | undefined>(undefined);
  const [fingerprint, setFingerprint] = useState<string | undefined>(undefined);
  // What an attempt answered; the standing reasons are derived below, so a
  // permission changed in the browser's settings shows without a reload.
  const [failure, setFailure] = useState<PushBlockedReason | null>(null);
  const blocked: PushBlockedReason | null = !canFingerprint()
    ? "unsupported"
    : (failure ??
      (permission.status === "unsupported" ||
      permission.status === "denied" ||
      permission.status === "needs_install"
        ? permission.status
        : null));
  const lastStatus = useRef(permission.status);
  useEffect(() => {
    // The refusal was lifted in the browser's settings.
    if (lastStatus.current === "denied" && permission.status !== "denied") {
      setFailure((held) => (held === "denied" ? null : held));
    }
    lastStatus.current = permission.status;
  }, [permission.status]);

  // `currentToken` is usually an inline arrow, so it is read through a ref:
  // depending on its identity would re-run the read on every render of the
  // host, which for a native bridge is a real round trip per keystroke.
  const readCurrent = useRef(currentToken);
  readCurrent.current = currentToken;

  useEffect(() => {
    const read = readCurrent.current;
    if (read === undefined) return undefined;
    let live = true;
    read().then(
      (held) => {
        if (!live) return;
        // `null` is an answer: this device holds no token, so it is OFF. It is
        // recorded as the empty string rather than left `undefined`, which
        // would be indistinguishable from "never asked".
        setToken(held ?? "");
      },
      (thrown: unknown) => {
        if (!live) return;
        setFailure(classifyPushFailure(thrown));
      }
    );
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (token === undefined || token === "") {
      setFingerprint(undefined);
      return undefined;
    }
    let live = true;
    tokenFingerprint(token).then(
      (hex) => {
        if (live) setFingerprint(hex);
      },
      () => {
        if (live) setFailure("unsupported");
      }
    );
    return () => {
      live = false;
    };
  }, [token]);

  const devices = loadStateFromQuery(devicesQuery);
  const rows = devices.status === "ready" ? devices.data : undefined;
  // By installation id first (it also finds a tokenless `denied` row, whose
  // fingerprint is ""), then by fingerprint (rows registered before ids).
  const thisDevice =
    rows === undefined
      ? null
      : (rows.find((row) => deviceId !== undefined && row.device_id === deviceId) ??
        (fingerprint !== undefined
          ? (rows.find((row) => row.token_fingerprint === fingerprint) ?? null)
          : null));

  const { mutateAsync: registerAsync } = registerMutation;
  const { refresh: refreshPermission } = permission;
  const registering = useRef(new Set<string>());
  const running = useRef<"enable" | "disable" | null>(null);
  const [enabling, setEnabling] = useState(false);
  // Bumped by every attempt and by `reset`: a resumed attempt that no longer
  // holds the current number has been abandoned.
  const attempts = useRef(0);
  const enable = useCallback((): void => {
    if (getToken === undefined || running.current !== null) return;
    running.current = "enable";
    const attempt = ++attempts.current;
    const abandoned = (): boolean => attempt !== attempts.current;
    setEnabling(true);
    setFailure(null);
    void (async () => {
      try {
        let fresh: string;
        try {
          fresh = await getToken();
        } catch (thrown) {
          if (!abandoned()) setFailure(classifyPushFailure(thrown));
          return;
        } finally {
          refreshPermission();
        }
        if (abandoned()) return;
        setToken(fresh);
        // No optimistic flip. The switch's position comes from the devices
        // read, which this mutation invalidates on success — so a registration
        // that FAILS leaves the switch where it was instead of showing ON with
        // an error underneath it.
        const account = accountKey ?? deviceReportAccount();
        if (account !== null) void setPushOptedOut(false, account);
        // Never without an id: a row registered without one is a second device
        // to the next report.
        const installation = deviceId ?? (await pushInstallationId());
        if (abandoned()) return;
        const zone = browserTimezone();
        const locale = browserLocale();
        await registerAsync({
          token: fresh,
          platform,
          state: {
            device_id: installation,
            permission: "granted",
            ...(zone !== undefined ? { timezone: zone } : {}),
            ...(locale !== undefined ? { locale } : {}),
            ...(appVersion !== undefined ? { app_version: appVersion.slice(0, 64) } : {}),
          },
        });
      } catch {
        // The failure is `error`.
      } finally {
        if (!abandoned()) {
          running.current = null;
          setEnabling(false);
        }
      }
    })();
  }, [getToken, platform, registerAsync, refreshPermission, deviceId, appVersion, accountKey]);

  // A press while the opt-out is being written (before the mutation is
  // pending, so before `busy`) is not a second removal.
  const disable = useCallback((): void => {
    if (running.current !== null) return;
    setFailure(null);
    const removal =
      thisDevice !== null
        ? () => removeMutation.mutateAsync(thisDevice.id)
        : token !== undefined && token !== ""
          ? () => unregisterMutation.mutateAsync(token)
          : null;
    if (removal === null) {
      // Neither road exists, so there is nothing honest to do. The bag is in
      // `unknown` and a skin gates the control with that reason — the one
      // thing it must never do is what the old skin did: flip the UI off,
      // send nothing, and let the server keep delivering.
      setFailure("token_unavailable");
      return;
    }
    // The browser keeps its subscription (another account here may use it);
    // without the opt-out the device report would register it again for
    // this account. It is set BEFORE the removal, and the report in flight
    // is let land first, so no report can re-register the row between the
    // server's removal and the opt-out; a failed removal restores it (the
    // row is still there, and the report keeps it truthful).
    const account = accountKey ?? deviceReportAccount();
    running.current = "disable";
    const attempt = ++attempts.current;
    void (async () => {
      const before = account !== null && (await pushOptedOut(account));
      if (account !== null) {
        await setPushOptedOut(true, account);
        await deviceReportSettled();
      }
      try {
        await removal();
      } catch {
        if (account !== null && !before) await setPushOptedOut(false, account);
      } finally {
        if (attempt === attempts.current) running.current = null;
      }
    })();
  }, [thisDevice, token, removeMutation, unregisterMutation, accountKey]);

  const remove = useCallback(
    (deviceId: number): void => {
      removeMutation.mutate(deviceId);
    },
    [removeMutation]
  );

  const busy =
    registerMutation.isPending ||
    unregisterMutation.isPending ||
    removeMutation.isPending;

  const state: PushState = ((): PushState => {
    if (blocked === "unsupported") return "unsupported";
    if (blocked === "denied") return "denied";
    if (blocked === "needs_install") return "needs_install";
    if (devices.status === "loading") return "loading";
    if (devices.status === "failed") return "failed";
    if (thisDevice !== null) {
      // A tokenless row (`permission: denied` reported without a token)
      // receives nothing: this device is off, whatever `is_active` says.
      if (thisDevice.token_fingerprint === "" || thisDevice.permission === "denied") return "off";
      return thisDevice.is_active ? "on" : "inactive";
    }
    // A token we HAVE and could fingerprint, with no matching row, is a
    // genuine "off". A token we were never given is "unknown".
    if (token === "" || fingerprint !== undefined) return "off";
    return "unknown";
  })();

  return {
    state,
    gate: gateFor(state, devices.status === "failed" ? devices.error : undefined),
    permission,
    devices,
    thisDevice,
    busy,
    enabling,
    enable,
    disable,
    remove,
    blocked,
    error:
      registerMutation.error ??
      unregisterMutation.error ??
      removeMutation.error ??
      null,
    refetch: () => {
      void devicesQuery.refetch();
    },
    reset: () => {
      attempts.current += 1;
      running.current = null;
      setEnabling(false);
      registerMutation.reset();
      unregisterMutation.reset();
      removeMutation.reset();
      setFailure(null);
      refreshPermission();
    },
    register: (value, devicePlatform) => {
      if (registering.current.has(value)) return;
      registering.current.add(value);
      registerAsync({ token: value, platform: devicePlatform })
        .catch(() => undefined) // The failure is `error`.
        .finally(() => {
          registering.current.delete(value);
        });
    },
    unregister: (value) => {
      unregisterMutation.mutate(value);
    },
    isRegistering: registerMutation.isPending,
    isUnregistering: unregisterMutation.isPending || removeMutation.isPending,
    registered: registerMutation.data ?? null,
    isError:
      registerMutation.isError ||
      unregisterMutation.isError ||
      removeMutation.isError,
  };
}

/**
 * {@link useDeviceRegistration} as a render prop.
 *
 * ```tsx
 * <DeviceRegistration getToken={mintToken} currentToken={readSubscription}>
 *   {({ state, enable, disable, busy }) => ( ... )}
 * </DeviceRegistration>
 * ```
 */
export function DeviceRegistration(props: DeviceRegistrationProps): ReactNode {
  return props.children(useDeviceRegistration({ ...props, supported: props.supported ?? true }));
}
