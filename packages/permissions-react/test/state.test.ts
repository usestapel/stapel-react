/** The prompt state's text form — the Kotlin layer's `StateCodecTest` plus the repository store. */
import { describe, expect, it } from "vitest";
import {
  decodePromptState,
  encodePromptState,
  EMPTY_PROMPT_STATE,
  repositoryPromptStore,
} from "../src/index.js";
import type { PermissionPromptState } from "../src/index.js";

const state: PermissionPromptState = {
  answers: { microphone: "final", notifications: "may_ask_again" },
  scenarios: {
    "chat.voice": { lastShown: { ask: 1000, denied_soft: 2000 }, asks: 1, deniedShown: 1, never: false },
    "notify.message_sent": { lastShown: { denied_destructive: 3000 }, asks: 2, deniedShown: 2, never: true },
  },
};

describe("the prompt state codec", () => {
  it("round-trips", () => {
    expect(decodePromptState(encodePromptState(state))).toEqual(state);
  });

  it("writes the Kotlin layer's format, byte for byte", () => {
    expect(encodePromptState(state)).toBe(
      [
        "stapel.permissions 1",
        "a microphone final",
        "a notifications may",
        "s chat.voice ask=1000 denied_soft=2000 asks=1 denied=1 never=0",
        "s notify.message_sent denied_destructive=3000 asks=2 denied=2 never=1",
        "",
      ].join("\n")
    );
  });

  it("skips what it cannot read instead of throwing", () => {
    expect(decodePromptState(null)).toEqual(EMPTY_PROMPT_STATE);
    expect(decodePromptState("another format\ns x asks=1")).toEqual(EMPTY_PROMPT_STATE);
    const damaged = decodePromptState(
      "stapel.permissions 1\na Bad!Id final\na camera sometimes\ns ok asks=x denied=2 ask=abc never=1\nz junk\n"
    );
    expect(damaged).toEqual({
      answers: {},
      scenarios: { ok: { lastShown: {}, asks: 0, deniedShown: 2, never: true } },
    });
  });

  it("the default store persists through core's repository (localStorage under jsdom)", async () => {
    const store = repositoryPromptStore("permissions-test");
    await store.save(state);
    expect(await repositoryPromptStore("permissions-test").load()).toEqual(state);
    expect(Object.keys(localStorage).some((k) => k.includes("permissions-test"))).toBe(true);
  });
});
