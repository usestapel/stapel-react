/**
 * The editor's state machine, React-free: the edit with its bounded history,
 * the mode, the tool, colour and thickness, and the crop aspect lock. A UI
 * drives it with `useReducer(imageEditorReducer, …, initImageEditorState)`;
 * every action that changes the picture is one undoable step.
 */
import { centeredAspectCrop, cropAtZoom } from "./crop.js";
import { EDIT_PALETTE, fontSizeFor, lineWidthFor } from "./geometry.js";
import type { EditThickness } from "./geometry.js";
import { canRedo, canUndo, createHistory, DEFAULT_HISTORY_LIMIT, pushHistory, redoHistory, undoHistory } from "./history.js";
import type { EditHistory } from "./history.js";
import { emptyEdit, frameOf, isFullFrame, regionOf, sameEdit } from "./model.js";
import { EDIT_TOOLS } from "./model.js";
import type { EditColor, EditRect, EditShape, EditTool, ImageEdit, PixelSize } from "./model.js";
import {
  mirroredHorizontally,
  mirroredVertically,
  rotatedClockwise,
  rotatedCounterClockwise,
} from "./transform.js";

/** What the editor is doing: marking the picture up, or framing / turning / flipping it. */
export type EditorMode = "draw" | "crop";

/** How an editor is set up. */
export interface ImageEditorOptions {
  /** The mode it opens in. Default `"draw"` (`"crop"` when there are no tools). */
  readonly initialMode?: EditorMode;
  /**
   * A fixed crop aspect (width / height; 1 for an avatar). With one, the
   * editor opens on the largest centred crop of that aspect, keeps it, and
   * offers no aspect choice.
   */
  readonly aspect?: number;
  /** The drawing tools offered, in toolbar order; empty = crop only. Default: all. */
  readonly tools?: readonly EditTool[];
  /** The most undo steps kept. Default 50. */
  readonly historyLimit?: number;
  /**
   * How the crop frame is drawn: `"rect"` (default) or `"circle"` for an
   * avatar. Only the drawing differs; the edit keeps the square crop.
   */
  readonly shape?: CropShape;
  /**
   * Offer zoom (a slider, the wheel) on a fixed-aspect crop. Default false, so a
   * host that only sets `aspect` keeps its controls; `avatarEditorOptions` turns it on.
   */
  readonly zoom?: boolean;
}

/** The outline a crop frame is drawn with. */
export type CropShape = "rect" | "circle";

/** The editor's whole state. Treat as immutable. */
export interface ImageEditorState {
  /** The edit the editor opened with (what "changes" are measured against). */
  readonly opened: ImageEdit;
  /** The fresh start reset goes back to. */
  readonly start: ImageEdit;
  readonly history: EditHistory<ImageEdit>;
  readonly mode: EditorMode;
  readonly tools: readonly EditTool[];
  readonly tool: EditTool;
  readonly color: EditColor;
  readonly thickness: EditThickness;
  /** The crop aspect lock (width / height), or null for a free crop. */
  readonly aspect: number | null;
  /** Whether the aspect is fixed by the options (no choice offered). */
  readonly aspectFixed: boolean;
  /** The crop frame's outline. */
  readonly shape: CropShape;
  /** Whether zoom is offered (needs a fixed aspect). */
  readonly zoomable: boolean;
  /** The present edit came from `setZoom`: the next `setZoom` joins its undo step. Any other action ends the run. */
  readonly zoomRun: boolean;
}

/** Everything the state machine does. */
export type ImageEditorAction =
  | { readonly type: "apply"; readonly edit: ImageEdit }
  | { readonly type: "addShape"; readonly shape: EditShape }
  | { readonly type: "setCrop"; readonly crop: EditRect | null }
  | { readonly type: "undo" }
  | { readonly type: "redo" }
  | { readonly type: "reset" }
  | { readonly type: "rotateLeft" }
  | { readonly type: "rotateRight" }
  | { readonly type: "flipHorizontal" }
  | { readonly type: "flipVertical" }
  | { readonly type: "setMode"; readonly mode: EditorMode }
  | { readonly type: "setTool"; readonly tool: EditTool }
  | { readonly type: "setColor"; readonly color: EditColor }
  | { readonly type: "setThickness"; readonly thickness: EditThickness }
  | { readonly type: "setAspect"; readonly aspect: number | null }
  /**
   * With a locked aspect: the crop at this zoom (1 = the largest centred crop), around its own centre.
   * Consecutive `setZoom` actions are one undo step (a slider drag, a wheel burst); `newStep` starts a new one.
   */
  | { readonly type: "setZoom"; readonly zoom: number; readonly newStep?: boolean };

/** The input of {@link initImageEditorState}. */
export interface ImageEditorInit {
  /** The picture's upright size at full resolution. */
  readonly source: PixelSize;
  /** A previous edit of the same picture to continue from. */
  readonly initial?: ImageEdit | null;
  readonly options?: ImageEditorOptions;
}

/** The edit an editor starts from on a fresh picture: empty, or the centred crop of the fixed aspect. */
export function startEdit(source: PixelSize, aspect: number | null): ImageEdit {
  const base = emptyEdit(source);
  if (aspect === null) return base;
  const frame = frameOf(base);
  const crop = centeredAspectCrop(frame, aspect);
  return isFullFrame(crop, frame) ? base : { ...base, crop };
}

