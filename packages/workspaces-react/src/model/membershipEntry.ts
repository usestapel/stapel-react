/**
 * Membership entry (stapel-workspaces 0.41.0): the caller's standing
 * (`me/access`), invitations found without a token, join codes and join
 * requests — reads, writes and the invalidation each write owes.
 *
 * Server truth throughout, so nothing here is optimistic. A write that can
 * change somebody's standing invalidates the `me` root (every narrowing of
 * `me/access`, the caller's invitations and requests) — the six states are
 * one answer computed from all of them, and a partial refresh would show a
 * `pending` beside the membership that replaced it.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  QueryClient,
  UseMutationOptions,
  UseMutationResult,
  UseQueryResult,
} from "@tanstack/react-query";
import { isErrorCode, useActiveSessionReady } from "@stapel/core";
import type { StapelApiError } from "@stapel/core";
import type {
  AccessEntry,
  AccessResponse,
  InvitationAnchor,
  InvitationPreview,
  JoinCode,
  JoinCodeLookup,
  JoinRequest,
  JoinRequestApprove,
  JoinRequestCreate,
  JoinRequestDecline,
  JoinRequestPage,
  JoinRequestsParams,
  Member,
  MyInvitation,
  WorkspaceAccessState,
} from "../api/types.js";
import { useWorkspacesApi } from "./context.js";
import { workspacesQueryKeys } from "./queryKeys.js";

const ACCESS_STATES: readonly WorkspaceAccessState[] = [
  "member",
  "suspended",
  "invited",
  "pending",
  "revoked",
  "guest",
];

/** The wire's open `state` string as a {@link WorkspaceAccessState}; an
 * unknown value reads as `guest` (no standing claimed). */
export function workspaceAccessState(state: string | null | undefined): WorkspaceAccessState {
  return (ACCESS_STATES as readonly string[]).includes(state ?? "")
    ? (state as WorkspaceAccessState)
    : "guest";
}

/** One workspace's entry from a `me/access` answer, or `undefined`. */
export function accessEntryFor(
  access: AccessResponse | undefined,
  workspaceId: string
): AccessEntry | undefined {
  return access?.workspaces?.find((entry) => entry.workspace_id === workspaceId);
}

/** The caller's state in one workspace from a `me/access` answer — `guest`
 * when the answer names no entry for it. */
export function accessStateFor(
  access: AccessResponse | undefined,
  workspaceId: string
): WorkspaceAccessState {
  return workspaceAccessState(accessEntryFor(access, workspaceId)?.state);
}

/** How an invitation reaches its invitee; `email` for a backend before
 * 0.41.0, which sends no `anchor`. */
export function invitationAnchor(
  invitation: Pick<InvitationPreview, "anchor"> | Pick<MyInvitation, "anchor">
): InvitationAnchor {
  return invitation.anchor === "phone" ? "phone" : "email";
}

/** Claim answered 409: the invitation is phone-anchored and auth's login
 * grant is email-bound — sign in with the phone instead. */
export function isPhoneSignInRequired(error: Parameters<typeof isErrorCode>[0]): boolean {
  return isErrorCode(error, "error.409.invitation_requires_phone_sign_in");
}

function invalidateMe(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ queryKey: workspacesQueryKeys.me() });
}

// ── reads ────────────────────────────────────────────────────────────────────

/** The caller's standing (GET /me/access): all workspaces, or exactly one
 * (`guest` entry when there is none). Session-gated. */
export function useMyAccess(
  workspaceId?: string | null
): UseQueryResult<AccessResponse, StapelApiError> {
  const api = useWorkspacesApi();
  const sessionReady = useActiveSessionReady();
  const id = workspaceId ?? undefined;
  return useQuery({
    queryKey: workspacesQueryKeys.access(id),
    queryFn: () => api.getMyAccess(id),
    enabled: sessionReady && workspaceId !== "",
  });
}

