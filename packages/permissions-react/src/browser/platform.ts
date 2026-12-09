/**
 * The browser's half of the layer: `PermissionPlatform` over the Web APIs.
 *
 * The quirks below were learned in `@stapel/core`'s `usePermission` and are
 * kept here, kind by kind:
 *
 *  1. **"Not yet asked" is not "no".** `can_ask` and `unsupported` are not
 *     refusals and must not be rendered as one.
 *  2. **`denied` is terminal.** The browser will not prompt again; calling
 *     `getUserMedia` harder does nothing. Only the site settings change it,
 *     and no API opens them (`openSettings` answers false).
 *  3. **The Permissions API is not everywhere.** Safari answers
 *     `permissions.query({ name: "camera" })` with a `TypeError` (older
 *     versions); Firefox knows `geolocation` and `notifications` but not the
 *     media names. Without an answer the status is `can_ask` — unless the
 *     layer remembers that the browser refused (`previous === "final"`), which
 *     is exactly why the layer keeps the browser's last answer per kind.
 *  4. **The prompt is a side effect of the capability call.** There is no
 *     "request permission" API for geolocation or media: the prompt appears
 *     because a position or a stream was asked for. The request makes the
 *     smallest such call and throws the result away (a camera stream is
 *     stopped at once: a live track keeps the recording light on).
 *  5. **An unanswered prompt never calls back.** The Geolocation spec stops
 *     its `timeout` while the decision is pending, so a prompt swiped away
 *     leaves `getCurrentPosition` hanging for as long as the page is open.
 *     Every request is raced against `decisionTimeoutMs`, applied ONLY while
 *     the Permissions API still says the question is open — a slow GPS fix
 *     after a real "allow" is never cut short.
 *  6. **Browsers only prompt inside a user gesture.** Each request calls the
 *     browser API synchronously, before its first `await`, so the click on
 *     the prompt's primary button is the gesture.
 *  7. **An insecure origin cannot ask at all.** Every kind here needs a secure
 *     context; on plain http the status is `misconfigured(["secure-context"])`
 *     — an app bug named, rather than a refusal nobody gave.
 *  8. **A frame's Permissions-Policy can forbid a feature.** Where the
 *     browser exposes the policy (Chromium), a forbidden feature is
 *     `restricted`: neither a prompt nor the person's settings would help.
 *  9. **A media grant the page received holds for the page.** Once
 *     `getUserMedia` succeeded for a kind, its status is `granted` until the
 *     Permissions API says `denied` (the in-page grant is then forgotten).
 *     Chrome's "allow this time" and Firefox's unremembered grant keep
 *     answering `prompt`, and Safari has no media answer at all; without this
 *     a recorder would ask on every start or never start.
 */
import type { PermissionKind } from "../model/kinds.js";
import { PermissionKinds } from "../model/kinds.js";
import type { PermissionPlatform, PermissionRequestResult } from "../model/platform.js";
import { PermissionStatuses } from "../model/status.js";
import type { PermissionStatus, SystemAnswer } from "../model/status.js";

/** One kind's browser handler. Register app kinds with the same shape. */
export interface BrowserKindHandler {
  /** The status now, without prompting. */
  status(previous: SystemAnswer | null): Promise<PermissionStatus>;
  /** Ask the browser. MUST call the browser API before the first `await` (rule 6). */
  request(previous: SystemAnswer | null): Promise<PermissionRequestResult>;
}

/** What {@link browserPermissionPlatform} takes. */
export interface BrowserPlatformOptions {
  /** App kinds (or replacements of the predefined ones), by kind id. */
  readonly handlers?: Readonly<Record<PermissionKind, BrowserKindHandler>>;
  /** How long an unanswered browser prompt is waited on (rule 5). Default 20 s. */
  readonly decisionTimeoutMs?: number;
}

/** The browser platform, with {@link BrowserPermissionPlatform.register} for kinds added later. */
export interface BrowserPermissionPlatform extends PermissionPlatform {
  /** Adds (or replaces) the handler of `kind`. */
  register(kind: PermissionKind, handler: BrowserKindHandler): void;
}

type QueryState = "granted" | "denied" | "prompt";

