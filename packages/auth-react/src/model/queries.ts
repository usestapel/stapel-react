import { replaceEqualDeep, useQuery, useQueryClient } from "@tanstack/react-query";
import type { QueryClient, UseQueryResult } from "@tanstack/react-query";
import type { StapelApiError } from "@stapel/core";
import type {
  AdminAuditQuery,
  AuditPage,
  AuthSession as AuthSessionRecord,
  Capabilities,
  DelayedChangeStatus,
  LinkedOAuthAccount,
  OtpChannel,
  Passkey,
  PasswordMethods,
  SecurityStatus,
  ServiceKey,
  SsoLookupResponse,
  SsoOrg,
  StaffRoleAssignment,
  StapelUser,
  VerificationPreferences,
} from "../api/types.js";
import type { AuthApi } from "../api/authApi.js";
import { useAuthApi } from "./context.js";
import { authQueryKeys } from "./queryKeys.js";

/**
 * Read hooks over the auth API. Staleness follows core's query defaults;
 * override per call site via `options` where a page needs fresher data (e.g.
 * `sessions` after a revoke). Keys are namespaced (see `authQueryKeys`).
 */

/** The document the server last returned into one cache entry, and through which api. */
interface CapabilitiesRead {
  readonly api: AuthApi;
  /** As returned; `published` is set once the cache holds it. */
  readonly returned: unknown;
  published?: { readonly document: unknown };
}

/**
 * Keyed by the cache entry, not the client: clearing the cache drops the entry,
 * so a document restored afterwards is never taken for one that was read.
 */
const capabilitiesReads = new WeakMap<object, CapabilitiesRead>();

/** The client's current capabilities cache entry. */
export function capabilitiesEntry(client: QueryClient): object | undefined {
  return client.getQueryCache().find({ queryKey: authQueryKeys.capabilities() });
}

/** Is `document` what this api read from the server, not restored or read elsewhere? */
export function isCapabilitiesRead(client: QueryClient, api: AuthApi, document: unknown): boolean {
  const entry = capabilitiesEntry(client);
  const read = entry && capabilitiesReads.get(entry);
  return (
    read?.published !== undefined &&
    read.api === api &&
    Object.is(read.published.document, document)
  );
}

/** Login-method feature matrix — call on the sign-in page (auth-sa.md §"capabilities"). */
export function useCapabilities(
  enabled = true
): UseQueryResult<Capabilities, StapelApiError> {
  const api = useAuthApi();
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: authQueryKeys.capabilities(),
    enabled,
    queryFn: async () => {
      const entry = capabilitiesEntry(queryClient);
      const returned = await api.capabilities();
      if (entry) {
        // What another api published says nothing about this one.
        const before = capabilitiesReads.get(entry);
        const published = before?.api === api ? before.published : undefined;
        capabilitiesReads.set(entry, { api, returned, ...(published && { published }) });
      }
      return returned;
    },
    // The default sharing, noting which object the cache ends up holding.
    structuralSharing: (previous: unknown, next: unknown): unknown => {
      const document: unknown = replaceEqualDeep(previous, next);
      const entry = capabilitiesEntry(queryClient);
      const read = entry && capabilitiesReads.get(entry);
      if (read && Object.is(read.returned, next)) read.published = { document };
      return document;
    },
    staleTime: 5 * 60_000,
  });
}

/**
 * Current user (auth-sa.md §14). Enabled only when a session exists.
 *
 * Cache-first / stale-while-revalidate: `staleTime: 0` means this query is
 * considered stale the instant it mounts — so when a host wires
 * `<StapelProvider meCacheQueryKeys={[authQueryKeys.me()]}>`
 * (`@stapel/core`'s `createMeCachePersister`), the QueryClient is already
 * hydrated with the last-known user BEFORE this hook's first render (instant
 * paint from localStorage), and `staleTime: 0` guarantees TanStack Query's
 * default `refetchOnMount` fires a background revalidation UNCONDITIONALLY
 * on every mount, not just when the persisted snapshot happens to be older
 * than some staleness window. Without the persister wired, this is a normal
 * fetch-on-mount query — the behavior degrades gracefully.
 */
export function useMe(
  enabled = true
): UseQueryResult<StapelUser, StapelApiError> {
  const api = useAuthApi();
  return useQuery({
    queryKey: authQueryKeys.me(),
    queryFn: () => api.me(),
    enabled,
    staleTime: 0,
  });
}

/** Security settings snapshot (auth-sa.md §10). */
export function useSecurityStatus(): UseQueryResult<
  SecurityStatus,
  StapelApiError
> {
  const api = useAuthApi();
  return useQuery({
    queryKey: authQueryKeys.securityStatus(),
    queryFn: () => api.securityStatus(),
  });
}

/** Password-change tabs (auth-sa.md §4). */
export function usePasswordMethods(): UseQueryResult<
  PasswordMethods,
  StapelApiError
> {
  const api = useAuthApi();
  return useQuery({
    queryKey: authQueryKeys.passwordMethods(),
    queryFn: () => api.passwordMethods(),
  });
}

/** Active sessions (auth-sa.md §12). */
export function useSessions(): UseQueryResult<
  readonly AuthSessionRecord[],
  StapelApiError
> {
  const api = useAuthApi();
  return useQuery({
    queryKey: authQueryKeys.sessions(),
    queryFn: () => api.sessions(),
  });
}

/** Registered passkeys (auth-sa.md §17). */
export function usePasskeys(): UseQueryResult<
  readonly Passkey[],
  StapelApiError
> {
  const api = useAuthApi();
  return useQuery({
    queryKey: authQueryKeys.passkeys(),
    queryFn: () => api.passkeys(),
  });
}

