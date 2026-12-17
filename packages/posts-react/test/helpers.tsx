import type { ReactElement, ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PostsProvider, createPostsRuntime } from "../src/index.js";
import type { Post, PostKind, PostPage } from "../src/index.js";

export const BASE = "https://space.test/posts/api/v1/";

export interface Call {
  readonly method: string;
  readonly path: string;
  readonly query: URLSearchParams;
  readonly body: unknown;
}

/** An answer, or `[status, body]`, or a function of the call (for sequences). */
export type Answer = unknown | readonly [number, unknown] | ((call: Call) => unknown);
export type Routes = Record<string, Answer>;

/**
 * The repo's standard mock transport: the WIRE is canned, the client and
 * every hook above it are real. Routes are `METHOD path` relative to the base
 * (`GET posts/7/`), matched exactly; an unrouted call answers 599 so a test
 * never passes on a request it did not expect.
 */
export function routedFetch(routes: Routes, calls: Call[], gate?: Promise<void>): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(href);
    const method = (init?.method ?? "GET").toUpperCase();
    const body = typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : undefined;
    const path = url.pathname.replace("/posts/api/v1/", "");
    const call: Call = { method, path, query: url.searchParams, body };
    calls.push(call);
    if (gate !== undefined) await gate;
    const key = `${method} ${path}`;
    let answer: unknown = Object.hasOwn(routes, key) ? routes[key] : [599, { error: "unrouted", code: "unrouted" }];
    if (typeof answer === "function") answer = (answer as (c: Call) => unknown)(call);
    const [status, payload] =
      Array.isArray(answer) && answer.length === 2 && typeof answer[0] === "number"
        ? (answer as [number, unknown])
        : [200, answer];
    return new Response(status === 204 ? null : JSON.stringify(payload), {
      status,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
}

export function makeClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
}

export function wrapperFor(
  routes: Routes,
  calls: Call[],
  options: { queryClient?: QueryClient; gate?: Promise<void> } = {}
): (props: { children: ReactNode }) => ReactElement {
  const runtime = createPostsRuntime({ baseUrl: BASE, fetch: routedFetch(routes, calls, options.gate) });
  const queryClient = options.queryClient ?? makeClient();
  return function Wrapper(props: { children: ReactNode }): ReactElement {
    return (
      <QueryClientProvider client={queryClient}>
        <PostsProvider runtime={runtime}>{props.children}</PostsProvider>
      </QueryClientProvider>
    );
  };
}

/** The backend's 409/400 envelope. */
export function refusal(status: number, code: string, params: Record<string, unknown> = {}): readonly [number, unknown] {
  return [status, { localizable_error: code, error: code, params }];
}

const NEW = { name: "new", label: "New", terminal: false, stops_due: false, finished: false };
const IN_WORK = { name: "in_work", label: "In work", terminal: false, stops_due: false, finished: false };
const ON_HOLD = { name: "on_hold", label: "On hold", terminal: false, stops_due: true, finished: false };
const DONE = { name: "done", label: "Done", terminal: true, stops_due: false, finished: true };
const TO_IN_WORK = { ...IN_WORK, note: "optional" as const };
const TO_DONE = { ...DONE, note: "required" as const };

export const REQUEST_KIND: PostKind = {
  name: "request",
  title: "optional",
  categories: [{ name: "water", label: "Water" }],
  category_required: true,
  drafts: false,
  premoderation: false,
  audience: false,
  discussion: true,
  extra: "none",
  read: "post",
  reach_default: "scope",
  author_changes_reach: true,
  lifecycle: { name: "requests", initial: "new", states: [NEW, IN_WORK, ON_HOLD, DONE] },
  can_write: true,
  can_publish: false,
  can_assign: true,
};

export const NEWS_KIND: PostKind = {
  ...REQUEST_KIND,
  name: "news",
  categories: [],
  category_required: false,
  drafts: true,
  premoderation: true,
  audience: true,
  lifecycle: null,
  can_write: false,
  can_assign: false,
};

export function makePost(overrides: Partial<Post> = {}): Post {
  return {
    id: 7,
    kind: "request",
    scope_key: "",
    author_id: "u-1",
    author: null,
    title: "Leak",
    body: "Water on the floor",
    images: [],
    cover: null,
    status: "published",
    state: NEW,
    state_changed_at: null,
    due_at: null,
    overdue: false,
    created_at: "2026-12-01T10:00:00Z",
    edited_at: null,
    editable: true,
    deletable: true,
    discussable: true,
    transitions: [TO_IN_WORK, TO_DONE],
    statuses: ["published", "unpublished"],
    category: { name: "water", label: "Water" },
    audience: [],
    published_at: "2026-12-01T10:00:00Z",
    expires_at: null,
    expired: false,
    important: false,
    scope_seq: 12,
    assignee_id: "",
    assignee: null,
    assignable: true,
    updated_at: "2026-12-01T10:00:00Z",
    attention: "waiting",
    status_reason: null,
    status_note: "",
    extra: null,
    reach: "scope",
    reach_editable: false,
    ...overrides,
  };
}

export function page(items: readonly Post[], next: number | null): PostPage {
  return {
    items: [...items],
    next_anchor: next,
    prev_anchor: null,
    has_next: next !== null,
    has_prev: false,
    count: items.length,
  };
}

export const STATES = { NEW, IN_WORK, ON_HOLD, DONE };
export const MOVES = { TO_IN_WORK, TO_DONE };