const NO_SUCH: PermissionStatus = PermissionStatuses.unsupported("no_such_permission");
const INSECURE: PermissionStatus = PermissionStatuses.misconfigured(["secure-context"]);
const GRANTED: PermissionStatus = PermissionStatuses.granted();

function nav(): Navigator | undefined {
  return typeof navigator === "undefined" ? undefined : navigator;
}

function insecure(): boolean {
  return typeof isSecureContext !== "undefined" && !isSecureContext;
}

/** Rule 8: false only when the browser states the feature is forbidden here. */
function policyAllows(feature: string): boolean {
  if (typeof document === "undefined") return true;
  const doc = document as Document & {
    permissionsPolicy?: { allowsFeature?: (f: string) => boolean };
    featurePolicy?: { allowsFeature?: (f: string) => boolean };
  };
  const policy = doc.permissionsPolicy ?? doc.featurePolicy;
  if (typeof policy?.allowsFeature !== "function") return true;
  try {
    return policy.allowsFeature(feature);
  } catch {
    return true;
  }
}

/** The Permissions API's answer for `name`, or null when it will not say (rule 3). */
async function query(name: string): Promise<QueryState | null> {
  const permissions = (nav() as (Navigator & { permissions?: Permissions }) | undefined)?.permissions;
  if (typeof permissions?.query !== "function") return null;
  try {
    const result = await permissions.query({ name } as unknown as PermissionDescriptor);
    return result.state === "granted" || result.state === "denied" ? result.state : "prompt";
  } catch {
    return null;
  }
}

function fromQuery(state: QueryState | null, previous: SystemAnswer | null): PermissionStatus {
  if (state === "granted") return GRANTED;
  if (state === "denied") return PermissionStatuses.denied;
  if (state === "prompt") return PermissionStatuses.canAsk;
  return previous === "final" ? PermissionStatuses.denied : PermissionStatuses.canAsk;
}

/** After a refused attempt: a dismissed prompt asks again, a blocked one does not. */
async function afterRefusal(name: string): Promise<PermissionRequestResult> {
  const state = await query(name);
  if (state === "prompt") return { status: PermissionStatuses.canAsk, prompted: true };
  if (state === "granted") return { status: GRANTED, prompted: true };
  return { status: PermissionStatuses.denied, prompted: true };
}

/**
 * Rule 5: wait for the attempt, but not past the point where the browser has
 * clearly not been answered.
 */
async function bounded(
  name: string,
  attempt: Promise<PermissionRequestResult>,
  timeoutMs: number
): Promise<PermissionRequestResult> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      resolve(null);
    }, timeoutMs);
  });
  const raced = await Promise.race([attempt, deadline]);
  if (timer !== undefined) clearTimeout(timer);
  if (raced !== null) return raced;
  const state = await query(name);
  if (state === "granted") return await attempt;
  if (state === "denied") return { status: PermissionStatuses.denied, prompted: true };
  // Nobody answered: the question is still open, and that is not an answer.
  return { status: PermissionStatuses.canAsk, prompted: false };
}

function errorName(reason: unknown): string | undefined {
  const name = (reason as { name?: unknown } | null | undefined)?.name;
  return typeof name === "string" ? name : undefined;
}

function notificationsHandler(): BrowserKindHandler {
  const api = (): typeof Notification | undefined =>
    typeof Notification === "undefined" || typeof Notification.requestPermission !== "function"
      ? undefined
      : Notification;
  const read = (n: typeof Notification): PermissionStatus =>
    n.permission === "granted"
      ? GRANTED
      : n.permission === "denied"
        ? PermissionStatuses.denied
        : PermissionStatuses.canAsk;
  return {
    // `Notification.permission` rather than the Permissions API: synchronous,
    // older than it, and reliable everywhere `Notification` exists. Its absence
    // is how iOS Safari outside an installed web app says "no such thing".
    status: () => {
      if (insecure()) return Promise.resolve(INSECURE);
      const n = api();
      return Promise.resolve(n === undefined ? NO_SUCH : read(n));
    },
    request: () => {
      if (insecure()) return Promise.resolve({ status: INSECURE, prompted: false });
      const n = api();
      if (n === undefined) return Promise.resolve({ status: NO_SUCH, prompted: false });
      return new Promise<PermissionRequestResult>((resolve) => {
        const done = (answer: NotificationPermission): void => {
          resolve({
            status:
              answer === "granted"
                ? GRANTED
                : answer === "denied"
                  ? PermissionStatuses.denied
                  : PermissionStatuses.canAsk,
            prompted: true,
          });
        };
        // Old Safari takes a callback and returns undefined; the rest return a promise.
        const pending = n.requestPermission(done) as Promise<NotificationPermission> | undefined;
        if (pending !== undefined && typeof pending.then === "function") {
          pending.then(done, () => {
            resolve({ status: read(n), prompted: false });
          });
        }
      });
    },
  };
}

