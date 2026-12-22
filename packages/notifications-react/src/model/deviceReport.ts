/**
 * The device report: this installation tells the server, every time it comes
 * up, what its push token is, whether the browser lets it show notifications,
 * and which time zone, language and app version it runs.
 *
 * The server keys the row by `device_id`, uses `last_seen` to prune devices
 * that stopped reporting, skips a device whose last report is `denied`, and
 * falls back on the most recently seen device's zone for quiet hours. All of
 * that is only as true as the reports are regular, so the reporter:
 *
 * - reports on every trigger the host wires (sign-in, start, return to the
 *   foreground, a permission change, a rotated token);
 * - retries a failed report with backoff (10 s, 30 s, 2 min by default), then
 *   waits for the next trigger;
 * - skips the request when the report is byte-identical to the last one the
 *   server acknowledged for this account, less than `freshForMs` ago — the
 *   refresh after that window is what keeps `last_seen` moving;
 * - reports `permission: "denied"` WITHOUT a token when the person blocked
 *   notifications, so the account can tell "installed but silent" from gone;
 * - treats a client error (4xx) as final for that exact report: a 0.34 server
 *   answers the tokenless report with 400 `{"token": [...]}`, and retrying it
 *   would only be a request storm nobody can see.
 *
 * Pure TypeScript: the React hook (`useDeviceReport`) wires the triggers, and
 * a host without React can drive {@link createDeviceReporter} itself.
 */
import { createRepository, toStapelApiError } from "@stapel/core";
import type { Repository } from "@stapel/core";
import type { DeviceReportRequest, Platform, PushPermission } from "../api/types.js";

/** What this device holds now. */
export interface DeviceSnapshot {
  /** The push token, or null when the device holds none (or push is off here). */
  readonly token: string | null;
  readonly permission: PushPermission;
}

/** Why a report was made. `sign_in` and `manual` ignore the freshness window. */
export type DeviceReportTrigger =
  | "start"
  | "sign_in"
  | "foreground"
  | "permission"
  | "token"
  | "retry"
  | "manual";

/** How one report ended. */
export type DeviceReportOutcome =
  /** The server acknowledged it (2xx). */
  | { readonly type: "sent"; readonly report: DeviceReportRequest }
  /** Identical to the last acknowledged report, within the freshness window. */
  | { readonly type: "fresh" }
  /** Nothing to report: no token and no refusal (push never enabled here, or turned off). */
  | { readonly type: "nothing" }
  /** The server refused this exact report (4xx); it is not retried until something changes. */
  | { readonly type: "refused"; readonly status: number }
  /** A transient failure; `retryIn` ms until the next attempt, null when the backoff is spent. */
  | { readonly type: "failed"; readonly status: number; readonly retryIn: number | null }
  /** The reporter was disposed. */
  | { readonly type: "stopped" };

/**
 * Where the installation id, the last acknowledgement and the switch's
 * opt-out are kept: the `get`/`set`/`del` slice of core's `Repository`.
 */
export type ReportStorage = Pick<Repository<unknown>, "get" | "set" | "del">;

/** What {@link createDeviceReporter} takes. */
export interface DeviceReporterOptions {
  /** Sends the report (`api.reportDevice`); rejects with the client's error. */
  readonly send: (report: DeviceReportRequest) => Promise<unknown>;
  /** Reads the token and permission now. Must not prompt. */
  readonly snapshot: () => Promise<DeviceSnapshot>;
  /** The signed-in account: acknowledgements are remembered per account. */
  readonly accountKey: string;
  /** This installation's id. Default {@link pushInstallationId} over `storage`. */
  readonly deviceId?: string;
  /** Default `"web"`. */
  readonly platform?: Platform;
  /** The app's version string (≤ 64 characters). */
  readonly appVersion?: string;
  /** Default {@link browserTimezone}. */
  readonly timezone?: () => string | undefined;
  /** Default {@link browserLocale}. */
  readonly locale?: () => string | undefined;
  /** Default one hour. */
  readonly freshForMs?: number;
  /** Default `[10_000, 30_000, 120_000]`. */
  readonly retryDelaysMs?: readonly number[];
  /** Where the last acknowledgement is kept. Default {@link pushStorage}; null keeps it in memory. */
  readonly storage?: ReportStorage | null;
  readonly now?: () => number;
  /** Called after every report, whatever its outcome. */
  readonly onOutcome?: (outcome: DeviceReportOutcome, trigger: DeviceReportTrigger) => void;
}

/** What {@link createDeviceReporter} returns. */
export interface DeviceReporter {
  /** Reports now (a pending retry is replaced). Never rejects. */
  report(trigger: DeviceReportTrigger): Promise<DeviceReportOutcome>;
  /** Forgets the remembered acknowledgement, so the next report is sent. */
  forget(): Promise<void>;
  /** Stops: cancels a pending retry; later reports answer `stopped`. */
  dispose(): void;
}

