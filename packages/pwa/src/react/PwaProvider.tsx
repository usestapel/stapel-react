/**
 * The runtime switch. `<PwaProvider enabled>` registers the service worker,
 * captures the install prompt and teaches the permissions layer the
 * `pwa.install` kind. Without `enabled` (the default) it does none of that:
 * an app opts in, and a flag can turn it off again without a rebuild.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { ReactElement, ReactNode } from "react";
import {
  allowsUse,
  defineScenario,
  PermissionKinds,
  registerPermissionKind,
  registerPermissionsFloor,
  usePermissions,
} from "@stapel/permissions-react";
import type { PermissionOutcome, PermissionScenario, Permissions } from "@stapel/permissions-react";
import { activeRegistration } from "../active.js";
import { pwaI18nBundleEn } from "../i18n/keys.js";
import {
  captureInstallPrompt,
  installPath,
  isStandalone,
  PWA_INSTALL_KIND,
  pwaInstallHandler,
  pwaInstallScenario,
  subscribeInstall,
} from "../install.js";
import type { InstallPath } from "../install.js";
import { pushSupported, subscribePush } from "../push.js";
import { isAndroid, pushFlowError, pushStep } from "../flow.js";
import { onPushOpen } from "../foreground.js";
import { announcePushSubscribed } from "../subscribed.js";

/** Props of {@link PwaProvider}. */
export interface PwaProviderProps {
  /** The switch. Default false: nothing is registered or captured. */
  readonly enabled?: boolean;
  /** Where the plugin emitted the service worker. Default `"/sw.js"`. */
  readonly serviceWorkerUrl?: string;
  /** The service worker's scope. Default `"/"`. */
  readonly scope?: string;
  /**
   * The app's router: a notification tap on an open window routes here
   * (`navigate(path)`), so the SPA keeps its state. Return false for a path
   * the app cannot route. Absent, false or throwing: the window navigates to
   * the tap's URL (a full load) — the tap lands either way.
   */
  readonly onPushOpen?: (path: string) => unknown;
  readonly children?: ReactNode;
}

/** What {@link PwaBag.enablePush} takes. */
export interface EnablePushOptions {
  /** The app's VAPID public key (base64url). */
  readonly vapidPublicKey: string;
  /** The token the backend registers; default the subscription's JSON (see `pushTokenSeams`). */
  readonly toToken?: (subscription: PushSubscription, registration: ServiceWorkerRegistration) => Promise<string>;
  /** Hands the token to the backend (e.g. notifications-react's register mutation). */
  readonly register?: (token: string) => Promise<void>;
  /** The notifications scenario; default `pwa.push`, essential (called from a press). */
  readonly scenario?: PermissionScenario;
  /** The install scenario used first where push needs an installed app (iOS). */
  readonly installScenario?: PermissionScenario;
  /**
   * Offer installing first where the browser holds an install prompt. Default:
   * on Android only (§ the flow: the installed app is the better home for
   * pushes there; declined or dismissed, the flow goes on to the push ask).
   * Pass false where the app offers its native build instead.
   */
  readonly installFirst?: boolean;
}

/** How {@link PwaBag.enablePush} ended. */
export type EnablePushResult =
  | { readonly type: "off" }
  /** iOS Safari in a tab: push needs the installed app; the instructions were shown. */
  | { readonly type: "needs_install"; readonly outcome: PermissionOutcome }
  /** `installFirst`: the person installed the app; its first launch asks for push. */
  | { readonly type: "installed"; readonly outcome: PermissionOutcome }
  /** The notifications ask did not end in a grant. */
  | { readonly type: "not_granted"; readonly outcome: PermissionOutcome }
  /** No web push here (no PushManager, no service worker, no Notification). */
  | { readonly type: "unsupported" }
  /**
   * Permission granted, but there is no subscription: the push service refused
   * it, or (`error.name === "ServiceWorkerNotActiveError"`) no service worker
   * got active in time.
   */
  | { readonly type: "subscribe_failed"; readonly error: unknown }
  | { readonly type: "subscribed"; readonly token: string; readonly subscription: PushSubscription };

/** What {@link usePwa} returns. */
export interface PwaBag {
  readonly enabled: boolean;
  /** The install path now, `"off"` while disabled. */
  readonly install: InstallPath | "off";
  /** The service worker registration once its worker is active; null until then. */
  readonly registration: ServiceWorkerRegistration | null;
  /** Runs the install scenario (rationale → the browser's dialog, or the iOS instructions). */
  readonly requestInstall: (scenario?: PermissionScenario) => Promise<PermissionOutcome | null>;
  /** install (where push needs it) → notifications → subscribe → register. */
  readonly enablePush: (options: EnablePushOptions) => Promise<EnablePushResult>;
  /**
   * {@link enablePush} as a token source for `<DeviceRegistration getToken>`:
   * the token, or a rejection named for the ending (`pushFlowError`).
   */
  readonly getPushToken: (options: EnablePushOptions) => Promise<string>;
  /**
   * {@link enablePush} as an OFFER (scenario `pwa.push.offer`, opportunistic):
   * "Not now" waits out its cooldown, "Don't ask again" is kept. For the
   * first meaningful action on a desktop, or the first launch of the
   * installed app (`useOfferPushOnLaunch`).
   */
  readonly offerPush: (options: EnablePushOptions) => Promise<EnablePushResult>;
}