/** Live invitations naming the caller (GET /me/invitations). */
export function useMyInvitations(): UseQueryResult<MyInvitation[], StapelApiError> {
  const api = useWorkspacesApi();
  const sessionReady = useActiveSessionReady();
  return useQuery({
    queryKey: workspacesQueryKeys.myInvitations(),
    queryFn: () => api.listMyInvitations(),
    enabled: sessionReady,
  });
}

/** The caller's join requests (GET /me/join-requests). */
export function useMyJoinRequests(): UseQueryResult<JoinRequest[], StapelApiError> {
  const api = useWorkspacesApi();
  const sessionReady = useActiveSessionReady();
  return useQuery({
    queryKey: workspacesQueryKeys.myJoinRequests(),
    queryFn: () => api.listMyJoinRequests(),
    enabled: sessionReady,
  });
}

/** One of the caller's join requests — the "waiting for a decision" screen. */
export function useMyJoinRequest(
  joinRequestId: string | null
): UseQueryResult<JoinRequest, StapelApiError> {
  const api = useWorkspacesApi();
  const sessionReady = useActiveSessionReady();
  return useQuery({
    queryKey: workspacesQueryKeys.myJoinRequest(joinRequestId ?? ""),
    queryFn: () => api.getMyJoinRequest(joinRequestId as string),
    enabled: sessionReady && joinRequestId !== null && joinRequestId !== "",
  });
}

/** The workspace's join code (`members.join_code.manage`). */
export function useJoinCode(workspaceId: string | null): UseQueryResult<JoinCode, StapelApiError> {
  const api = useWorkspacesApi();
  const sessionReady = useActiveSessionReady();
  return useQuery({
    queryKey: workspacesQueryKeys.joinCode(workspaceId ?? ""),
    queryFn: () => api.getJoinCode(workspaceId as string),
    enabled: sessionReady && workspaceId !== null && workspaceId !== "",
  });
}

/**
 * What a join code opens (GET /join-codes/{code}) — the workspace's name and
 * the caller's state there. Throttled per account on the server, so it is
 * never retried: a 404 (`join_code_not_found`) or a 429 is the answer.
 */
export function useJoinCodeLookup(
  code: string | null
): UseQueryResult<JoinCodeLookup, StapelApiError> {
  const api = useWorkspacesApi();
  const sessionReady = useActiveSessionReady();
  return useQuery({
    queryKey: workspacesQueryKeys.joinCodeLookup(code ?? ""),
    queryFn: () => api.lookupJoinCode(code as string),
    enabled: sessionReady && code !== null && code.trim() !== "",
    retry: false,
  });
}

/** The workspace's join requests (`members.requests.decide`), `pending` by
 * default. */
export function useJoinRequests(
  workspaceId: string | null,
  params?: JoinRequestsParams
): UseQueryResult<JoinRequestPage, StapelApiError> {
  const api = useWorkspacesApi();
  const sessionReady = useActiveSessionReady();
  const p = params ?? {};
  return useQuery({
    queryKey: workspacesQueryKeys.joinRequestsPage(workspaceId ?? "", p),
    queryFn: () => api.listJoinRequests(workspaceId as string, p),
    enabled: sessionReady && workspaceId !== null && workspaceId !== "",
  });
}

// ── writes ───────────────────────────────────────────────────────────────────

/** Accept an invitation by id (POST /me/invitations/{id}/accept). The new
 * membership appears in the list; the caller's standing moves. */
export function useAcceptMyInvitation(): UseMutationResult<Member, StapelApiError, string> {
  const api = useWorkspacesApi();
  const queryClient = useQueryClient();
  const options: UseMutationOptions<Member, StapelApiError, string> = {
    mutationFn: (invitationId) => api.acceptMyInvitation(invitationId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: workspacesQueryKeys.list() });
      invalidateMe(queryClient);
    },
  };
  return useMutation(options);
}

/** Mint a new join code — the old one dies at once. */
export function useRotateJoinCode(
  workspaceId: string
): UseMutationResult<JoinCode, StapelApiError, void> {
  const api = useWorkspacesApi();
  const queryClient = useQueryClient();
  const options: UseMutationOptions<JoinCode, StapelApiError, void> = {
    mutationFn: () => api.rotateJoinCode(workspaceId),
    onSuccess: (code) => {
      queryClient.setQueryData(workspacesQueryKeys.joinCode(workspaceId), code);
    },
  };
  return useMutation(options);
}

