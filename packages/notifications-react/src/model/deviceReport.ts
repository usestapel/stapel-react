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
 *   foreground, a permission change, a rotated token). The first `start` of
 *   a page load, `sign_in`, `manual` and `retry` are always sent;
 * - retries a failed report with backoff (10 s, 30 s, 2 min by default), then
 *   waits for the next trigger;
 * - skips a foreground or permission report that is byte-identical to the
 *   last one the server acknowledged for this account, installation and
 *   session, less than `freshForMs` ago — the refresh after that window is
 *   what keeps `last_seen` moving;
 * - reports `permission: "denied"` WITHOUT a token when the person blocked
 *   notifications, so the account can tell "installed but silent" from gone;
 * - drops a `timezone` or `locale` the server refuses (400
 *   `invalid_timezone` / `invalid_locale`), resends at once without it, and
 *   does not send that value again for seven days or until `appVersion`
 *   changes (a server update may have learned the zone);
 * - settles a refusal (no retry until the report changes or goes stale) only
 *   where retrying cannot help: a 400 on the tokenless report or on `token`
 *   (a 0.34 server answers the tokenless report so), a 403 (a guest
 *   session), and a 404/405/410 (no device registry on this server). Any
 *   other 4xx is retried once (the first backoff step) and then waits for
 *   the next trigger, so a refused token is never taken for a registered
 *   one and a hopeless refusal does not walk the whole backoff.
 *
 * Pure TypeScript: the React hook (`useDeviceReport`) wires the triggers, and
 * a host without React can drive {@link createDeviceReporter} itself.
 */
import { createRepository, toStapelApiError } from "@stapel/core";
import type { Repository, StapelApiError } from "@stapel/core";
import type { DeviceReportRequest, Platform, PushPermission } from "../api/types.js";

/** What this device holds now. */
export interface DeviceSnapshot {
  /** The push token, or null when the device holds none (or push is off here). */
  readonly token: string | null;
  readonly permission: PushPermission;
}

/**
 * Why a report was made. `sign_in`, `manual`, `retry` and the first `start`
 * of a page load are sent even when fresh.
 */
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
  /**
   * The server refused this report (4xx). `settled`: retrying cannot help, so
   * the same report is not sent again until it changes or goes stale. Not
   * settled: retried once after `retryIn` ms; null on that retry (the next
   * trigger sends it again).
   */
  | {
      readonly type: "refused";
      readonly status: number;
      readonly code: string;
      readonly settled: boolean;
      readonly retryIn: number | null;
    }
  /** A transient failure; `retryIn` ms until the next attempt, null when the backoff is spent. */
  | { readonly type: "failed"; readonly status: number; readonly retryIn: number | null }
  /** The reporter was disposed, or drained for a sign-out. */
  | { readonly type: "stopped" };

/**
 * Where the installation id, the last acknowledgement, the values the server
 * refused and the switch's opt-out are kept: the `get`/`set`/`del` slice of
 * core's `Repository`.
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
  /**
   * The session the report runs under (the access token's `sid`, say), or
   * null when it cannot be told. A new session never finds the previous
   * session's acknowledgement fresh.
   */
  readonly sessionKey?: () => string | null | undefined | Promise<string | null | undefined>;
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
  /**
   * Stops taking reports (they answer `stopped`), cancels a pending retry,
   * and resolves once the report in flight has settled — so a request sent
   * after it (an unregister) cannot be overtaken by a report.
   */
  drain(): Promise<void>;
  /** Takes reports again after {@link drain} (a sign-out that did not happen). */
  resume(): void;
  /** Resolves once the report in flight, if any, has settled; stops nothing. */
  settled(): Promise<void>;
  /** The installation id the reports carry. */
  installationId(): Promise<string>;
  /** Stops for good: cancels a pending retry; later reports answer `stopped`. */
  dispose(): void;
}

export const DEVICE_REPORT_FRESH_MS: number = 60 * 60 * 1000;
export const DEVICE_REPORT_RETRY_DELAYS_MS: readonly number[] = [10_000, 30_000, 120_000];