const PUSH_SCENARIO: PermissionScenario = defineScenario({
  id: "pwa.push",
  kind: "notifications",
  purpose: "essential",
});

const PUSH_OFFER_SCENARIO: PermissionScenario = defineScenario({
  id: "pwa.push.offer",
  kind: "notifications",
  purpose: "opportunistic",
});

/** False once the registration has no worker left (it was unregistered, or its install failed). */
function hasWorker(registration: ServiceWorkerRegistration): boolean {
  return !!(registration.active || registration.installing || registration.waiting);
}

/** The direct ask on screen, per controller: a second press shares its answer. */
const asking = new WeakMap<Permissions, ReturnType<Permissions["system"]["request"]>>();

function askSystem(permissions: Permissions): ReturnType<Permissions["system"]["request"]> {
  let running = asking.get(permissions);
  if (running === undefined) {
    running = permissions.system.request(PermissionKinds.notifications).finally(() => {
      asking.delete(permissions);
    });
    asking.set(permissions, running);
  }
  return running;
}

/**
 * The notifications ask. Safari shows the browser's prompt only inside the
 * person's gesture. With our sheet in between, the gesture is the press on its
 * button and the permissions layer asks inside it. With no sheet to show, the
 * layer's `request` reads the status before it asks, so the browser is asked
 * here, before anything is awaited. Only an essential ask: an offer has
 * cooldowns for the layer to decide on.
 */
function askNotifications(permissions: Permissions, scenario: PermissionScenario): Promise<PermissionOutcome> {
  const target = scenario.surface === "inline" ? { inline: scenario.id } : "dialog";
  // `hasPromptHost` is missing from the oldest permissions layer this package accepts.
  const noSheet =
    !scenario.explain ||
    (typeof permissions.hasPromptHost === "function" && !permissions.hasPromptHost(target));
  if (
    noSheet &&
    scenario.purpose === "essential" &&
    scenario.kind === PermissionKinds.notifications &&
    typeof Notification !== "undefined" &&
    Notification.permission === "default"
  ) {
    return askSystem(permissions).then(
      (status): PermissionOutcome => ({ type: allowsUse(status) ? "granted" : "denied", status })
    );
  }
  return permissions.request(scenario);
}

const OFF: PwaBag = {
  enabled: false,
  install: "off",
  registration: null,
  requestInstall: () => Promise.resolve(null),
  enablePush: () => Promise.resolve({ type: "off" }),
  getPushToken: () => Promise.reject(pushFlowError({ type: "off" })),
  offerPush: () => Promise.resolve({ type: "off" }),
};

const PwaContext = createContext<PwaBag>(OFF);

let floorRegistered = false;

