/**
 * Membership entry (stapel-workspaces 0.41.0): `me/access`, invitations found
 * without a token, join codes, join requests, and the phone route of the
 * invite flow — against the wire through msw, with the cache moves each
 * write owes.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement, ReactNode } from "react";
import { createWorkspacesRuntime } from "../src/model/runtime.js";
import { WorkspacesProvider } from "../src/headless/WorkspacesProvider.js";
import { createWorkspacesApi } from "../src/api/workspacesApi.js";
import { createInviteAcceptFlow } from "../src/flows/inviteAcceptFlow.js";
import {
  accessStateFor,
  invitationAnchor,
  useAcceptMyInvitation,
  useApproveJoinRequest,
  useCancelJoinRequest,
  useDeclineJoinRequest,
  useDisableJoinCode,
  useJoinCodeLookup,
  useJoinRequests,
  useMyAccess,
  useRotateJoinCode,
  useSubmitJoinRequest,
  workspaceAccessState,
  workspacesQueryKeys,
} from "../src/index.js";

const BASE = "https://workspaces.stapel.test/workspaces/api/v1";
const WS = "0192f000-0000-4000-8000-000000000001";
const OTHER = "0192f000-0000-4000-8000-000000000002";
const TOKEN = "tok-invite-phone";

const REQUEST = {
  id: "0192c000-0000-4000-8000-000000000001",
  workspace_id: WS,
  workspace_name: "Riverside Block 4",
  user_id: "0192a000-0000-4000-8000-000000000009",
  status: "pending",
  payload: { unit: "12" },
  created_at: "2026-12-02T10:00:00Z",
};

const MEMBER = {
  id: "0192b000-0000-4000-8000-000000000009",
  workspace_id: WS,
  user_id: "0192a000-0000-4000-8000-000000000009",
  email: "",
  role: "member",
  invited_at: "2026-12-02T10:00:00Z",
  accepted_at: "2026-12-02T10:01:00Z",
  last_accessed_at: null,
};

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

function setup(): { queryClient: QueryClient; wrapper: (p: { children: ReactNode }) => ReactElement } {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const runtime = createWorkspacesRuntime({ baseUrl: BASE });
  return {
    queryClient,
    wrapper: ({ children }) => (
      <QueryClientProvider client={queryClient}>
        <WorkspacesProvider runtime={runtime}>{children}</WorkspacesProvider>
      </QueryClientProvider>
    ),
  };
}

describe("access state", () => {
  it("reads all six states and maps an unknown one to guest", () => {
    for (const s of ["member", "suspended", "invited", "pending", "revoked", "guest"]) {
      expect(workspaceAccessState(s)).toBe(s);
    }
    expect(workspaceAccessState("archived")).toBe("guest");
    expect(workspaceAccessState(undefined)).toBe("guest");
  });

  it("GET me/access, narrowed to one workspace, answers per entry and guest for the unnamed", async () => {
    let query = "";
    server.use(
      http.get(`${BASE}/me/access`, ({ request }) => {
        query = new URL(request.url).search;
        return HttpResponse.json({
          is_guest: false,
          workspaces: [{ workspace_id: WS, workspace_name: "Riverside", state: "pending", join_request_id: REQUEST.id }],
        });
      })
    );
    const { wrapper } = setup();
    const { result } = renderHook(() => useMyAccess(WS), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(query).toBe(`?workspace_id=${WS}`);
    expect(accessStateFor(result.current.data, WS)).toBe("pending");
    expect(accessStateFor(result.current.data, OTHER)).toBe("guest");
  });
});

describe("join codes", () => {
  it("rotate writes the new code into the cache; disable writes null", async () => {
    server.use(
      http.post(`${BASE}/${WS}/join-code/rotate`, () => HttpResponse.json({ join_code: "K7Q2-M9XD" })),
      http.delete(`${BASE}/${WS}/join-code`, () => new HttpResponse(null, { status: 204 }))
    );
    const { wrapper, queryClient } = setup();
    const rotate = renderHook(() => useRotateJoinCode(WS), { wrapper });
    await act(() => rotate.result.current.mutateAsync());
    expect(queryClient.getQueryData(workspacesQueryKeys.joinCode(WS))).toEqual({ join_code: "K7Q2-M9XD" });
    const disable = renderHook(() => useDisableJoinCode(WS), { wrapper });
    await act(() => disable.result.current.mutateAsync());
    expect(queryClient.getQueryData(workspacesQueryKeys.joinCode(WS))).toEqual({ join_code: null });
  });

  it("a wrong code is the server's 404, read once — the lookup is throttled, so never retried", async () => {
    let calls = 0;
    server.use(
      http.get(`${BASE}/join-codes/NOPE`, () => {
        calls += 1;
        return HttpResponse.json({ localizable_error: "error.404.join_code_not_found" }, { status: 404 });
      })
    );
    const queryClient = new QueryClient(); // retries ON by default — the hook must turn them off
    const runtime = createWorkspacesRuntime({ baseUrl: BASE });
    const { result } = renderHook(() => useJoinCodeLookup("NOPE"), {
      wrapper: ({ children }) => (
        <QueryClientProvider client={queryClient}>
          <WorkspacesProvider runtime={runtime}>{children}</WorkspacesProvider>
        </QueryClientProvider>
      ),
    });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error?.code).toBe("error.404.join_code_not_found");
    expect(calls).toBe(1);
  });
});

describe("join requests", () => {
  it("submit and cancel invalidate the caller's standing", async () => {
    server.use(
      http.post(`${BASE}/join-requests`, async ({ request }) => {
        expect(await request.json()).toEqual({ join_code: "K7Q2-M9XD", payload: { unit: "12" } });
        return HttpResponse.json(REQUEST, { status: 201 });
      }),
      http.post(`${BASE}/me/join-requests/${REQUEST.id}/cancel`, () =>
        HttpResponse.json({ ...REQUEST, status: "cancelled" })
      )
    );
    const { wrapper, queryClient } = setup();
    queryClient.setQueryData(workspacesQueryKeys.access(undefined), { is_guest: true, workspaces: [] });
    const submit = renderHook(() => useSubmitJoinRequest(), { wrapper });
    await act(() => submit.result.current.mutateAsync({ join_code: "K7Q2-M9XD", payload: { unit: "12" } }));
    expect(queryClient.getQueryState(workspacesQueryKeys.access(undefined))?.isInvalidated).toBe(true);
    expect(queryClient.getQueryData(workspacesQueryKeys.myJoinRequest(REQUEST.id))).toMatchObject({ status: "pending" });

    const cancel = renderHook(() => useCancelJoinRequest(), { wrapper });
    await act(() => cancel.result.current.mutateAsync(REQUEST.id));
    expect(queryClient.getQueryData(workspacesQueryKeys.myJoinRequest(REQUEST.id))).toMatchObject({ status: "cancelled" });
  });

  it("the admin queue: list pending, approve with a role, decline with a reason (blank when none)", async () => {
    const bodies: unknown[] = [];
    server.use(
      http.get(`${BASE}/${WS}/join-requests`, ({ request }) => {
        expect(new URL(request.url).searchParams.get("status")).toBe("pending");
        return HttpResponse.json({ items: [REQUEST], next_anchor: null, prev_anchor: null, has_next: false, has_prev: false, count: 1 });
      }),
      http.post(`${BASE}/${WS}/join-requests/${REQUEST.id}/approve`, async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ ...REQUEST, status: "approved", role: "member" });
      }),
      http.post(`${BASE}/${WS}/join-requests/${REQUEST.id}/decline`, async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ ...REQUEST, status: "declined" });
      })
    );
    const { wrapper, queryClient } = setup();
    const list = renderHook(() => useJoinRequests(WS, { status: "pending" }), { wrapper });
    await waitFor(() => expect(list.result.current.data?.items).toHaveLength(1));
    queryClient.setQueryData(workspacesQueryKeys.members(WS), { items: [] });

    const approve = renderHook(() => useApproveJoinRequest(WS), { wrapper });
    await act(() => approve.result.current.mutateAsync({ joinRequestId: REQUEST.id, role: "member" }));
    expect(queryClient.getQueryState(workspacesQueryKeys.members(WS))?.isInvalidated).toBe(true);

    const decline = renderHook(() => useDeclineJoinRequest(WS), { wrapper });
    await act(() => decline.result.current.mutateAsync({ joinRequestId: REQUEST.id }));
    expect(bodies).toEqual([{ role: "member" }, { reason: "" }]);
  });

  it("accepting an invitation by id refreshes the list and the caller's standing", async () => {
    server.use(
      http.post(`${BASE}/me/invitations/inv-1/accept`, () => HttpResponse.json(MEMBER))
    );
    const { wrapper, queryClient } = setup();
    queryClient.setQueryData(workspacesQueryKeys.myInvitations(), []);
    queryClient.setQueryData(workspacesQueryKeys.list(), { workspaces: [] });
    const accept = renderHook(() => useAcceptMyInvitation(), { wrapper });
    await act(() => accept.result.current.mutateAsync("inv-1"));
    expect(queryClient.getQueryState(workspacesQueryKeys.myInvitations())?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(workspacesQueryKeys.list())?.isInvalidated).toBe(true);
  });
});

describe("a phone invitation in the invite flow", () => {
  const phonePreview = {
    workspace_name: "Riverside Block 4",
    role: "member",
    email_masked: "",
    status: "pending",
    email_registered: false,
    expires_at: "2026-12-30T10:00:00Z",
    anchor: "phone",
    phone_masked: "+7 *** ***-**-12",
    payload: {},
  };
  const api = () => createWorkspacesApi(createWorkspacesRuntime({ baseUrl: BASE }).client);

  it("no session → the login slot, never the email grant", async () => {
    server.use(http.get(`${BASE}/invitations/${TOKEN}`, () => HttpResponse.json(phonePreview)));
    const flow = createInviteAcceptFlow({ api: api(), token: TOKEN });
    await flow.load(null);
    expect(flow.machine.getState().step).toBe("loginRequired");
    expect(invitationAnchor(phonePreview)).toBe("phone");
  });

  it("signed in with any email → the accept prompt; the server's phone match is the check", async () => {
    server.use(http.get(`${BASE}/invitations/${TOKEN}`, () => HttpResponse.json(phonePreview)));
    const flow = createInviteAcceptFlow({ api: api(), token: TOKEN });
    await flow.load("someone@example.com");
    expect(flow.machine.getState().step).toBe("acceptPrompt");
  });

  it("a claim answered 409 invitation_requires_phone_sign_in routes to the login slot", async () => {
    server.use(
      http.get(`${BASE}/invitations/${TOKEN}`, () =>
        HttpResponse.json({ ...phonePreview, anchor: undefined, phone_masked: undefined })
      ),
      http.post(`${BASE}/invitations/${TOKEN}/claim`, () =>
        HttpResponse.json({ localizable_error: "error.409.invitation_requires_phone_sign_in" }, { status: 409 })
      )
    );
    const flow = createInviteAcceptFlow({ api: api(), token: TOKEN });
    await flow.load(null);
    expect(flow.machine.getState().step).toBe("newUser");
    await flow.claim();
    expect(flow.machine.getState().step).toBe("loginRequired");
  });
});
