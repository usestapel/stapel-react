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
 *    states its own failure.
 * 3. Until the first answer the door is `pending`: a caller renders nothing
 *    rather than mounting a panel whose request may be a 404.
 *
 * Door → capability (stapel-auth `urls_v1.py` gates vs `AuthCapabilitiesService`):
 *
 * | door      | routes                         | server gate                                      | capability read                         |
 * |-----------|--------------------------------|--------------------------------------------------|-----------------------------------------|
 * | `passkey` | `passkey/*`                    | `AUTH_PASSKEY_LOGIN`                             | `login.passkey`                         |
 * | `sso`     | `sso/*` (incl. `sso/orgs/`)    | `AUTH_SSO_LOGIN` or `AUTH_SSO_REGISTRATION`      | `login.sso \|\| registration.sso`       |
 *
 * Password management (`password/methods/`, `password/change/*`) is NOT a door
 * here: since stapel-auth 0.55.1 those routes follow `AUTH_PASSWORD_MANAGEMENT`
 * (on by default), which the capabilities document does not carry. Deriving it
 * from `login.password` would hide a working panel on every deployment that
 * signs in by code only, so the password panel keeps rendering until the
 * server reports that axis itself.
 */
import { useRef } from "react";
import type { Capabilities } from "../api/types.js";
import { useCapabilities } from "./queries.js";

/** An optional route group a panel depends on. */
export type AuthDoor = "passkey" | "sso";

/** `pending`: no answer yet. `open`: mount the panel. `closed`: the server
 *  does not offer this door — do not mount, do not request. */
export type AuthDoorState = "pending" | "open" | "closed";

/** Read one boolean the document may or may not carry. `undefined` = absent. */
function flag(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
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
 */
export function authDoorVerdict(
  caps: Partial<Capabilities> | undefined,
  door: AuthDoor
): boolean | undefined {
  if (caps === undefined) return undefined;
  const login = caps.login as Record<string, unknown> | undefined;
  const registration = caps.registration as Record<string, unknown> | undefined;
  switch (door) {
    case "passkey":
      return flag(login?.["passkey"]);
    case "sso":
      return anyOn(flag(login?.["sso"]), flag(registration?.["sso"]));
  }
}

/**
 * Is this door mounted on the server? See the module doc for the rules.
 *
 * Latched: once a verdict exists, a later loading phase (a new observer
 * refetching an errored query) keeps it instead of flashing back to
 * `pending` and unmounting the panel.
 */
export function useAuthDoor(door: AuthDoor): AuthDoorState {
  const caps = useCapabilities();
  const latched = useRef<AuthDoorState | null>(null);
  let next: AuthDoorState | null;
  if (caps.data !== undefined) {
    // Data wins over a later refetch error: the last answer is still the answer.
    next = authDoorVerdict(caps.data, door) === false ? "closed" : "open";
  } else if (caps.status === "error") {
    next = "open";
  } else {
    next = null;
  }
  if (next !== null) latched.current = next;
  return latched.current ?? "pending";
}
