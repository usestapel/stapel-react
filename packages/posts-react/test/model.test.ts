import { describe, expect, it } from "vitest";
import {
  POSTS_I18N_KEYS,
  attentionBucket,
  availablePublicationMoves,
  availableTransitions,
  canTransition,
  clearClientKeys,
  ensureClientKey,
  findKind,
  listPaging,
  memoryClientKeyStorage,
  normalizeListFilter,
  postActions,
  postStateLabel,
  postStatusKey,
  writableKinds,
} from "../src/index.js";
import { NEWS_KIND, REQUEST_KIND, STATES, makePost } from "./helpers.js";

describe("actions come from the server's flags, never from roles", () => {
  it("postActions mirrors editable/deletable/discussable/assignable and the move lists", () => {
    const post = makePost({ editable: false, deletable: true, discussable: false, assignable: true });
    const actions = postActions(post);
    expect(actions).toMatchObject({ edit: false, delete: true, discuss: false, assign: true });
    expect(actions.transitions.map((s) => s.name)).toEqual(["in_work", "done"]);
    expect(actions.publication).toEqual(["unpublished"]);
  });

  it("a viewer with no moves gets none; the current state is never offered", () => {
    expect(availableTransitions(makePost({ transitions: [] }))).toEqual([]);
    expect(availableTransitions(makePost({ transitions: [STATES.NEW, STATES.DONE] })).map((s) => s.name)).toEqual([
      "done",
    ]);
    expect(availablePublicationMoves(makePost({ statuses: [] }))).toEqual([]);
    expect(canTransition(makePost(), "done")).toBe(true);
    expect(canTransition(makePost(), "nope")).toBe(false);
  });
});

describe("attention", () => {
  it("closed > overdue > waiting (initial or unassigned) > open; null without a lifecycle", () => {
    expect(attentionBucket(makePost({ state: STATES.DONE, overdue: true }), REQUEST_KIND)).toBe("closed");
    expect(attentionBucket(makePost({ overdue: true }), REQUEST_KIND)).toBe("overdue");
    expect(attentionBucket(makePost({ assignee_id: "u-2" }), REQUEST_KIND)).toBe("waiting");
    expect(attentionBucket(makePost({ state: STATES.IN_WORK, assignee_id: "" }), REQUEST_KIND)).toBe("waiting");
    expect(attentionBucket(makePost({ state: STATES.IN_WORK, assignee_id: "u-2" }), REQUEST_KIND)).toBe("open");
    expect(attentionBucket(makePost({ state: null }), NEWS_KIND)).toBeNull();
  });
});

describe("labels", () => {
  it("statuses are keys; an unknown status gets its own key", () => {
    expect(postStatusKey("pending_moderation")).toBe(POSTS_I18N_KEYS.statusPendingModeration);
    expect(postStatusKey("archived")).toBe(POSTS_I18N_KEYS.statusUnknown);
  });

  it("states are labelled by the kind config, the name is the fallback", () => {
    expect(postStateLabel(STATES.IN_WORK)).toBe("In work");
    expect(postStateLabel({ name: "x", label: "", terminal: false })).toBe("x");
    expect(postStateLabel(null)).toBeNull();
  });
});

describe("kinds, paging, filters", () => {
  it("finds kinds and the writable ones", () => {
    expect(findKind([REQUEST_KIND, NEWS_KIND], "news")?.name).toBe("news");
    expect(writableKinds([REQUEST_KIND, NEWS_KIND]).map((k) => k.name)).toEqual(["request"]);
  });

  it("newest pages by anchor, every other ordering by position", () => {
    expect(listPaging(undefined)).toBe("anchor");
    expect(listPaging("newest")).toBe("anchor");
    expect(listPaging("attention")).toBe("position");
  });

  it("two spellings of one filter share a cache key", () => {
    expect(normalizeListFilter({ status: ["published", "draft"], q: " ", anchor: 5 })).toEqual(
      normalizeListFilter({ status: ["draft", "published"] })
    );
  });
});

describe("client keys", () => {
  it("a key is minted once per draft and cleared on sign-out", () => {
    const storage = memoryClientKeyStorage();
    const a = ensureClientKey(storage, "d-1");
    expect(ensureClientKey(storage, "d-1")).toBe(a);
    expect(ensureClientKey(storage, "d-2")).not.toBe(a);
    storage.setItem("other", "keep");
    clearClientKeys(storage);
    expect(storage.getItem("stapel.posts.client_key:d-1")).toBeNull();
    expect(storage.getItem("other")).toBe("keep");
  });
});