/** OAuth accounts connected to the current user (`GET /oauth/links/` — WIP,
 * see `LinkedOAuthAccount`'s doc in api/types.ts). */
export function useOAuthLinks(): UseQueryResult<
  readonly LinkedOAuthAccount[],
  StapelApiError
> {
  const api = useAuthApi();
  return useQuery({
    queryKey: authQueryKeys.oauthLinks(),
    queryFn: () => api.oauthLinks(),
  });
}

/** A page of the security audit log (auth-sa.md §16). */
export function useAuditLog(
  page = 1
): UseQueryResult<AuditPage, StapelApiError> {
  const api = useAuthApi();
  return useQuery({
    queryKey: authQueryKeys.audit(page),
    queryFn: () => api.auditLog(page),
  });
}

/**
 * Pending delayed authenticator change (auth-sa.md §9). Not gated: the backend
 * answers it whether or not new requests are offered. A custom skin reads
 * `useDelayedContactChange(channel)`, which also says what may be promised.
 */
export function useDelayedChangeStatus(
  channel: OtpChannel
): UseQueryResult<DelayedChangeStatus, StapelApiError> {
  const api = useAuthApi();
  return useQuery({
    queryKey: authQueryKeys.delayedChange(channel),
    queryFn: () => api.changeDelayedStatus(channel),
  });
}

/** Pending delayed TOTP removal ("lost device", stapel-auth ≥0.9.0) — the
 * same shape/semantics as {@link useDelayedChangeStatus}, scoped to TOTP. */
export function useTotpDelayedChangeStatus(): UseQueryResult<
  DelayedChangeStatus,
  StapelApiError
> {
  const api = useAuthApi();
  return useQuery({
    queryKey: authQueryKeys.totpDelayedChange(),
    queryFn: () => api.totpChangeDelayedStatus(),
  });
}

/**
 * SSO domain lookup (auth-sa.md §18). Disabled until `domain` is a non-empty
 * value — call after the user finishes typing their email.
 */
export function useSsoLookup(
  domain: string
): UseQueryResult<SsoLookupResponse, StapelApiError> {
  const api = useAuthApi();
  return useQuery({
    queryKey: authQueryKeys.ssoLookup(domain),
    queryFn: () => api.ssoLookup(domain),
    enabled: domain.length > 0,
  });
}

// ── Step-up verification preferences (auth-sa.md §11) ────────────────────────

/**
 * The scopes this person has taken a decision about. Rows are sparse by
 * design: a scope with no row follows the endpoint's own default, so an empty
 * list means "everything is as this deployment ships it", never "nothing is
 * protected".
 */
export function useVerificationPreferences(): UseQueryResult<
  VerificationPreferences,
  StapelApiError
> {
  const api = useAuthApi();
  return useQuery({
    queryKey: authQueryKeys.verificationPreferences(),
    queryFn: () => api.verificationPreferences(),
  });
}

// ── Operator console (staff only) ────────────────────────────────────────────
//
// Every hook below reads an endpoint that answers 403 for a non-staff caller.
// They are not `enabled`-gated on a client-side role guess: the shell decides
// who reaches an `admin.root` screen, and a client that thinks it is staff
// when the server disagrees must SEE the refusal, not a blank list.

/** Enterprise-SSO organizations (`GET /sso/orgs/`). */
export function useSsoOrgs(): UseQueryResult<readonly SsoOrg[], StapelApiError> {
  const api = useAuthApi();
  return useQuery({
    queryKey: authQueryKeys.ssoOrgs(),
    queryFn: () => api.ssoOrgs(),
  });
}

/** One organization by slug. Disabled until a slug is selected. */
export function useSsoOrg(
  slug: string | null
): UseQueryResult<SsoOrg, StapelApiError> {
  const api = useAuthApi();
  return useQuery({
    queryKey: authQueryKeys.ssoOrg(slug ?? ""),
    queryFn: () => api.ssoOrg(slug ?? ""),
    enabled: slug !== null && slug.length > 0,
  });
}

/** Machine credentials (`GET /service-keys`). */
export function useServiceKeys(): UseQueryResult<
  readonly ServiceKey[],
  StapelApiError
> {
  const api = useAuthApi();
  return useQuery({
    queryKey: authQueryKeys.serviceKeys(),
    queryFn: () => api.serviceKeys(),
  });
}

/** Staff-role assignments, optionally narrowed to one user. */
export function useStaffRoles(
  userId?: string
): UseQueryResult<readonly StaffRoleAssignment[], StapelApiError> {
  const api = useAuthApi();
  return useQuery({
    queryKey: authQueryKeys.staffRoles(userId ?? ""),
    queryFn: () => api.staffRoles(userId),
  });
}

/**
 * A page of the GLOBAL audit stream (`GET /admin/audit/`) — every user's
 * events, as opposed to {@link useAuditLog}'s own. The filter object is part
 * of the cache key, so changing a filter is a new read rather than a mutation
 * of the current one.
 */
export function useAdminAudit(
  query: AdminAuditQuery = {}
): UseQueryResult<AuditPage, StapelApiError> {
  const api = useAuthApi();
  return useQuery({
    queryKey: authQueryKeys.adminAudit(adminAuditCacheKey(query)),
    queryFn: () => api.adminAudit(query),
  });
}

/** A stable string for a filter set — key order cannot change the cache key. */
export function adminAuditCacheKey(query: AdminAuditQuery): string {
  const entries = Object.entries(query)
    .filter(([, v]) => v !== undefined && v !== "")
    .sort(([a], [b]) => a.localeCompare(b));
  return entries.map(([k, v]) => `${k}=${String(v)}`).join("&");
}