function mediaHandler(kind: "camera" | "microphone", timeoutMs: number): BrowserKindHandler {
  const available = (): boolean => typeof nav()?.mediaDevices?.getUserMedia === "function";
  let grantedInPage = false;
  return {
    status: async (previous) => {
      if (insecure()) return INSECURE;
      if (!available()) return NO_SUCH;
      if (!policyAllows(kind)) return PermissionStatuses.restricted;
      const state = await query(kind);
      if (state === "denied") {
        grantedInPage = false;
        return PermissionStatuses.denied;
      }
      if (grantedInPage) return GRANTED;
      return fromQuery(state, previous);
    },
    request: (previous) => {
      if (insecure()) return Promise.resolve({ status: INSECURE, prompted: false });
      const devices = nav()?.mediaDevices;
      if (devices === undefined || typeof devices.getUserMedia !== "function") {
        return Promise.resolve({ status: NO_SUCH, prompted: false });
      }
      let started: Promise<MediaStream>;
      try {
        started = devices.getUserMedia(kind === "camera" ? { video: true } : { audio: true });
      } catch (reason) {
        started = Promise.reject(reason instanceof Error ? reason : new Error(String(reason)));
      }
      const attempt = started.then(
        (stream): PermissionRequestResult => {
          for (const track of stream.getTracks()) track.stop();
          grantedInPage = true;
          return { status: GRANTED, prompted: true };
        },
        async (reason: unknown): Promise<PermissionRequestResult> => {
          const name = errorName(reason);
          if (name === "NotAllowedError" || name === "SecurityError") return afterRefusal(kind);
          // No camera on the device: absent, not refused.
          if (name === "NotFoundError" || name === "DevicesNotFoundError" || name === "OverconstrainedError") {
            return { status: NO_SUCH, prompted: false };
          }
          // In use elsewhere, a driver error: the permission may well be granted.
          return { status: fromQuery(await query(kind), previous), prompted: false };
        }
      );
      return bounded(kind, attempt, timeoutMs);
    },
  };
}

function geolocationHandler(timeoutMs: number): BrowserKindHandler {
  const available = (): boolean => typeof nav()?.geolocation?.getCurrentPosition === "function";
  return {
    status: async (previous) => {
      if (insecure()) return INSECURE;
      if (!available()) return NO_SUCH;
      if (!policyAllows("geolocation")) return PermissionStatuses.restricted;
      return fromQuery(await query("geolocation"), previous);
    },
    request: (previous) => {
      if (insecure()) return Promise.resolve({ status: INSECURE, prompted: false });
      const geo = nav()?.geolocation;
      if (geo === undefined || typeof geo.getCurrentPosition !== "function") {
        return Promise.resolve({ status: NO_SUCH, prompted: false });
      }
      // The executor runs synchronously: the position request is inside the click.
      const attempt = new Promise<PermissionRequestResult>((resolve) => {
        geo.getCurrentPosition(
          () => {
            resolve({ status: GRANTED, prompted: true });
          },
          (error) => {
            // Read as a number: the constants live on the instance (rule 3's cousin).
            if (error.code === 1) {
              void afterRefusal("geolocation").then(resolve);
              return;
            }
            // No fix or a timeout says nothing about permission.
            void query("geolocation").then((state) => {
              resolve({ status: fromQuery(state, previous), prompted: state !== "prompt" });
            });
          },
          { enableHighAccuracy: false, timeout: 10_000, maximumAge: 120_000 }
        );
      });
      return bounded("geolocation", attempt, timeoutMs);
    },
  };
}

