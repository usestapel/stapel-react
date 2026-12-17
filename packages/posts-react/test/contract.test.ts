// @vitest-environment node
/**
 * The contract test — every operation stapel-posts declares in its pinned
 * `docs/schema.json` is reached by a `PostsApi` method, and every request the
 * client puts on the wire is one the schema declares.
 *
 * The operation list is read from the GENERATED `src/api/generated/schema.ts`
 * (drift-gated against the pinned schema by `pnpm gen:api:check`), not from a
 * hand-kept table: a backend release that adds an endpoint regenerates that
 * file and fails here until the client maps it.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createStapelClient } from "@stapel/core";
import { createPostsApi } from "../src/index.js";
import type { PostsApi } from "../src/index.js";

const BASE = "https://posts.test/posts/api/v1/";
const PREFIX = "/posts/api/v1";

/** `METHOD /path/{param}/` for every operation in the generated schema. */
function declaredOperations(): string[] {
  const src = readFileSync("src/api/generated/schema.ts", "utf8");
  const pathsBlock = src.slice(src.indexOf("export interface paths {"), src.indexOf("export type webhooks"));
  const ops: string[] = [];
  const pathRe = /^ {4}"([^"]+)": \{([\s\S]*?)^ {4}\};/gm;
  for (const m of pathsBlock.matchAll(pathRe)) {
    const [, path, body] = m;
    for (const op of (body ?? "").matchAll(/^ {8}(get|put|post|delete|patch): operations\["(\w+)"\];/gm)) {
      ops.push(`${(op[1] ?? "").toUpperCase()} ${path ?? ""}`);
    }
  }
  return ops.sort();
}

/** The declared query parameters of each operation, from the same file. */
function declaredQueryParams(): Map<string, Set<string>> {
  const src = readFileSync("src/api/generated/schema.ts", "utf8");
  const opsBlock = src.slice(src.indexOf("export interface operations {"));
  const out = new Map<string, Set<string>>();
  for (const m of opsBlock.matchAll(/^ {4}(\w+): \{\n {8}parameters: \{\n {12}query\??: \{([\s\S]*?)^ {12}\};/gm)) {
    const names = [...(m[2] ?? "").matchAll(/^ {16}(\w+)\??:/gm)].map((n) => n[1] ?? "");
    out.set(m[1] ?? "", new Set(names));
  }
  return out;
}

interface WireCall {
  readonly method: string;
  readonly pathname: string;
  readonly query: URLSearchParams;
}

const POST = { id: 7, transitions: [], statuses: [] };

async function driveEveryMethod(): Promise<{ calls: WireCall[]; methods: string[] }> {
  const calls: WireCall[] = [];
  const client = createStapelClient({
    baseUrl: BASE,
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const url = new URL(href);
      calls.push({ method: (init?.method ?? "GET").toUpperCase(), pathname: url.pathname, query: url.searchParams });
      const status = init?.method === "DELETE" ? 204 : 200;
      return new Response(status === 204 ? null : JSON.stringify(url.pathname.endsWith("/kinds/") ? [] : POST), {
        status,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch,
  });
  const api = createPostsApi(client);
  const drive: { readonly [K in Exclude<keyof PostsApi, "client">]: () => Promise<unknown> } = {
    kinds: () => api.kinds(),
    list: () =>
      api.list({
        kind: ["request"],
        status: ["published", "draft"],
        state: "new",
        stateIn: ["new", "in_work"],
        terminal: false,
        finished: true,
        category: ["water"],
        mine: true,
        overdue: true,
        assignee: "me",
        expired: "any",
        q: "#12",
        ordering: "attention",
        anchor: 20,
        limit: 20,
      }),
    post: () => api.post(7),
    create: () => api.create({ kind: "request", body: "x", client_key: "k" }),
    update: () => api.update(7, { title: "t" }),
    remove: () => api.remove(7),
    movePublication: () => api.movePublication(7, { to_status: "published" }),
    transition: () => api.transition(7, { to_state: "done", from_state: "new" }),
    assign: () => api.assign(7, { assignee_id: "u-1" }),
    setReach: () => api.setReach(7, { reach: "author" }),
    assignees: () => api.assignees(7, { limit: 10 }),
    assignments: () => api.assignments(7),
    history: () => api.history(7, "reach"),
    audience: () => api.audience("request", ["block-a"]),
    openDiscussion: () => api.openDiscussion(7),
  };
  for (const run of Object.values(drive)) await run();
  return { calls, methods: Object.keys(drive) };
}

/** `/posts/api/v1/posts/7/assign/` → `/posts/api/v1/posts/{post_id}/assign/`. */
function template(pathname: string): string {
  return pathname.replace(/\/posts\/\d+\//, "/posts/{post_id}/");
}

describe("contract: the client covers the pinned schema", () => {
  it("reads a non-empty operation list from the generated schema", () => {
    expect(declaredOperations().length).toBeGreaterThanOrEqual(13);
  });

  it("every declared operation is reached by a PostsApi method, and nothing else is called", async () => {
    const { calls } = await driveEveryMethod();
    const called = [...new Set(calls.map((c) => `${c.method} ${template(c.pathname)}`))].sort();
    expect(called).toEqual(declaredOperations());
  });

  it("every PostsApi method is driven (a new method must be added to this test)", async () => {
    const api = createPostsApi(createStapelClient({ baseUrl: BASE }));
    const { methods } = await driveEveryMethod();
    expect(Object.keys(api).filter((k) => k !== "client").sort()).toEqual([...methods].sort());
  });

  it("sends only declared query parameters, lists comma-joined", async () => {
    const { calls } = await driveEveryMethod();
    const declared = declaredQueryParams();
    const byOp: Record<string, string> = {
      [`GET ${PREFIX}/posts/`]: "posts_list",
      [`GET ${PREFIX}/posts/audience/`]: "posts_audience_retrieve",
      [`GET ${PREFIX}/posts/{post_id}/history/`]: "posts_history_list",
      [`GET ${PREFIX}/posts/{post_id}/assignees/`]: "posts_assignees_retrieve",
    };
    for (const call of calls) {
      const keys = [...call.query.keys()];
      if (keys.length === 0) continue;
      const op = byOp[`${call.method} ${template(call.pathname)}`];
      expect(op, `${call.method} ${call.pathname}`).toBeDefined();
      const allowed = declared.get(op ?? "") ?? new Set<string>();
      expect(keys.filter((k) => !allowed.has(k)), op).toEqual([]);
      for (const k of new Set(keys)) expect(call.query.getAll(k), k).toHaveLength(1);
    }
    const list = calls.find((c) => c.pathname === `${PREFIX}/posts/` && c.method === "GET");
    expect(list?.query.get("status")).toBe("published,draft");
    expect(list?.query.get("state__in")).toBe("new,in_work");
    expect(list?.query.get("terminal")).toBe("false");
    expect(list?.query.get("direction")).toBe("next");
  });
});