/** The switch and its runtime. */
export function PwaProvider(props: PwaProviderProps): ReactElement {
  const enabled = props.enabled ?? false;
  const permissions = usePermissions();
  const swUrl = props.serviceWorkerUrl ?? "/sw.js";
  const scope = props.scope ?? "/";
  const [registration, setRegistration] = useState<ServiceWorkerRegistration | null>(null);

  // During render, once: `beforeinstallprompt` can fire before any effect runs.
  useState(() => {
    if (enabled) captureInstallPrompt();
    return null;
  });

  useEffect(() => {
    if (!enabled) return;
    captureInstallPrompt();
    // Read the stored prompt state at mount, so that a later ask reaches the browser without a wait.
    void permissions.system.ready();
    registerPermissionKind(permissions, PWA_INSTALL_KIND, pwaInstallHandler());
    if (!floorRegistered) {
      registerPermissionsFloor(pwaI18nBundleEn);
      floorRegistered = true;
    }
  }, [enabled, permissions]);

  const registering = useRef<{
    readonly attempt: Promise<ServiceWorkerRegistration>;
    answer?: ServiceWorkerRegistration;
  } | null>(null);
  const lifetime = useRef<AbortController | null>(null);

  // One register() at a time. A failed one is forgotten, and so is one whose
  // registration has no worker left (unregistered): the next call asks again.
  const register = useCallback((): Promise<ServiceWorkerRegistration> => {
    const held = registering.current;
    if (held !== null && (held.answer === undefined || hasWorker(held.answer))) return held.attempt;
    const { signal } = (lifetime.current ??= new AbortController());
    const attempt = navigator.serviceWorker.register(swUrl, { scope });
    const current: NonNullable<typeof registering.current> = { attempt };
    registering.current = current;
    attempt.then(
      (answer) => {
        current.answer = answer;
      },
      () => undefined
    );
    activeRegistration(attempt, { timeoutMs: null, signal }).then(setRegistration, () => {
      if (registering.current === current) registering.current = null;
    });
    return attempt;
  }, [swUrl, scope]);

  useEffect(() => {
    if (!enabled || typeof navigator === "undefined" || !("serviceWorker" in navigator)) return undefined;
    if (lifetime.current?.signal.aborted) lifetime.current = null;
    void register();
    return () => {
      lifetime.current?.abort();
      registering.current = null;
    };
  }, [enabled, register]);

  // Always on while enabled: a tap is answered with or without a router.
  const routeTap = useRef(props.onPushOpen);
  routeTap.current = props.onPushOpen;
  useEffect(() => {
    if (!enabled) return undefined;
    return onPushOpen((tapped) => (routeTap.current === undefined ? false : routeTap.current(tapped)), { scope });
  }, [enabled, scope]);

  const path = useSyncExternalStore(subscribeInstall, installPath, (): InstallPath => "unsupported");

  const requestInstall = useCallback(
    async (scenario?: PermissionScenario): Promise<PermissionOutcome | null> => {
      if (!enabled) return null;
      return permissions.request(scenario ?? pwaInstallScenario());
    },
    [enabled, permissions]
  );

  const enablePush = useCallback(
    async (options: EnablePushOptions): Promise<EnablePushResult> => {
      if (!enabled) return { type: "off" };
      const path = installPath();
      if (path === "ios") {
        const outcome = await permissions.request(options.installScenario ?? pwaInstallScenario());
        return { type: "needs_install", outcome };
      }
      if (path === "prompt" && (options.installFirst ?? isAndroid())) {
        const outcome = await permissions.request(options.installScenario ?? pwaInstallScenario());
        if (outcome.type === "granted") return { type: "installed", outcome };
      }
      const outcome = await askNotifications(permissions, options.scenario ?? PUSH_SCENARIO);
      if (outcome.type !== "granted") return { type: "not_granted", outcome };
      if (outcome.status.type !== "granted" || !pushSupported()) return { type: "unsupported" };
      let reg: ServiceWorkerRegistration;
      let subscription: PushSubscription;
      try {
        reg = registration?.active
          ? registration
          : await activeRegistration(register(), { signal: lifetime.current?.signal });
        subscription = await subscribePush(reg, options.vapidPublicKey);
      } catch (error) {
        // No active worker, or the browser's push service refused (no push
        // service, a bad key, a blocked endpoint): data, not a throw — the
        // permission is still granted.
        return { type: "subscribe_failed", error };
      }
      const token = options.toToken
        ? await options.toToken(subscription, reg)
        : JSON.stringify(subscription.toJSON());
      announcePushSubscribed(token);
      if (options.register !== undefined) await options.register(token);
      return { type: "subscribed", token, subscription };
    },
    [enabled, permissions, registration, register]
  );

  const getPushToken = useCallback(
    async (options: EnablePushOptions): Promise<string> => {
      const result = await enablePush(options);
      if (result.type === "subscribed") return result.token;
      throw pushFlowError(result);
    },
    [enablePush]
  );

  const offerPush = useCallback(
    (options: EnablePushOptions): Promise<EnablePushResult> =>
      enablePush({ ...options, scenario: options.scenario ?? PUSH_OFFER_SCENARIO }),
    [enablePush]
  );

  const bag = useMemo<PwaBag>(
    () =>
      enabled
        ? { enabled, install: path, registration, requestInstall, enablePush, getPushToken, offerPush }
        : OFF,
    [enabled, path, registration, requestInstall, enablePush, getPushToken, offerPush]
  );
  return <PwaContext.Provider value={bag}>{props.children}</PwaContext.Provider>;
}

/** The PWA runtime in context (all off outside an enabled `PwaProvider`). */
export function usePwa(): PwaBag {
  return useContext(PwaContext);
}

/**
 * The installed app's first launch: once `when` holds (signed in), and only
 * when the page runs from the home screen and the browser has not been asked
 * yet, runs {@link PwaBag.offerPush} — our rationale first, its tap the one
 * that opens the browser's prompt (iOS requires exactly that), "Not now" and
 * "Don't ask again" kept by the permissions layer. Once per mount, StrictMode
 * included.
 */
export function useOfferPushOnLaunch(
  options: EnablePushOptions & { readonly when: boolean },
  onResult?: (result: EnablePushResult) => void
): void {
  const pwa = usePwa();
  const offered = useRef(false);
  const { when } = options;
  const latest = useRef({ options, onResult });
  latest.current = { options, onResult };
  useEffect(() => {
    if (offered.current || !when || !pwa.enabled || !isStandalone() || pushStep() !== "ask") return;
    offered.current = true;
    void pwa.offerPush(latest.current.options).then((result) => latest.current.onResult?.(result));
  }, [when, pwa]);
}
