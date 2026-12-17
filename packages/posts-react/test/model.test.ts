import { describe, expect, it } from "vitest";
import {
  POSTS_I18N_KEYS,
  attentionBucket,
  attentionKey,
  kindFieldPolicy,
  postStatusReason,
  transitionNeedsNote,
  availablePublicationMoves,
  availableTransitions,
  canTransition,
  clearClientKeys,
  ensureClientKey,
  findKind,
  listPaging,
  memoryClientKeyStorage,
  normalizeListFilter,
  isFinished,
  postActions,
  postReach,
  postReachKey,
  postStateLabel,
  postStatusKey,
  writableKinds,
} from "../src/index.js";
import type { Post, PostKind } from "../src/index.js";
import { MOVES, NEWS_KIND, REQUEST_KIND, STATES, makePost } from "./helpers.js";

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
    const moves = [{ ...STATES.NEW, note: "optional" as const }, MOVES.TO_DONE];
    expect(availableTransitions(makePost({ transitions: moves })).map((s) => s.name)).toEqual([
      "done",
    ]);
    expect(availablePublicationMoves(makePost({ statuses: [] }))).toEqual([]);
    expect(canTransition(makePost(), "done")).toBe(true);
    expect(canTransition(makePost(), "nope")).toBe(false);
  });
});

/** A post as a stapel-posts 0.2.0 server renders it: no `attention`. */
function legacyPost(overrides: Partial<Post> = {}): Post {
  const { attention: _attention, ...rest } = makePost(overrides);
  return rest as Post;
}

describe("attention", () => {
  it("the server's bucket wins, paused included, and null means no lifecycle", () => {
    expect(attentionBucket(makePost({ attention: "paused", state: STATES.ON_HOLD }))).toBe("paused");
    expect(attentionBucket(makePost({ attention: "open", overdue: true }), REQUEST_KIND)).toBe("open");
    expect(attentionBucket(makePost({ attention: null, state: null }))).toBeNull();
    expect(attentionKey("paused")).toBe(POSTS_I18N_KEYS.attentionPaused);
  });

  it("an older wire without attention: closed > overdue > paused > waiting > open", () => {
    expect(attentionBucket(legacyPost({ state: STATES.DONE, overdue: true }), REQUEST_KIND)).toBe("closed");
    expect(attentionBucket(legacyPost({ overdue: true }), REQUEST_KIND)).toBe("overdue");
    expect(attentionBucket(legacyPost({ state: STATES.ON_HOLD, assignee_id: "" }), REQUEST_KIND)).toBe("paused");
    expect(attentionBucket(legacyPost({ assignee_id: "u-2" }), REQUEST_KIND)).toBe("waiting");
    expect(attentionBucket(legacyPost({ state: STATES.IN_WORK, assignee_id: "" }), REQUEST_KIND)).toBe("waiting");
    expect(attentionBucket(legacyPost({ state: STATES.IN_WORK, assignee_id: "u-2" }), REQUEST_KIND)).toBe("open");
    expect(attentionBucket(legacyPost({ state: null }), NEWS_KIND)).toBeNull();
  });
});

describe("what the 0.2.1 wire says up front", () => {
  it("a move's note policy is read from the offered transition", () => {
    const post = makePost();
    expect(transitionNeedsNote(post, "done")).toBe(true);
    expect(transitionNeedsNote(post, "in_work")).toBe(false);
    expect(transitionNeedsNote(post, "nope")).toBe(false);
  });

  it("status_reason maps to a key and carries the note; none for other viewers", () => {
    expect(postStatusReason(makePost({ status: "unpublished", status_reason: "returned", status_note: "Add a photo" })))
      .toEqual({ reason: "returned", key: POSTS_I18N_KEYS.reasonReturned, note: "Add a photo" });
    expect(postStatusReason(makePost())).toBeNull();
  });

  it("kind field policies: title and extra, an older kind without extra reads as none", () => {
    expect(kindFieldPolicy(REQUEST_KIND, "title")).toBe("optional");
    expect(kindFieldPolicy({ ...REQUEST_KIND, extra: "required" }, "extra")).toBe("required");
    const { extra: _extra, ...legacyKind } = REQUEST_KIND;
    expect(kindFieldPolicy(legacyKind as PostKind, "extra")).toBe("none");
  });
});

describe("labels", () => {
  it("statuses are keys; an unknown status gets its own key", () => {
    expect(postStatusKey("pending_moderation")).toBe(POSTS_I18N_KEYS.statusPendingModeration);
    expect(postStatusKey("archived")).toBe(POSTS_I18N_KEYS.statusUnknown);
  });

  it("states are labelled by the kind config, the name is the fallback", () => {
    expect(postStateLabel(STATES.IN_WORK)).toBe("In work");
    expect(postStateLabel({ name: "x", label: "", terminal: false, stops_due: false, finished: false })).toBe("x");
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

describe("reach and finished (stapel-posts 0.4.0)", () => {
  it("postActions.setReach follows reach_editable, never a role", () => {
    expect(postActions(makePost()).setReach).toBe(false);
    expect(postActions(makePost({ reach_editable: true })).setReach).toBe(true);
  });

  it("postReach reads the wire value and falls back to scope on an older server", () => {
    expect(postReach(makePost({ reach: "author" }))).toBe("author");
    expect(postReach({ ...makePost(), reach: undefined } as unknown as Post)).toBe("scope");
    expect(postReachKey("author")).toBe(POSTS_I18N_KEYS.reachAuthor);
    expect(postReachKey("scope")).toBe(POSTS_I18N_KEYS.reachScope);
    expect(postReachKey("galaxy")).toBe(POSTS_I18N_KEYS.reachUnknown);
  });

  it("isFinished follows the state's finished flag, terminal on an older server", () => {
    const base = makePost();
    const state = { name: "done", label: "Done", terminal: false, stops_due: false };
    expect(isFinished(makePost({ state: null }))).toBe(false);
    expect(isFinished({ ...base, state: { ...state, finished: true } })).toBe(true);
    expect(isFinished({ ...base, state: { ...state, finished: false } })).toBe(false);
    expect(isFinished({ ...base, state: { ...state, terminal: true } as never })).toBe(true);
  });
});
