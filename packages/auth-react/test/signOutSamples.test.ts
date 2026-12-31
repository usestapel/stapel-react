/** The format of the note, by the samples every writer of it is held to. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import given from "./sign-out-note.samples.json";
import { RENEWAL_LIVES_MS, SIGN_OUT_KEY, createSignOutNotes, idOf, stateOf, verdictOn } from "../src/model/signOutNote.js";
import type { CurrentSession } from "../src/model/signOutNote.js";

interface Sample {
  readonly name: string;
  readonly text: string;
  readonly now: number;
  readonly current: CurrentSession | null;
  readonly verdict: string;
  readonly state: string | null;
  readonly rewritten?: unknown;
}
const samples = given.samples as readonly Sample[];

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

it("the key, and all of them", () => {
  expect(SIGN_OUT_KEY).toBe(given.key);
  expect(samples).toHaveLength(30);
});

it.each(samples)("$name", ({ text, now, current, verdict, state, rewritten }) => {
  vi.setSystemTime(now);
  localStorage.setItem(SIGN_OUT_KEY, text);
  const notes = createSignOutNotes(SIGN_OUT_KEY, undefined);
  const note = notes.read();
  expect(verdictOn(note, current)).toBe(verdict);
  expect(note && stateOf(note)).toBe(state);
  if (rewritten === undefined || !note) return;
  notes.write({ ...note, incomplete: true });
  expect(JSON.parse(localStorage.getItem(SIGN_OUT_KEY) ?? "")).toEqual(rewritten);
});

describe("renewals that are out", () => {
  const key = (id: string): string => `${SIGN_OUT_KEY}.renewals.${id}`;

  it("one key each, honoured whoever wrote it, removed when answered", () => {
    const [one, two] = [createSignOutNotes(SIGN_OUT_KEY, undefined), createSignOutNotes(SIGN_OUT_KEY, undefined)];
    one.renewals.add("a");
    localStorage.setItem(key("b"), String(Date.now() - 20_000));
    expect(localStorage.getItem(key("a"))).toBe(String(Date.now()));
    expect(two.renewals.out()).toBe(RENEWAL_LIVES_MS);
    expect(two.renewals.out("a")).toBe(RENEWAL_LIVES_MS - 20_000);
    one.renewals.remove("a");
    expect(localStorage.getItem(key("a"))).toBeNull();
    expect(localStorage.getItem(key("b"))).not.toBeNull();
  });

  it.each([
    ["a stale one", -RENEWAL_LIVES_MS],
    ["one of the future", 60_000],
    ["an unreadable one", NaN],
  ])("%s counts for nothing and is removed", (_name, ms) => {
    localStorage.setItem(key("a"), String(Date.now() + ms));
    expect(createSignOutNotes(SIGN_OUT_KEY, undefined).renewals.out()).toBe(0);
    expect(localStorage.getItem(key("a"))).toBeNull();
  });

  it("those of the page itself count though the storage was cleared", () => {
    const [one, two] = [createSignOutNotes(SIGN_OUT_KEY, undefined), createSignOutNotes(SIGN_OUT_KEY, undefined)];
    one.renewals.add("a");
    localStorage.clear();
    expect([one.renewals.out(), one.renewals.out("a"), two.renewals.out()]).toEqual([RENEWAL_LIVES_MS, 0, 0]);
    one.renewals.remove("a");
    expect(one.renewals.out()).toBe(0);
  });
});

it("an `id` or `sid` that is no string: as if absent, and the note is read", () => {
  const at = Date.now();
  localStorage.setItem(SIGN_OUT_KEY, JSON.stringify({ account: "u_1", at, id: 7, sid: 42, theirs: 1 }));
  const note = createSignOutNotes(SIGN_OUT_KEY, undefined).read();
  expect(note).toEqual({ account: "u_1", at, theirs: 1 });
  expect(note && idOf(note)).toBe(`u_1 ${at}`);
  expect(verdictOn(note, { account: "u_1", sid: "42", created_at: at - 1 })).toBe("applies");
});
