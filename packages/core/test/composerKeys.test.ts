// @vitest-environment jsdom
/**
 * The composer keymap: Enter sends; Ctrl/⌘/Shift+Enter break the line at the
 * caret; Alt+Enter and an IME composition stay the browser's; a touch-only
 * device with its on-screen keyboard up keeps Enter as a new line.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  breakLine,
  composerKeyAction,
  enterSends,
  handleComposerKeyDown,
  isImeKey,
} from "../src/dom.js";
import type { ComposerKey, ComposerView } from "../src/dom.js";

const key = (init: Partial<ComposerKey> = {}): ComposerKey => ({
  key: "Enter",
  shiftKey: false,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  ...init,
});

const view = (media: Readonly<Record<string, boolean>>, viewport: number | null): ComposerView =>
  ({
    matchMedia: (query: string) => ({ matches: media[query] ?? false }),
    innerHeight: 800,
    visualViewport: viewport === null ? null : { height: viewport },
  }) as unknown as ComposerView;

const DESKTOP = { "(any-pointer: fine)": true, "(any-hover: hover)": true };
const TOUCH = { "(pointer: coarse)": true };

describe("composerKeyAction", () => {
  it("Enter sends", () => {
    expect(composerKeyAction(key(), true)).toBe("send");
  });

  it("Ctrl+Enter, ⌘+Enter and Shift+Enter break the line", () => {
    expect(composerKeyAction(key({ ctrlKey: true }), true)).toBe("newline");
    expect(composerKeyAction(key({ metaKey: true }), true)).toBe("newline");
    expect(composerKeyAction(key({ shiftKey: true }), true)).toBe("newline");
    expect(composerKeyAction(key({ ctrlKey: true, shiftKey: true }), true)).toBe("newline");
  });

  it("Alt+Enter and every other key stay the browser's", () => {
    expect(composerKeyAction(key({ altKey: true }), true)).toBe("native");
    expect(composerKeyAction(key({ altKey: true, ctrlKey: true }), true)).toBe("native");
    expect(composerKeyAction(key({ key: "a" }), true)).toBe("native");
    expect(composerKeyAction(key({ key: "a", ctrlKey: true }), true)).toBe("native");
  });

  it("an IME composition never sends and never breaks: isComposing on the event or on nativeEvent", () => {
    expect(composerKeyAction(key({ isComposing: true }), true)).toBe("native");
    expect(composerKeyAction(key({ nativeEvent: { isComposing: true } }), true)).toBe("native");
    expect(composerKeyAction(key({ isComposing: true, ctrlKey: true }), true)).toBe("native");
  });

  it("an IME composition never sends: Safari's keyCode 229, on the event or on nativeEvent", () => {
    expect(composerKeyAction(key({ keyCode: 229 }), true)).toBe("native");
    expect(composerKeyAction(key({ nativeEvent: { keyCode: 229 } }), true)).toBe("native");
    expect(composerKeyAction(key({ keyCode: 13 }), true)).toBe("send");
    expect(isImeKey(key({ keyCode: 13, nativeEvent: { isComposing: false, keyCode: 13 } }))).toBe(
      false
    );
  });

  it("where Enter does not send it stays the keyboard's own new line; modifiers still break", () => {
    expect(composerKeyAction(key(), false)).toBe("native");
    expect(composerKeyAction(key({ ctrlKey: true }), false)).toBe("newline");
    expect(composerKeyAction(key({ shiftKey: true }), false)).toBe("newline");
  });
});

describe("enterSends", () => {
  it("a device with a fine pointer or hover always sends", () => {
    expect(enterSends(view(DESKTOP, 400))).toBe(true);
    expect(enterSends(view({ "(pointer: coarse)": true, "(any-pointer: fine)": true }, 400))).toBe(
      true
    );
    expect(enterSends(view({ "(pointer: coarse)": true, "(any-hover: hover)": true }, 400))).toBe(
      true
    );
  });

  it("no window, or no matchMedia, sends", () => {
    expect(enterSends(undefined)).toBe(true);
    expect(enterSends({ innerHeight: 800, visualViewport: null } as unknown as ComposerView)).toBe(
      true
    );
  });

  it("a touch-only device sends only while no on-screen keyboard is up", () => {
    expect(enterSends(view(TOUCH, 400))).toBe(false);
    expect(enterSends(view(TOUCH, 800 - 151))).toBe(false);
    expect(enterSends(view(TOUCH, 800 - 150))).toBe(true);
    expect(enterSends(view(TOUCH, 800))).toBe(true);
  });

  it("a touch-only device with no visualViewport is assumed to type on screen", () => {
    expect(enterSends(view(TOUCH, null))).toBe(false);
  });

  it("reads the real window by default", () => {
    const spy = vi.spyOn(window, "matchMedia").mockImplementation(
      (query: string) => ({ matches: query === "(any-hover: hover)" }) as MediaQueryList
    );
    expect(enterSends()).toBe(true);
    spy.mockRestore();
  });
});

describe("breakLine", () => {
  it("inserts a break at a collapsed caret and puts the caret after it", () => {
    expect(breakLine("ab", 1, 1)).toEqual({ value: "a\nb", caret: 2 });
    expect(breakLine("ab", 0, 0)).toEqual({ value: "\nab", caret: 1 });
    expect(breakLine("ab", 2, 2)).toEqual({ value: "ab\n", caret: 3 });
  });

  it("replaces the selection with the break", () => {
    expect(breakLine("first second", 5, 6)).toEqual({ value: "first\nsecond", caret: 6 });
    expect(breakLine("abcdef", 1, 5)).toEqual({ value: "a\nf", caret: 2 });
  });

  it("tolerates a backwards or out-of-range selection", () => {
    expect(breakLine("abcdef", 5, 1)).toEqual({ value: "a\nf", caret: 2 });
    expect(breakLine("ab", 9, 9)).toEqual({ value: "ab\n", caret: 3 });
  });

  it("refuses to pass maxLength, and counts the replaced selection as freed", () => {
    expect(breakLine("abc", 3, 3, 3)).toBeNull();
    expect(breakLine("abc", 0, 1, 3)).toEqual({ value: "\nbc", caret: 1 });
    expect(breakLine("abc", 3, 3, 4)).toEqual({ value: "abc\n", caret: 4 });
  });

  it("a negative maxLength is the DOM's 'none'", () => {
    expect(breakLine("abc", 3, 3, -1)).toEqual({ value: "abc\n", caret: 4 });
  });
});

describe("handleComposerKeyDown", () => {
  const field = document.createElement("textarea");
  afterEach(() => {
    field.removeAttribute("maxlength");
    field.value = "";
  });

  const keydown = (init: Partial<ComposerKey> = {}) => {
    const preventDefault = vi.fn();
    return { event: { ...key(init), currentTarget: field, preventDefault }, preventDefault };
  };
  const desktop = view(DESKTOP, 800);

  it("Enter sends and keeps the browser from inserting a newline", () => {
    const onSend = vi.fn();
    const onChange = vi.fn();
    field.value = "hello";
    const { event, preventDefault } = keydown();
    expect(handleComposerKeyDown(event, { onSend, onChange, view: desktop })).toBe("send");
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(onChange).not.toHaveBeenCalled();
    expect(preventDefault).toHaveBeenCalled();
  });

  it.each([["ctrlKey"], ["metaKey"], ["shiftKey"]] as const)(
    "%s+Enter writes the break at the caret, over the selection, caret after it",
    (modifier) => {
      const onSend = vi.fn();
      const onChange = vi.fn();
      field.value = "first second";
      field.setSelectionRange(5, 6);
      const { event, preventDefault } = keydown({ [modifier]: true });
      expect(handleComposerKeyDown(event, { onSend, onChange, view: desktop })).toBe("newline");
      expect(onSend).not.toHaveBeenCalled();
      expect(preventDefault).toHaveBeenCalled();
      expect(field.value).toBe("first\nsecond");
      expect(field.selectionStart).toBe(6);
      expect(field.selectionEnd).toBe(6);
      expect(onChange).toHaveBeenCalledWith("first\nsecond");
    }
  );

  it("respects the field's maxLength, and an explicit one over it", () => {
    const onChange = vi.fn();
    field.maxLength = 3;
    field.value = "abc";
    field.setSelectionRange(3, 3);
    const { event, preventDefault } = keydown({ ctrlKey: true });
    expect(handleComposerKeyDown(event, { onSend: vi.fn(), onChange, view: desktop })).toBe(
      "newline"
    );
    expect(preventDefault).toHaveBeenCalled();
    expect(field.value).toBe("abc");
    expect(onChange).not.toHaveBeenCalled();

    field.removeAttribute("maxlength");
    field.value = "abc";
    field.setSelectionRange(3, 3);
    handleComposerKeyDown(keydown({ metaKey: true }).event, {
      onSend: vi.fn(),
      onChange,
      maxLength: 3,
      view: desktop,
    });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("an IME Enter, Alt+Enter and touch-only Enter are left alone", () => {
    const onSend = vi.fn();
    const onChange = vi.fn();
    field.value = "x";
    for (const init of [
      { nativeEvent: { isComposing: true } },
      { keyCode: 229 },
      { altKey: true },
    ] as const) {
      const { event, preventDefault } = keydown(init);
      expect(handleComposerKeyDown(event, { onSend, onChange, view: desktop })).toBe("native");
      expect(preventDefault).not.toHaveBeenCalled();
    }
    const { event, preventDefault } = keydown();
    expect(handleComposerKeyDown(event, { onSend, onChange, view: view(TOUCH, 400) })).toBe(
      "native"
    );
    expect(preventDefault).not.toHaveBeenCalled();
    expect(onSend).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });
});