/** The state a fresh editor opens in. */
export function initImageEditorState(init: ImageEditorInit): ImageEditorState {
  const options = init.options ?? {};
  const aspect = options.aspect !== undefined && options.aspect > 0 ? options.aspect : null;
  const start = startEdit(init.source, aspect);
  const opened = init.initial ?? start;
  const tools = options.tools ?? EDIT_TOOLS;
  return {
    opened,
    start,
    history: createHistory(opened, options.historyLimit ?? DEFAULT_HISTORY_LIMIT),
    mode: options.initialMode ?? (tools.length === 0 ? "crop" : "draw"),
    tools,
    tool: tools[0] ?? "pencil",
    color: EDIT_PALETTE[0].color,
    thickness: "medium",
    aspect,
    aspectFixed: aspect !== null,
    shape: options.shape ?? "rect",
    zoomable: options.zoom === true && aspect !== null,
    zoomRun: false,
  };
}

function keepAspect(edit: ImageEdit, aspect: number | null): ImageEdit {
  if (aspect === null) return edit;
  const frame = frameOf(edit);
  const crop = edit.crop;
  if (crop !== null && Math.abs(crop.width / crop.height - aspect) < 0.01) return edit;
  const centred = centeredAspectCrop(frame, aspect);
  return { ...edit, crop: isFullFrame(centred, frame) ? null : centred };
}

function step(state: ImageEditorState, next: ImageEdit): ImageEditorState {
  const history = pushHistory(state.history, next, sameEdit);
  return history === state.history ? state : { ...state, history, zoomRun: false };
}

/** A zoom step: joins the previous zoom step's undo entry while the run lasts. */
function stepZoom(state: ImageEditorState, next: ImageEdit, newStep: boolean): ImageEditorState {
  const h = state.history;
  if (!newStep && state.zoomRun && h.past.length > 0) {
    if (sameEdit(next, h.present)) return state;
    return { ...state, history: { ...h, present: next, future: [] } };
  }
  const history = pushHistory(h, next, sameEdit);
  return history === h ? state : { ...state, history, zoomRun: true };
}

/** The pure transition function. */
export function imageEditorReducer(state: ImageEditorState, action: ImageEditorAction): ImageEditorState {
  const edit = state.history.present;
  switch (action.type) {
    case "apply":
      return step(state, action.edit);
    case "addShape":
      return step(state, { ...edit, shapes: [...edit.shapes, action.shape] });
    case "setCrop": {
      const crop = action.crop !== null && isFullFrame(action.crop, frameOf(edit)) ? null : action.crop;
      return step(state, { ...edit, crop });
    }
    case "undo": {
      const history = undoHistory(state.history);
      return history === state.history ? state : { ...state, history, zoomRun: false };
    }
    case "redo": {
      const history = redoHistory(state.history);
      return history === state.history ? state : { ...state, history, zoomRun: false };
    }
    case "reset": {
      const next = step(state, state.start);
      return state.aspectFixed ? next : { ...next, aspect: null };
    }
    case "rotateLeft":
      return step(state, keepAspect(rotatedCounterClockwise(edit), state.aspect));
    case "rotateRight":
      return step(state, keepAspect(rotatedClockwise(edit), state.aspect));
    case "flipHorizontal":
      return step(state, mirroredHorizontally(edit));
    case "flipVertical":
      return step(state, mirroredVertically(edit));
    case "setMode":
      return state.mode === action.mode ? state : { ...state, mode: action.mode };
    case "setTool":
      return state.tool === action.tool ? state : { ...state, tool: action.tool };
    case "setColor":
      return state.color === action.color ? state : { ...state, color: action.color };
    case "setThickness":
      return state.thickness === action.thickness ? state : { ...state, thickness: action.thickness };
    case "setZoom": {
      if (state.aspect === null || !Number.isFinite(action.zoom)) return state;
      const crop = cropAtZoom(regionOf(edit), frameOf(edit), state.aspect, action.zoom);
      return stepZoom(state, { ...edit, crop: isFullFrame(crop, frameOf(edit)) ? null : crop }, action.newStep === true);
    }
    case "setAspect": {
      if (state.aspectFixed) return state;
      const aspect = action.aspect !== null && action.aspect > 0 ? action.aspect : null;
      const withLock = { ...state, aspect, zoomRun: false };
      return aspect === null ? withLock : step(withLock, keepAspect(edit, aspect));
    }
  }
}

/** The edit as it stands. */
export function currentEdit(state: ImageEditorState): ImageEdit {
  return state.history.present;
}

/** Whether there is a step to undo. */
export function canUndoEdit(state: ImageEditorState): boolean {
  return canUndo(state.history);
}

/** Whether there is a step to redo. */
export function canRedoEdit(state: ImageEditorState): boolean {
  return canRedo(state.history);
}

/** Whether the edit differs from the one the editor opened with. */
export function hasChanges(state: ImageEditorState): boolean {
  return !sameEdit(state.history.present, state.opened);
}

/** Whether reset would change anything. */
export function canResetEdit(state: ImageEditorState): boolean {
  return !sameEdit(state.history.present, state.start);
}

/** Line width of a new mark on the current frame. */
export function currentLineWidth(state: ImageEditorState): number {
  return lineWidthFor(state.thickness, frameOf(state.history.present));
}

/** Font size of new text on the current frame. */
export function currentFontSize(state: ImageEditorState): number {
  return fontSizeFor(state.thickness, frameOf(state.history.present));
}