export const DEVICE_REPORT_FRESH_MS: number = 60 * 60 * 1000;
export const DEVICE_REPORT_RETRY_DELAYS_MS: readonly number[] = [10_000, 30_000, 120_000];

const ACK_KEY = "report";
const DEVICE_ID_KEY = "device_id";
const OPT_OUT_KEY = "opt_out";

let sharedStorage: ReportStorage | null = null;

/**
 * The default store: an app-scope `localStorage` repository
 * (`stapel:repo:notifications.push:*`). App scope because an installation id
 * must outlive a sign-out — the next account on this browser is the same
 * installation; acknowledgements carry their account, so they cannot leak.
 */
export function pushStorage(): ReportStorage {
  sharedStorage ??= createRepository<unknown>("notifications.push", { scope: "app", storage: "local" });
  return sharedStorage;
}

async function safeGet(storage: ReportStorage | null, key: string): Promise<unknown> {
  try {
    return storage === null ? undefined : await storage.get(key);
  } catch {
    return undefined;
  }
}

async function safeSet(storage: ReportStorage | null, key: string, value: unknown): Promise<void> {
  try {
    if (storage === null) return;
    if (value === undefined) await storage.del(key);
    else await storage.set(key, value);
  } catch {
    /* full or blocked: the next report is simply sent */
  }
}

/** The browser's IANA zone, or undefined when the engine cannot say. */
export function browserTimezone(): string | undefined {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return typeof zone === "string" && zone !== "" && zone.length <= 64 ? zone : undefined;
  } catch {
    return undefined;
  }
}

/** The browser's preferred language (BCP 47), or undefined. */
export function browserLocale(): string | undefined {
  const tag = typeof navigator === "undefined" ? undefined : navigator.language;
  return typeof tag === "string" && tag !== "" && tag.length <= 35 ? tag : undefined;
}

/** `Notification.permission` as a report value; `unknown` where there is no Notification API. */
export function browserNotificationPermission(): PushPermission {
  if (typeof Notification === "undefined") return "unknown";
  if (Notification.permission === "granted") return "granted";
  if (Notification.permission === "denied") return "denied";
  return "unknown";
}

function randomId(): string {
  const c: Crypto | undefined = globalThis.crypto;
  if (typeof c?.randomUUID === "function") return c.randomUUID();
  let out = "";
  for (let i = 0; i < 32; i += 1) out += Math.floor(Math.random() * 16).toString(16);
  return out;
}

const DEVICE_ID_SHAPE = /^[A-Za-z0-9\-._~:+/=]{16,255}$/;

const memoryIds = new WeakMap<object, string>();
let memoryId: string | null = null;

/**
 * This installation's stable id: generated once, kept in {@link pushStorage},
 * sent as `device_id`. A new token from the same installation then refreshes
 * its row instead of adding one, and a tokenless `denied` report has a row to
 * land on. Where nothing can be stored the id lives for the page.
 */
export async function pushInstallationId(storage: ReportStorage | null = pushStorage()): Promise<string> {
  const held = await safeGet(storage, DEVICE_ID_KEY);
  if (typeof held === "string" && DEVICE_ID_SHAPE.test(held)) return held;
  const remembered = storage === null ? memoryId : memoryIds.get(storage);
  const fresh = remembered ?? randomId();
  if (storage === null) memoryId = fresh;
  else memoryIds.set(storage, fresh);
  await safeSet(storage, DEVICE_ID_KEY, fresh);
  return fresh;
}

/** True after the person turned push off on this device (the switch). */
export async function pushOptedOut(storage: ReportStorage | null = pushStorage()): Promise<boolean> {
  return (await safeGet(storage, OPT_OUT_KEY)) === true;
}

/**
 * Records the switch: off keeps the device report from registering again a
 * token the browser still holds; on clears it.
 */
export async function setPushOptedOut(value: boolean, storage: ReportStorage | null = pushStorage()): Promise<void> {
  await safeSet(storage, OPT_OUT_KEY, value ? true : undefined);
}

/**
 * The request body for a snapshot, or null when there is nothing to report:
 * no token and no refusal (the server requires a token except for `denied`).
 */
export function deviceReportBody(
  snapshot: DeviceSnapshot,
  fields: {
    readonly platform: Platform;
    readonly deviceId: string;
    readonly appVersion?: string | undefined;
    readonly timezone?: string | undefined;
    readonly locale?: string | undefined;
  }
): DeviceReportRequest | null {
  const token = snapshot.token !== null && snapshot.token !== "" ? snapshot.token : null;
  if (token === null && snapshot.permission !== "denied") return null;
  const appVersion = fields.appVersion?.slice(0, 64);
  return {
    platform: fields.platform,
    ...(token !== null ? { token } : {}),
    device_id: fields.deviceId,
    permission: snapshot.permission,
    ...(fields.timezone !== undefined ? { timezone: fields.timezone } : {}),
    ...(fields.locale !== undefined ? { locale: fields.locale } : {}),
    ...(appVersion !== undefined && appVersion !== "" ? { app_version: appVersion } : {}),
  };
}

