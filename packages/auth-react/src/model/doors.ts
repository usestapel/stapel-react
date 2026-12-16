/**
 * Server doors: which optional route groups this deployment mounts, read from
 * the capabilities document (`GET /capabilities/`).
 *
 * stapel-auth (0.55+) does not mount a closed door at all, so a panel that
 * reads one of its routes on a deployment with the door off gets a 404 and
 * renders an error for a feature that was never offered. The cure lives on
 * the client: hide what the server does not advertise, and nothing else.
 *
 * Rules, in order:
 *
 * 1. A capability that says the door is off closes it: the panel is not
 *    mounted, so its request is never sent.
 * 2. A capabilities read that FAILED, or a document without the key, opens
 *    it: unmeasured is not "off", so the panel renders as it always did and
 *    states its own failure. The first failed attempt is enough — the door
 *    does not wait for the host's retries (see `useAuthDoor`).
 * 3. Until the first answer the door is `pending`: a caller renders nothing
 *    rather than mounting a panel whose request may be a 404.
 *
 * Door → capability (stapel-auth `urls_v1.py` gates vs `AuthCapabilitiesService`):
 *
 * | door      | routes                         | server gate                                 | capability read                   |
 * |-----------|--------------------------------|---------------------------------------------|-----------------------------------|
 * | `passkey` | `passkey/*`                    | `AUTH_PASSKEY_LOGIN`                        | `login.passkey`                   |
 * | `totp`    | `totp/*` (incl. delayed change)| `AUTH_TOTP`                                 | `mfa.totp`                        |
 * | `sso`     | `sso/*` (incl. `sso/orgs/`)    | `AUTH_SSO_LOGIN` or `AUTH_SSO_REGISTRATION` | `login.sso \|\| registration.sso` |
 * | `passwordManagement` | `password/methods/`, `password/change/*` | `AUTH_PASSWORD_MANAGEMENT` | `password.management` |
 * | `passwordReset` | `password/reset/{email,phone}/*` | password sign-in or registration | `password.reset` |
 * | `email`   | `email/change/*` (and `email/request`, `email/verify`) | `AUTH_EMAIL_LOGIN` or `AUTH_EMAIL_REGISTRATION` | `login.email \|\| registration.email` |
 * | `phone`   | `phone/change/*` (and `phone/request`, `phone/verify`) | `AUTH_PHONE_LOGIN` or `AUTH_PHONE_REGISTRATION` | `login.phone \|\| registration.phone` |
 * | `qr`      | `qr/*`                         | `AUTH_QR_LOGIN`                             | `login.qr`                        |
 * | `adminApi` | `admin-users/`, `admin/audit/`, `staff-roles/` | `AUTH_ADMIN_API` | `admin.api` |
 * | `serviceKeys` | `service-keys/*` | `AUTH_SERVICE_API_KEYS` | `admin.service_api_keys` |
 *
 * The two password doors are read only from the `password` object, never
 * derived from `login.password`: management outlives password sign-in, so a
 * derived verdict would hide a working panel. A server that does not report
 * `password.*` (before stapel-auth 0.55.1) leaves both doors open.
 * `password/forced-change/` is always mounted and has no door. The `admin`
 * object says only whether a staff route exists; the route still answers 403
 * to a caller without the role, which the console states on its own.
 *
 * The other 0.55.1 keys gate no panel in this pair: `step_up.*` predicts a
 * `TOTP_REQUIRED` the flows already handle from the answer itself,
 * `openid.*` serves neighbouring services, `oauth_server.connections`
 * (stapel-auth 0.57) says whether the connected-applications API is mounted
 * and has no panel here yet, and `login.grant*`,
 * `login.legacy_token`, `registration.{password_deanonymizes,
 * closed_behavior, attribution}` are typed on `Capabilities` for host code.
 *
 * Only the default-skin panels are gated. The query hooks themselves
 * (`usePasskeys`, `useSsoOrgs`, `useSecurityStatus`, …) stay ungated: host code
 * that calls them directly gates its own screen with `useAuthDoor` or
 * `<AuthDoorGate>`.
 */
import { useRef } from "react";
import type { Capabilities } from "../api/types.js";
import { useCapabilities } from "./queries.js";

/** An optional route group a panel depends on. */
export type AuthDoor =
  | "passkey"
  | "totp"
  | "sso"
  | "passwordManagement"
  | "passwordReset"
  | "adminApi"
  | "serviceKeys"
  | "email"
  | "phone"
  | "qr";

/** `pending`: no answer yet. `open`: mount the panel. `closed`: the server
 *  does not offer this door — do not mount, do not request. */
export type AuthDoorState = "pending" | "open" | "closed";

/** Read one boolean the document may or may not carry. `undefined` = absent. */
function flag(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

/** One sub-object of the document, or nothing when it is missing or not an object. */
function section(caps: object, key: string): Record<string, unknown> | undefined {
  const value: unknown = (caps as Record<string, unknown>)[key];
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : undefined;
}

/** Either flag on opens; both explicitly off closes; anything missing is unknown. */
function anyOn(a: boolean | undefined, b: boolean | undefined): boolean | undefined {
  if (a === true || b === true) return true;
  if (a === false && b === false) return false;
  return undefined;
}

/**
 * What the capabilities document says about a door: `true` offered, `false`
 * not offered, `undefined` the document does not say (treated as offered).
 * Any body — `null`, a string, a partial object — is accepted.
 */
export function authDoorVerdict(
  caps: Partial<Capabilities> | null | undefined,
  door: AuthDoor
): boolean | undefined {
  if (typeof caps !== "object" || caps === null) return undefined;
  switch (door) {
    case "passkey":
      return flag(section(caps, "login")?.["passkey"]);
    case "totp":
      return flag(section(caps, "mfa")?.["totp"]);
    case "sso":
      return anyOn(
        flag(section(caps, "login")?.["sso"]),
        flag(section(caps, "registration")?.["sso"])
      );
    case "passwordManagement":
      return flag(section(caps, "password")?.["management"]);
    case "passwordReset":
      return flag(section(caps, "password")?.["reset"]);
    case "adminApi":
      return flag(section(caps, "admin")?.["api"]);
    case "serviceKeys":
      return flag(section(caps, "admin")?.["service_api_keys"]);
    case "email":
    case "phone":
      return anyOn(
        flag(section(caps, "login")?.[door]),
        flag(section(caps, "registration")?.[door])
      );
    case "qr":
      return flag(section(caps, "login")?.["qr"]);
  }
}

/**
 * Is this door mounted on the server? See the module doc for the rules.
 *
 * Fail-open on the FIRST failed attempt (`failureCount > 0`), not when the
 * host's retries run out: with TanStack's default 3 retries and exponential
 * backoff, waiting for `status === "error"` left the panel empty for ~7 s. The
 * shared capabilities query keeps its retries for every other reader; only
 * this verdict stops waiting. If a retry later succeeds, its answer wins.
 *
 * Latched: once a verdict exists, a later loading phase (a refetch, a new
 * observer) keeps it instead of flashing back to `pending` and unmounting the
 * panel; a refetch error with cached data keeps the cached answer.
 */
export function useAuthDoor(door: AuthDoor): AuthDoorState {
  const caps = useCapabilities();
  const latched = useRef<AuthDoorState | null>(null);
  let next: AuthDoorState | null;
  if (caps.data !== undefined) {
    next = authDoorVerdict(caps.data, door) === false ? "closed" : "open";
  } else if (caps.status === "error" || caps.failureCount > 0) {
    next = "open";
  } else {
    next = null;
  }
  if (next !== null) latched.current = next;
  return latched.current ?? "pending";
}