const ACK_KEY = "report";
const DEVICE_ID_KEY = "device_id";
const OPT_OUT_KEY = "opt_out";
const REJECTED_KEY = "rejected";

let sharedStorage: ReportStorage | null = null;

/**
 * The default store: an app-scope `localStorage` repository
 * (`stapel:repo:notifications.push:*`). App scope because an installation id
 * must outlive a sign-out — the next account on this browser is the same
 * installation; acknowledgements and opt-outs carry their account, so they
 * cannot leak.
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

/** Zone names an engine answers when it cannot map the OS zone. */
const PLACEHOLDER_ZONES: ReadonlySet<string> = new Set(["Etc/Unknown", "Factory", "Unknown"]);

/** A zone worth sending: a non-empty IANA-shaped name, not a placeholder. */
export function usableTimezone(zone: string | undefined): string | undefined {
  if (typeof zone !== "string") return undefined;
  const trimmed = zone.trim();
  if (trimmed === "" || trimmed.length > 64 || PLACEHOLDER_ZONES.has(trimmed)) return undefined;
  return trimmed;
}

/** The browser's IANA zone, or undefined when the engine cannot say. */
export function browserTimezone(): string | undefined {
  try {
    return usableTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone);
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
 * land on. Where nothing can be stored (a private window that refuses
 * `localStorage`) the id lives for the page: every load is a new
 * installation, and its tokenless rows stay until the server prunes them.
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

const optOutKey = (accountKey: string): string => `${OPT_OUT_KEY}:${accountKey}`;

/** True after this account turned push off on this device (the switch). */
export async function pushOptedOut(accountKey: string, storage: ReportStorage | null = pushStorage()): Promise<boolean> {
  return (await safeGet(storage, optOutKey(accountKey))) === true;
}

/**
 * Records the switch for one account on this device: off keeps the device
 * report from registering again a token the browser still holds (the token
 * belongs to the browser, so another account here keeps receiving); on
 * clears it.
 */
export async function setPushOptedOut(
  value: boolean,
  accountKey: string,
  storage: ReportStorage | null = pushStorage()
): Promise<void> {
  await safeSet(storage, optOutKey(accountKey), value ? true : undefined);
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
  const timezone = usableTimezone(fields.timezone);
  return {
    platform: fields.platform,
    ...(token !== null ? { token } : {}),
    device_id: fields.deviceId,
    permission: snapshot.permission,
    ...(timezone !== undefined ? { timezone } : {}),
    ...(fields.locale !== undefined && fields.locale !== "" ? { locale: fields.locale } : {}),
    ...(appVersion !== undefined && appVersion !== "" ? { app_version: appVersion } : {}),
  };
}

/** The state field a 400 refused, read from its code. */
function refusedField(error: StapelApiError): "timezone" | "locale" | null {
  if (error.code === "error.400.invalid_timezone") return "timezone";
  if (error.code === "error.400.invalid_locale") return "locale";
  return null;
}

/** The values the server refused, not sent again while remembered. */
export interface RefusedDeviceFields {
  readonly timezone?: string;
  readonly locale?: string;
}

/** How long a refused zone or locale is remembered (unless the app version changes first). */
export const DEVICE_REFUSED_FIELD_MS: number = 7 * 24 * 60 * 60 * 1000;

/**
 * Sends `body`; a 400 that refuses its `timezone` or `locale` drops that
 * field and sends again at once (each at most once). Resolves with the body
 * the server took and its answer; rejects with the last error. `onRefused`
 * hears every value dropped.
 */
export async function sendDroppingRefusedFields<
  T extends { readonly timezone?: string | null; readonly locale?: string | null },
  R,
>(
  send: (body: T) => Promise<R>,
  body: T,
  onRefused?: (field: "timezone" | "locale", value: string) => void
): Promise<{ readonly body: T; readonly response: R }> {
  let current = body;
  for (;;) {
    try {
      const response = await send(current);
      return { body: current, response };
    } catch (thrown) {
      const field = refusedField(toStapelApiError(thrown));
      const value = field === null ? undefined : current[field];
      if (field === null || typeof value !== "string") throw thrown;
      onRefused?.(field, value);
      const { [field]: _dropped, ...rest } = current;
      current = rest as T;
    }
  }
}

/** Statuses worth retrying: the transport (0), timeouts, rate limits, the server's own faults. */
function transient(status: number): boolean {
  return status === 0 || status === 408 || status === 425 || status === 429 || status >= 500;
}

/** Does this refusal name the `token` field (DRF's field error, raw or enveloped)? */
function namesToken(error: StapelApiError): boolean {
  if (error.params.field === "token") return true;
  const body: unknown = error.body;
  return typeof body === "object" && body !== null && "token" in body;
}

/**
 * Is a refusal SETTLED (not worth retrying until the report changes or goes
 * stale)? Only where no retry of the same body can succeed: the token field
 * itself (or the tokenless report an older server cannot take), a guest
 * session, or a server without the device registry.
 */
function settles(status: number, error: StapelApiError, body: DeviceReportRequest): boolean {
  if (status === 400 || status === 413 || status === 422) {
    return body.token === undefined || body.token === null || namesToken(error);
  }
  return status === 403 || status === 404 || status === 405 || status === 410;
}

interface Ack {
  readonly account: string;
  readonly session: string;
  readonly key: string;
  readonly at: number;
}

async function readAck(storage: ReportStorage | null): Promise<Ack | null> {
  const raw = await safeGet(storage, ACK_KEY);
  if (typeof raw !== "object" || raw === null) return null;
  const parsed = raw as Partial<Ack>;
  if (
    typeof parsed.account === "string" &&
    typeof parsed.key === "string" &&
    typeof parsed.at === "number"
  ) {
    return { account: parsed.account, session: typeof parsed.session === "string" ? parsed.session : "", key: parsed.key, at: parsed.at };
  }
  return null;
}

/** A refused value as stored: when it was refused, and under which app version. */
interface RefusedEntry {
  readonly value: string;
  readonly at: number;
  readonly app: string;
}

type RefusedStore = Partial<Record<"timezone" | "locale", RefusedEntry>>;

async function readRefused(storage: ReportStorage | null): Promise<RefusedStore> {
  const raw = await safeGet(storage, REJECTED_KEY);
  if (typeof raw !== "object" || raw === null) return {};
  const out: { timezone?: RefusedEntry; locale?: RefusedEntry } = {};
  for (const field of ["timezone", "locale"] as const) {
    const entry = (raw as Record<string, unknown>)[field] as Partial<RefusedEntry> | null | undefined;
    if (typeof entry?.value === "string" && typeof entry.at === "number" && typeof entry.app === "string") {
      out[field] = { value: entry.value, at: entry.at, app: entry.app };
    }
  }
  return out;
}

/** The `start` reports already sent in this page load (account, installation, session). */
const startedThisLoad = new Set<string>();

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
  let memoryRefused: RefusedStore | null = null;
  const app = options.appVersion?.slice(0, 64) ?? "";
  let deviceId: Promise<string> | undefined;
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;
  let drained = false;
  let chain: Promise<unknown> = Promise.resolve();

  const stopped = (): boolean => disposed || drained;
  const installationId = (): Promise<string> => {
    deviceId ??= options.deviceId !== undefined ? Promise.resolve(options.deviceId) : pushInstallationId(storage);
    return deviceId;
  };
  const session = async (): Promise<string> => {
    try {
      return (await options.sessionKey?.()) ?? "";
    } catch {
      return "";
    }
  };
  const lastAck = async (): Promise<Ack | null> => (storage === null ? memoryAck : readAck(storage));
  const remember = async (key: string, sessionKey: string): Promise<void> => {
    const ack: Ack = { account: options.accountKey, session: sessionKey, key, at: now() };
    memoryAck = ack;
    await safeSet(storage, ACK_KEY, ack);
  };
  // A refused value is kept out for seven days, or until the app version
  // changes, whichever comes first; a stamp from the future (the clock went
  // back) is no longer trusted.
  const refused = async (): Promise<RefusedDeviceFields> => {
    memoryRefused ??= await readRefused(storage);
    const at = now();
    const live = (entry: RefusedEntry | undefined): string | undefined =>
      entry !== undefined && entry.app === app && entry.at <= at && at - entry.at < DEVICE_REFUSED_FIELD_MS
        ? entry.value
        : undefined;
    const timezone = live(memoryRefused.timezone);
    const locale = live(memoryRefused.locale);
    return { ...(timezone !== undefined ? { timezone } : {}), ...(locale !== undefined ? { locale } : {}) };
  };
  const rememberRefused = async (field: "timezone" | "locale", value: string): Promise<void> => {
    memoryRefused = { ...(memoryRefused ?? (await readRefused(storage))), [field]: { value, at: now(), app } };
    await safeSet(storage, REJECTED_KEY, memoryRefused);
  };
  const cancelRetry = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  const scheduleRetry = (): number | null => {
    const delay = attempt < delays.length ? (delays[attempt] ?? null) : null;
    attempt += 1;
    if (delay !== null && !stopped()) {
      timer = setTimeout(() => {
        timer = null;
        void run("retry");
      }, delay);
    }
    return delay;
  };

  async function once(trigger: DeviceReportTrigger): Promise<DeviceReportOutcome> {
    if (stopped()) return { type: "stopped" };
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
    const id = await installationId();
    const skip = await refused();
    const zone = usableTimezone(readZone());
    const tag = readLocale();
    const body = deviceReportBody(snapshot, {
      platform,
      deviceId: id,
      appVersion: options.appVersion,
      timezone: zone !== undefined && zone !== skip.timezone ? zone : undefined,
      locale: tag !== undefined && tag !== skip.locale ? tag : undefined,
    });
    if (body === null) return { type: "nothing" };
    const sessionKey = await session();
    const startKey = `${options.accountKey}\u0000${id}\u0000${sessionKey}`;
    const forced =
      trigger === "sign_in" ||
      trigger === "manual" ||
      trigger === "retry" ||
      (trigger === "start" && !startedThisLoad.has(startKey));
    const key = JSON.stringify(body);
    const ack = await lastAck();
    const at = now();
    if (
      !forced &&
      ack !== null &&
      ack.account === options.accountKey &&
      ack.session === sessionKey &&
      ack.key === key &&
      at >= ack.at &&
      at - ack.at < freshFor
    ) {
      return { type: "fresh" };
    }
    // Disposed or drained while the snapshot was read: nothing goes out.
    if (stopped()) return { type: "stopped" };
    if (trigger === "start") startedThisLoad.add(startKey);
    let sent: DeviceReportRequest = body;
    const dropped: ["timezone" | "locale", string][] = [];
    let failure: StapelApiError | null = null;
    try {
      sent = (
        await sendDroppingRefusedFields(options.send, body, (field, value) => {
          dropped.push([field, value]);
          const { [field]: _gone, ...rest } = sent;
          sent = rest;
        })
      ).body;
    } catch (thrown) {
      failure = toStapelApiError(thrown);
    }
    for (const [field, value] of dropped) await rememberRefused(field, value);
    if (failure !== null) {
      const status = failure.status;
      if (transient(status)) return { type: "failed", status, retryIn: scheduleRetry() };
      if (settles(status, failure, sent)) {
        await remember(JSON.stringify(sent), sessionKey);
        return { type: "refused", status, code: failure.code, settled: true, retryIn: null };
      }
      // Not settled, but a 4xx: one retry (a race on the server's side, say),
      // then the next trigger — not the whole backoff.
      const retryIn = trigger === "retry" ? null : scheduleRetry();
      return { type: "refused", status, code: failure.code, settled: false, retryIn };
    }
    attempt = 0;
    await remember(JSON.stringify(sent), sessionKey);
    return { type: "sent", report: sent };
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
    drain: async () => {
      drained = true;
      cancelRetry();
      await chain;
    },
    resume: () => {
      drained = false;
    },
    settled: async () => {
      await chain;
    },
    installationId,
    dispose: () => {
      disposed = true;
      cancelRetry();
    },
  };
}