function clipboardHandler(): BrowserKindHandler {
  const available = (): boolean => typeof nav()?.clipboard?.readText === "function";
  return {
    status: async () => {
      if (insecure()) return INSECURE;
      if (!available()) return NO_SUCH;
      const state = await query("clipboard-read");
      // Safari and Firefox gate every paste with their own affordance and
      // cannot be asked in advance: use is allowed, per use.
      return state === null ? PermissionStatuses.unsupported("undetectable") : fromQuery(state, null);
    },
    request: () => {
      if (insecure()) return Promise.resolve({ status: INSECURE, prompted: false });
      const clipboard = nav()?.clipboard;
      if (clipboard === undefined || typeof clipboard.readText !== "function") {
        return Promise.resolve({ status: NO_SUCH, prompted: false });
      }
      // The text is thrown away: the prompt was the point.
      return clipboard.readText().then(
        (): PermissionRequestResult => ({ status: GRANTED, prompted: true }),
        (reason: unknown) =>
          errorName(reason) === "NotAllowedError"
            ? afterRefusal("clipboard-read")
            : { status: PermissionStatuses.canAsk, prompted: false }
      );
    },
  };
}

function persistentStorageHandler(): BrowserKindHandler {
  const storage = (): StorageManager | undefined => {
    const s = nav()?.storage;
    return typeof s?.persist === "function" ? s : undefined;
  };
  return {
    status: async () => {
      if (insecure()) return INSECURE;
      const s = storage();
      if (s === undefined) return NO_SUCH;
      try {
        if (typeof s.persisted === "function" && (await s.persisted())) return GRANTED;
      } catch {
        /* fall through to the query */
      }
      return fromQuery(await query("persistent-storage"), null);
    },
    request: () => {
      if (insecure()) return Promise.resolve({ status: INSECURE, prompted: false });
      const s = storage();
      if (s === undefined) return Promise.resolve({ status: NO_SUCH, prompted: false });
      // Firefox prompts; Chromium decides by itself (engagement, installation)
      // and answers false without a prompt — which is not a refusal.
      return s.persist().then(
        async (persisted): Promise<PermissionRequestResult> => {
          if (persisted) return { status: GRANTED, prompted: true };
          const state = await query("persistent-storage");
          return state === "denied"
            ? { status: PermissionStatuses.denied, prompted: true }
            : { status: PermissionStatuses.canAsk, prompted: false };
        },
        (): PermissionRequestResult => ({ status: PermissionStatuses.canAsk, prompted: false })
      );
    },
  };
}

/**
 * The web `PermissionPlatform`: the six predefined kinds plus whatever the app
 * registers. A kind with no handler is `unsupported(no_such_permission)` — data,
 * never a throw.
 */
export function browserPermissionPlatform(options: BrowserPlatformOptions = {}): BrowserPermissionPlatform {
  const timeoutMs = options.decisionTimeoutMs ?? 20_000;
  const handlers = new Map<PermissionKind, BrowserKindHandler>([
    [PermissionKinds.notifications, notificationsHandler()],
    [PermissionKinds.camera, mediaHandler("camera", timeoutMs)],
    [PermissionKinds.microphone, mediaHandler("microphone", timeoutMs)],
    [PermissionKinds.geolocation, geolocationHandler(timeoutMs)],
    [PermissionKinds.clipboardRead, clipboardHandler()],
    [PermissionKinds.persistentStorage, persistentStorageHandler()],
  ]);
  for (const [kind, handler] of Object.entries(options.handlers ?? {})) handlers.set(kind, handler);
  return {
    register(kind, handler) {
      handlers.set(kind, handler);
    },
    status(kind, previous) {
      const handler = handlers.get(kind);
      if (handler === undefined) return Promise.resolve(NO_SUCH);
      return handler.status(previous).catch(() => NO_SUCH);
    },
    request(kind, previous) {
      const handler = handlers.get(kind);
      if (handler === undefined) return Promise.resolve({ status: NO_SUCH, prompted: false });
      return handler.request(previous).catch(() => ({ status: PermissionStatuses.canAsk, prompted: false }));
    },
    openSettings() {
      return Promise.resolve(false);
    },
  };
}