/** Turn the join code off. */
export function useDisableJoinCode(
  workspaceId: string
): UseMutationResult<void, StapelApiError, void> {
  const api = useWorkspacesApi();
  const queryClient = useQueryClient();
  const options: UseMutationOptions<void, StapelApiError, void> = {
    mutationFn: () => api.disableJoinCode(workspaceId),
    onSuccess: () => {
      queryClient.setQueryData<JoinCode>(workspacesQueryKeys.joinCode(workspaceId), {
        join_code: null,
      });
    },
  };
  return useMutation(options);
}

/** Ask to join by code. A retried submit answers the same pending request;
 * `error.409.join_request_pending` / an `access` other than `guest` are the
 * server's word on why not. */
export function useSubmitJoinRequest(): UseMutationResult<
  JoinRequest,
  StapelApiError,
  JoinRequestCreate
> {
  const api = useWorkspacesApi();
  const queryClient = useQueryClient();
  const options: UseMutationOptions<JoinRequest, StapelApiError, JoinRequestCreate> = {
    mutationFn: (body) => api.submitJoinRequest(body),
    onSuccess: (request) => {
      queryClient.setQueryData(workspacesQueryKeys.myJoinRequest(request.id), request);
      invalidateMe(queryClient);
    },
  };
  return useMutation(options);
}

/** Withdraw one of the caller's pending requests. */
export function useCancelJoinRequest(): UseMutationResult<JoinRequest, StapelApiError, string> {
  const api = useWorkspacesApi();
  const queryClient = useQueryClient();
  const options: UseMutationOptions<JoinRequest, StapelApiError, string> = {
    mutationFn: (joinRequestId) => api.cancelMyJoinRequest(joinRequestId),
    onSuccess: (request) => {
      queryClient.setQueryData(workspacesQueryKeys.myJoinRequest(request.id), request);
      invalidateMe(queryClient);
    },
  };
  return useMutation(options);
}

export interface DecideJoinRequestVariables {
  readonly joinRequestId: string;
}

/** Approve a request: the requester becomes a member. Refreshes the queue,
 * the roster and the audit trail (`member_joined` was appended). */
export function useApproveJoinRequest(
  workspaceId: string
): UseMutationResult<
  JoinRequest,
  StapelApiError,
  DecideJoinRequestVariables & JoinRequestApprove
> {
  const api = useWorkspacesApi();
  const queryClient = useQueryClient();
  const options: UseMutationOptions<
    JoinRequest,
    StapelApiError,
    DecideJoinRequestVariables & JoinRequestApprove
  > = {
    mutationFn: ({ joinRequestId, ...body }) =>
      api.approveJoinRequest(workspaceId, joinRequestId, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: workspacesQueryKeys.joinRequests(workspaceId) });
      void queryClient.invalidateQueries({ queryKey: workspacesQueryKeys.members(workspaceId) });
      void queryClient.invalidateQueries({ queryKey: workspacesQueryKeys.audit(workspaceId) });
      void queryClient.invalidateQueries({ queryKey: workspacesQueryKeys.detail(workspaceId) });
    },
  };
  return useMutation(options);
}

/** Decline a request with an optional reason. */
export function useDeclineJoinRequest(
  workspaceId: string
): UseMutationResult<
  JoinRequest,
  StapelApiError,
  DecideJoinRequestVariables & Partial<JoinRequestDecline>
> {
  const api = useWorkspacesApi();
  const queryClient = useQueryClient();
  const options: UseMutationOptions<
    JoinRequest,
    StapelApiError,
    DecideJoinRequestVariables & Partial<JoinRequestDecline>
  > = {
    mutationFn: ({ joinRequestId, ...body }) =>
      api.declineJoinRequest(workspaceId, joinRequestId, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: workspacesQueryKeys.joinRequests(workspaceId) });
    },
  };
  return useMutation(options);
}