/** Statuses worth retrying: the transport (0), timeouts, rate limits, the server's own faults. */
function transient(status: number): boolean {
  return status === 0 || status === 408 || status === 425 || status === 429 || status >= 500;
}

/**
 * Statuses that refuse THIS report (its body), so the same report is not sent
 * again until it changes or goes stale. A session refusal is not among them:
 * the next trigger, under a refreshed session, may succeed.
 */
const SETTLING: ReadonlySet<number> = new Set([400, 404, 409, 410, 413, 422]);

interface Ack {
  readonly account: string;
  readonly key: string;
  readonly at: number;
}

async function readAck(storage: ReportStorage | null): Promise<Ack | null> {
  const raw = await safeGet(storage, ACK_KEY);
  if (typeof raw !== "object" || raw === null) return null;
  const parsed = raw as Partial<Ack>;
  if (typeof parsed.account === "string" && typeof parsed.key === "string" && typeof parsed.at === "number") {
    return { account: parsed.account, key: parsed.key, at: parsed.at };
  }
  return null;
}

/** The reporter. */
export function createDeviceReporter(options: DeviceReporterOptions): DeviceReporter {
  const storage = options.storage === undefined ? pushStorage() : options.storage;
  const now = options.now ?? Date.now;
  const freshFor = options.freshForMs ?? DEVICE_REPORT_FRESH_MS;
  const delays = options.retryDelaysMs ?? DEVICE_REPORT_RETRY_DELAYS_MS;
  const platform = options.platform ?? "web";
  const readZone = options.timezone ?? browserTimezone;
  const readLocale = options.locale ?? browserLocale;

  let memoryAck: Ack | null = null;
  let deviceId: string | undefined;
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;
  let chain: Promise<unknown> = Promise.resolve();

  const lastAck = async (): Promise<Ack | null> => (storage === null ? memoryAck : readAck(storage));
  const remember = async (key: string): Promise<void> => {
    const ack: Ack = { account: options.accountKey, key, at: now() };
    memoryAck = ack;
    await safeSet(storage, ACK_KEY, ack);
  };
  const cancelRetry = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  async function once(trigger: DeviceReportTrigger): Promise<DeviceReportOutcome> {
    if (disposed) return { type: "stopped" };
    if (trigger !== "retry") attempt = 0;
    cancelRetry();
    let snapshot: DeviceSnapshot;
    try {
      snapshot = await options.snapshot();
    } catch {
      // The token source failed (a push service hiccup): report what is
      // still known — the permission — rather than nothing.
      snapshot = { token: null, permission: browserNotificationPermission() };
    }
    if (disposed) return { type: "stopped" };
    deviceId ??= options.deviceId ?? (await pushInstallationId(storage));
    const body = deviceReportBody(snapshot, {
      platform,
      deviceId,
      appVersion: options.appVersion,
      timezone: readZone(),
      locale: readLocale(),
    });
    if (body === null) return { type: "nothing" };
    const key = JSON.stringify(body);
    const ack = await lastAck();
    const forced = trigger === "sign_in" || trigger === "manual";
    if (
      !forced &&
      ack !== null &&
      ack.account === options.accountKey &&
      ack.key === key &&
      now() - ack.at < freshFor
    ) {
      return { type: "fresh" };
    }
    try {
      await options.send(body);
    } catch (thrown) {
      const status = toStapelApiError(thrown).status;
      if (SETTLING.has(status)) {
        await remember(key);
        return { type: "refused", status };
      }
      if (!transient(status)) return { type: "refused", status };
      const delay = attempt < delays.length ? (delays[attempt] ?? null) : null;
      attempt += 1;
      if (delay !== null && !disposed) {
        timer = setTimeout(() => {
          timer = null;
          void run("retry");
        }, delay);
      }
      return { type: "failed", status, retryIn: delay };
    }
    attempt = 0;
    await remember(key);
    return { type: "sent", report: body };
  }

  function run(trigger: DeviceReportTrigger): Promise<DeviceReportOutcome> {
    // One report at a time: a trigger that lands mid-flight runs after it,
    // and then usually finds its report fresh.
    const next = chain.then(() => once(trigger)).then((outcome) => {
      options.onOutcome?.(outcome, trigger);
      return outcome;
    });
    chain = next.catch(() => undefined);
    return next;
  }

  return {
    report: run,
    forget: async () => {
      memoryAck = null;
      await safeSet(storage, ACK_KEY, undefined);
    },
    dispose: () => {
      disposed = true;
      cancelRetry();
    },
  };
}
