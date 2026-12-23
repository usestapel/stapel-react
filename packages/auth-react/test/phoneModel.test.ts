/** The phone rules and the caret model under every phone field. */
import { describe, expect, it } from "vitest";
import {
  formatPhoneDigits,
  phoneDigitsToE164,
  phoneProblem,
  readPhoneDigits,
} from "../src/model/phoneNumber.js";
import { applyMaskDiff, applyMaskOp, displayPosition, maskOpOf, rawIndex } from "../src/model/maskedEdit.js";
import type { MaskEdit, MaskSpec } from "../src/model/maskedEdit.js";

describe("reading a whole number", () => {
  it.each([
    ["RU", "8 (800) 555-35-35", "78005553535"],
    ["RU", "800 555 35 35", "78005553535"],
    ["RU", "+44 (0)7911 123456", "447911123456"],
    ["RU", "447911123456", "447911123456"],
    ["US", "011 44 7911 123456", "447911123456"],
    // Valid both ways: German national numbers are written with a 0.
    ["DE", "4915123456789", "4915123456789"],
    // Brazilian ones are not.
    ["BR", "55999999999", "5555999999999"],
    ["GB", "447911123456", "447911123456"],
    ["DE", "0151 23456789", "4915123456789"],
    ["HU", "06 20 123 4567", "36201234567"],
    ["IT", "06 1234 5678", "390612345678"],
    ["IN", "919812345678", "919812345678"],
    ["RU", "\uFF0B\uFF17 900 000 00 00", "79000000000"],
    [null, "79000000000", "79000000000"],
    ["ZZ", "+79000000000", "79000000000"],
  ])("%s: %s", (country, text, digits) => {
    expect(readPhoneDigits(text, country)).toBe(digits);
  });
});

describe("what stops a number", () => {
  it.each([
    ["+79000000000", null],
    // Well formed but unassigned: the server's call.
    ["+15550001111", null],
    ["+7900", "incomplete"],
    ["+79000000000123", "too_long"],
    ["+784312345678", "too_long"],
    // Possible lengths the metadata has no number for: the server's call.
    ["+32159212696", null],
    ["+59973820146", null],
    ["+790000000001234", null],
    ["+4915112345678901234", "too_long"],
    ["+", "invalid"],
  ])("%s → %s", (value, problem) => {
    expect(phoneProblem(value)).toBe(problem);
  });

  it("drops a trunk zero kept after an international code", () => {
    expect(phoneDigitsToE164("4407911123456")).toBe("+447911123456");
  });
});

const spec: MaskSpec = {
  format: formatPhoneDigits,
  insert: ({ raw, start, end, text }): MaskEdit | null => {
    const digits = text.replace(/\D/g, "");
    return digits === ""
      ? null
      : { raw: raw.slice(0, start) + digits + raw.slice(end), caret: start + digits.length };
  },
  cleared: () => "7",
};
const RAW = "79161234567";
const SHOWN = formatPhoneDigits(RAW);

describe("the caret model", () => {
  it("Backspace and Delete at every position take exactly one digit and stay there", () => {
    for (let at = 0; at <= SHOWN.length; at += 1) {
      const digit = rawIndex(SHOWN, at);
      const back = applyMaskOp(spec, RAW, SHOWN, at, at, { kind: "delete", direction: "backward", unit: "char" });
      expect(back, `backspace ${String(at)}`).toEqual(
        digit === 0 ? null : { raw: RAW.slice(0, digit - 1) + RAW.slice(digit), caret: digit - 1 }
      );
      const forward = applyMaskOp(spec, RAW, SHOWN, at, at, { kind: "delete", direction: "forward", unit: "char" });
      expect(forward, `delete ${String(at)}`).toEqual(
        digit === RAW.length ? null : { raw: RAW.slice(0, digit) + RAW.slice(digit + 1), caret: digit }
      );
    }
  });

  it("a caret maps to the display and back to the same digit", () => {
    for (let digit = 0; digit <= RAW.length; digit += 1) {
      expect(rawIndex(SHOWN, displayPosition(SHOWN, digit))).toBe(digit);
    }
  });

  it("word and line deletions, and clearing everything", () => {
    const end = SHOWN.length;
    const word = applyMaskOp(spec, RAW, SHOWN, end, end, { kind: "delete", direction: "backward", unit: "word" });
    expect(word).toEqual({ raw: "791612345", caret: 9 });
    const line = applyMaskOp(spec, RAW, SHOWN, end, end, { kind: "delete", direction: "backward", unit: "line" });
    expect(line).toEqual({ raw: "7", caret: 1 });
    const all = applyMaskOp(spec, RAW, SHOWN, 0, end, { kind: "delete", direction: "forward", unit: "char" });
    expect(all).toEqual({ raw: "7", caret: 1 });
  });

  it("names browser edits and refuses the ones it cannot model", () => {
    expect(maskOpOf("insertText", "5")).toEqual({ kind: "insert", text: "5", typed: true });
    expect(maskOpOf("insertFromPaste", "55")).toEqual({ kind: "insert", text: "55", typed: false });
    // A key is typing in any script; what comes from elsewhere is not, however short.
    expect(maskOpOf("insertText", "\u{1E955}")).toMatchObject({ typed: true });
    expect(maskOpOf("insertText", "380")).toMatchObject({ typed: false });
    expect(maskOpOf("insertFromPaste", "5")).toMatchObject({ typed: false });
    expect(maskOpOf("insertReplacementText", "5")).toMatchObject({ typed: false });
    expect(maskOpOf("insertFromComposition", "380")).toMatchObject({ typed: false });
    expect(maskOpOf("deleteWordBackward", null)).toEqual({ kind: "delete", direction: "backward", unit: "word" });
    expect(maskOpOf("deleteByCut", null)).toEqual({ kind: "delete", direction: "forward", unit: "char" });
    expect(maskOpOf("historyUndo", null)).toBeUndefined();
  });

  it("recovers an edit from its result when the browser did not announce it", () => {
    // Android composition: a digit typed after "+7 916".
    const typed = applyMaskDiff(spec, RAW, SHOWN, "+7 9160 123 45 67", "insertCompositionText");
    expect(typed).toEqual({ raw: "791601234567", caret: 5 });
    // Backspace that only removed a separator takes the digit before it.
    const separator = applyMaskDiff(spec, RAW, SHOWN, "+7 916123 45 67", "deleteContentBackward");
    expect(separator).toEqual({ raw: "7911234567", caret: 3 });
  });
});
