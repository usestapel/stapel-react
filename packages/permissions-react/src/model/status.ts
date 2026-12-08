/**
 * Where a permission stands, as data. Read without prompting by
 * {@link PermissionPlatform.status}. Nothing here is an exception: a kind the
 * browser does not have is `unsupported`, a value like any other.
 */
export type PermissionStatus =
  /** Allowed. `limits` names what was allowed less than everything; empty = full access. */
  | { readonly type: "granted"; readonly limits: readonly GrantLimit[] }
  /** Not granted, and the browser will show its prompt when asked. */
  | { readonly type: "can_ask" }
  /** Refused, and the browser will not ask again: only the site settings can change it. */
  | { readonly type: "denied" }
  /** Blocked by a policy (a Permissions-Policy on the frame, an enterprise policy): nothing the person can change. */
  | { readonly type: "restricted" }
  /** This browser has no such permission or needs none: a flow treats it as granted ({@link allowsUse}). */
  | { readonly type: "unsupported"; readonly reason: UnsupportedReason }
  /**
   * The app is not set up for this kind: the browser refuses to ask at all
   * (an insecure origin). An app bug, named — nothing is asked.
   */
  | { readonly type: "misconfigured"; readonly missing: readonly string[] };

/** A partial grant. */
export type GrantLimit = "limited_selection" | "approximate" | "provisional" | "write_only";

/** Why a status is `unsupported`. */
export type UnsupportedReason =
  /** Nothing to ask for (a capability the browser grants without a prompt). */
  | "not_needed"
  /** The browser has no such capability (no `Notification` on iOS Safari outside an installed web app). */
  | "no_such_permission"
  /** The browser gates it per use and cannot be asked in advance (Safari's paste bubble). */
  | "undetectable";

/** What the browser said the last time it was asked for a kind (kept per kind in the prompt state). */
export type SystemAnswer =
  /** Refused, and the browser will show its prompt again (a dismissed prompt). */
  | "may_ask_again"
  /** Refused for good. */
  | "final";

/** Constructors, so call sites read like the Kotlin layer. */
export const PermissionStatuses: {
  readonly granted: (limits?: readonly GrantLimit[]) => PermissionStatus;
  readonly canAsk: PermissionStatus;
  readonly denied: PermissionStatus;
  readonly restricted: PermissionStatus;
  readonly unsupported: (reason: UnsupportedReason) => PermissionStatus;
  readonly misconfigured: (missing: readonly string[]) => PermissionStatus;
} = {
  granted: (limits = []) => ({ type: "granted", limits }),
  canAsk: { type: "can_ask" },
  denied: { type: "denied" },
  restricted: { type: "restricted" },
  unsupported: (reason) => ({ type: "unsupported", reason }),
  misconfigured: (missing) => ({ type: "misconfigured", missing }),
};

/** True when a feature may go ahead: granted (with any limits) or unsupported. */
export function allowsUse(status: PermissionStatus): boolean {
  return status.type === "granted" || status.type === "unsupported";
}
