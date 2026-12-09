import { describe, expect, it } from "vitest";
import {
  canRedoEdit,
  canResetEdit,
  canUndoEdit,
  createHistory,
  currentEdit,
  currentFontSize,
  currentLineWidth,
  EDIT_PALETTE,
  hasChanges,
  imageEditorReducer,
  initImageEditorState,
  pushHistory,
  redoHistory,
  shapeFor,
  undoHistory,
} from "../src/editor/index.js";
import type { ImageEditorAction, ImageEditorState } from "../src/editor/index.js";

const SOURCE = { width: 800, height: 600 };

function run(state: ImageEditorState, ...actions: ImageEditorAction[]): ImageEditorState {
  return actions.reduce(imageEditorReducer, state);
}

const stroke = shapeFor("pencil", EDIT_PALETTE[0].color, 6, [
  { x: 10, y: 10 },
  { x: 40, y: 50 },
]);

describe("history", () => {
  it("push / undo / redo, equal values record nothing, redo cleared by a push", () => {
    let h = createHistory(0, 3);
    h = pushHistory(h, 0);
    expect(h.past).toHaveLength(0);
    h = pushHistory(pushHistory(h, 1), 2);
    expect(h.present).toBe(2);
    h = undoHistory(h);
    expect(h.present).toBe(1);
    h = redoHistory(h);
    expect(h.present).toBe(2);
    h = pushHistory(undoHistory(h), 9);
    expect(h.future).toHaveLength(0);
    expect(redoHistory(h)).toBe(h);
  });

  it("forgets the oldest step past the limit", () => {
    let h = createHistory(0, 2);
    for (let i = 1; i <= 5; i++) h = pushHistory(h, i);
    expect(h.past).toEqual([3, 4]);
    h = undoHistory(undoHistory(undoHistory(h)));
    expect(h.present).toBe(3);
  });
});

describe("imageEditorReducer", () => {
  const fresh = initImageEditorState({ source: SOURCE });

  it("opens empty, in draw mode, with the first tool, red and medium", () => {
    expect(fresh.mode).toBe("draw");
    expect(fresh.tool).toBe("pencil");
    expect(fresh.color).toBe("#e5484d");
    expect(fresh.thickness).toBe("medium");
    expect(canUndoEdit(fresh)).toBe(false);
    expect(hasChanges(fresh)).toBe(false);
    expect(currentLineWidth(fresh)).toBe(6);
    expect(currentFontSize(fresh)).toBe(26);
  });

  it("each change is one undoable step; undo and redo walk them", () => {
    expect(stroke).not.toBeNull();
    if (stroke === null) return;
    const s = run(fresh, { type: "addShape", shape: stroke }, { type: "rotateRight" }, { type: "flipHorizontal" });
    expect(s.history.past).toHaveLength(3);
    const edit = currentEdit(s);
    expect(edit.quarterTurns).toBe(1);
    expect(edit.mirrored).toBe(true);
    const back = run(s, { type: "undo" }, { type: "undo" });
    expect(currentEdit(back).quarterTurns).toBe(0);
    expect(currentEdit(back).shapes).toHaveLength(1);
    expect(canRedoEdit(back)).toBe(true);
    expect(currentEdit(run(back, { type: "redo" }, { type: "redo" }))).toEqual(edit);
  });

  it("tool, colour, thickness and mode are not history steps", () => {
    const s = run(
      fresh,
      { type: "setTool", tool: "arrow" },
      { type: "setColor", color: "#0091ff" },
      { type: "setThickness", thickness: "bold" },
      { type: "setMode", mode: "crop" }
    );
    expect(s.history.past).toHaveLength(0);
    expect([s.tool, s.color, s.thickness, s.mode]).toEqual(["arrow", "#0091ff", "bold", "crop"]);
  });

  it("a full-frame crop is no crop and records nothing", () => {
    const s = run(fresh, { type: "setCrop", crop: { x: 0, y: 0, width: 800, height: 600 } });
    expect(s).toBe(fresh);
  });

  it("reset is one undoable step back to the fresh start", () => {
    if (stroke === null) return;
    const s = run(fresh, { type: "addShape", shape: stroke }, { type: "rotateLeft" }, { type: "reset" });
    expect(currentEdit(s)).toEqual(fresh.start);
    expect(canResetEdit(s)).toBe(false);
    expect(currentEdit(run(s, { type: "undo" })).quarterTurns).toBe(3);
  });

  it("an aspect lock crops centred and survives a turn", () => {
    const s = run(fresh, { type: "setAspect", aspect: 1 });
    expect(currentEdit(s).crop).toEqual({ x: 100, y: 0, width: 600, height: 600 });
    const turned = run(s, { type: "rotateRight" });
    const crop = currentEdit(turned).crop;
    expect(crop).not.toBeNull();
    if (crop !== null) expect(crop.width / crop.height).toBeCloseTo(1);
    const wide = run(fresh, { type: "setAspect", aspect: 16 / 9 }, { type: "rotateRight" });
    const c2 = currentEdit(wide).crop;
    if (c2 !== null) expect(c2.width / c2.height).toBeCloseTo(16 / 9);
  });

  it("a fixed aspect opens cropped, ignores setAspect and keeps it on reset", () => {
    const avatar = initImageEditorState({ source: SOURCE, options: { aspect: 1, tools: [] } });
    expect(avatar.mode).toBe("crop");
    expect(currentEdit(avatar).crop).toEqual({ x: 100, y: 0, width: 600, height: 600 });
    expect(run(avatar, { type: "setAspect", aspect: null })).toBe(avatar);
    expect(run(avatar, { type: "rotateLeft", }, { type: "reset" }).aspect).toBe(1);
  });

  it("re-opening starts from the previous edit and measures changes against it", () => {
    if (stroke === null) return;
    const prior = currentEdit(run(fresh, { type: "addShape", shape: stroke }));
    const reopened = initImageEditorState({ source: SOURCE, initial: prior });
    expect(hasChanges(reopened)).toBe(false);
    expect(canResetEdit(reopened)).toBe(true);
  });
});
