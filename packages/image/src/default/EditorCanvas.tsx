/**
 * The picture being edited: one canvas that draws the working copy and the
 * marks through the same render plan the exporter uses, plus the pointer
 * gestures (one pointer draws or drags the crop; a second pointer cancels the
 * gesture in progress) and the inline text field of the text tool.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, Dispatch, FormEvent, PointerEvent as ReactPointerEvent, ReactElement } from "react";
import { MAX_CROP_ZOOM, cropHandleAt, cropZoom, moveCrop, resizeCrop, resizeCropLocked } from "../editor/crop.js";
import type { CropHandle } from "../editor/crop.js";
import { outlineColorFor, shapeFor, textFont } from "../editor/geometry.js";
import { frameOf, fullCrop } from "../editor/model.js";
import type { EditColor, EditPoint, EditRect, PixelSize } from "../editor/model.js";
import { drawPicture, executeOps } from "../editor/render.js";
import type { Canvas2D, DecodedPicture } from "../editor/render.js";
import { currentEdit, currentFontSize, currentLineWidth } from "../editor/state.js";
import type { ImageEditorAction, ImageEditorState } from "../editor/state.js";
import { drawOps, renderPlan, scaleMatrix, thenMatrix, translateMatrix } from "../editor/transform.js";
import type { Matrix } from "../editor/transform.js";
import { clampPoint, fitView, frameToView, viewToFrame } from "../editor/viewport.js";
import type { EditorView } from "../editor/viewport.js";
import { IMAGE_EDITOR_EVENTS } from "../analytics/events.js";
import { useEditorTracking } from "./tracking.js";

/** Chrome colours of the stage, read from the theme by the caller. */
export interface StageColors {
  /** Behind the picture. */
  readonly backdrop: string;
  /** Over the part of the frame the crop cuts away. */
  readonly mask: string;
  /** The crop frame, its grid and its handles. */
  readonly frame: string;
}

export interface EditorCanvasProps {
  readonly picture: DecodedPicture;
  readonly state: ImageEditorState;
  readonly dispatch: Dispatch<ImageEditorAction>;
  readonly colors: StageColors;
  /** Space kept free around the picture, in CSS pixels. */
  readonly padding: number;
  readonly label: string;
  readonly textLabel: string;
  readonly textPlaceholder: string;
}

/** A finger-sized grab for touch and pen, a tighter one for a mouse (CSS pixels). */
const GRAB_TOUCH = 44;
const GRAB_MOUSE = 20;
/** The smallest pointer step that adds a pencil point, in CSS pixels. */
const MIN_STEP = 1.5;
/** Wheel zoom: a delta of this many pixels multiplies the zoom by e. */
const WHEEL_ZOOM_PIXELS = 400;
/** A wheel burst ends after this long without an event; the next one is a new undo step. */
const WHEEL_IDLE_MS = 300;
/** Crop handle arm length and width, in CSS pixels. */
const HANDLE_ARM = 18;
const HANDLE_WIDTH = 4;

type Gesture =
  | { readonly kind: "stroke"; readonly pointerId: number; points: EditPoint[] }
  | {
      readonly kind: "crop";
      readonly pointerId: number;
      readonly handle: CropHandle;
      readonly from: EditPoint;
      readonly start: EditRect;
      draft: EditRect;
    };

interface TextDraft {
  readonly at: EditPoint;
  readonly color: EditColor;
  readonly size: number;
  readonly value: string;
}

function strokeRect(ctx: Canvas2D, r: EditRect): void {
  ctx.strokeRect(r.x, r.y, r.width, r.height);
}

function paintCropOverlay(ctx: Canvas2D, view: EditorView, crop: EditRect, colors: StageColors, base: Matrix, circle: boolean): void {
  const s = view.scale;
  const r: EditRect = {
    x: (crop.x - view.region.x) * s,
    y: (crop.y - view.region.y) * s,
    width: crop.width * s,
    height: crop.height * s,
  };
  ctx.save();
  ctx.setTransform(base.a, base.b, base.c, base.d, base.tx, base.ty);
  ctx.beginPath();
  ctx.rect(0, 0, view.size.width, view.size.height);
  if (circle) ctx.ellipse(r.x + r.width / 2, r.y + r.height / 2, r.width / 2, r.height / 2, 0, 0, Math.PI * 2);
  else ctx.rect(r.x, r.y, r.width, r.height);
  ctx.fillStyle = colors.mask;
  ctx.fill("evenodd");
  if (circle) {
    ctx.strokeStyle = colors.frame;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(r.x + r.width / 2, r.y + r.height / 2, r.width / 2, r.height / 2, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    return;
  }
  ctx.strokeStyle = colors.frame;
  ctx.globalAlpha = 0.5;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const k of [1, 2]) {
    ctx.moveTo(r.x + (r.width * k) / 3, r.y);
    ctx.lineTo(r.x + (r.width * k) / 3, r.y + r.height);
    ctx.moveTo(r.x, r.y + (r.height * k) / 3);
    ctx.lineTo(r.x + r.width, r.y + (r.height * k) / 3);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.lineWidth = 1.5;
  strokeRect(ctx, r);
  ctx.lineWidth = HANDLE_WIDTH;
  ctx.lineCap = "square";
  const arm = Math.min(HANDLE_ARM, r.width / 2, r.height / 2);
  const corners: readonly (readonly [number, number, number, number])[] = [
    [r.x, r.y, 1, 1],
    [r.x + r.width, r.y, -1, 1],
    [r.x, r.y + r.height, 1, -1],
    [r.x + r.width, r.y + r.height, -1, -1],
  ];
  ctx.beginPath();
  for (const [x, y, dx, dy] of corners) {
    ctx.moveTo(x + dx * arm, y);
    ctx.lineTo(x, y);
    ctx.lineTo(x, y + dy * arm);
  }
  ctx.stroke();
  ctx.restore();
}

export function EditorCanvas(props: EditorCanvasProps): ReactElement {
  const { picture, state, dispatch, colors, padding } = props;
  const { tracked } = useEditorTracking();
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gestureRef = useRef<Gesture | null>(null);
  const pointersRef = useRef<Set<number>>(new Set());
  const frameRequest = useRef<number | null>(null);
  const [stage, setStage] = useState<PixelSize>({ width: 0, height: 0 });
  const [text, setText] = useState<TextDraft | null>(null);
  const textRef = useRef<HTMLInputElement>(null);

  const edit = currentEdit(state);
  const { width: frameWidth, height: frameHeight } = frameOf(edit);
  const frame = useMemo(() => ({ width: frameWidth, height: frameHeight }), [frameWidth, frameHeight]);
  const crop = edit.crop;
  const view = useMemo(
    () => fitView(state.mode === "crop" ? fullCrop(frame) : (crop ?? fullCrop(frame)), stage, padding),
    [state.mode, crop, frame, stage, padding]
  );
  const textDraftRef = useRef<TextDraft | null>(null);
  textDraftRef.current = text;

  useLayoutEffect(() => {
    const el = stageRef.current;
    if (el === null) return undefined;
    const measure = (): void => {
      const r = el.getBoundingClientRect();
      setStage((prev) =>
        prev.width === r.width && prev.height === r.height ? prev : { width: r.width, height: r.height }
      );
    };
    measure();
    if (typeof ResizeObserver !== "function") return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    if (canvas === null || stage.width <= 0 || stage.height <= 0) return;
    const dpr = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
    const w = Math.round(stage.width * dpr);
    const h = Math.round(stage.height * dpr);
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (ctx === null) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = colors.backdrop;
    ctx.fillRect(0, 0, w, h);
    const base = thenMatrix(translateMatrix(view.offsetX, view.offsetY), scaleMatrix(dpr, dpr));
    const plan = renderPlan(edit, view.size, view.region);
    ctx.save();
    ctx.setTransform(base.a, base.b, base.c, base.d, base.tx, base.ty);
    ctx.beginPath();
    ctx.rect(0, 0, view.size.width, view.size.height);
    ctx.clip();
    drawPicture(ctx, picture, edit.source, plan, base);
    executeOps(ctx, plan.ops, base);
    const g = gestureRef.current;
    if (g !== null && g.kind === "stroke") {
      const draft = shapeFor(state.tool, state.color, currentLineWidth(state), g.points);
      if (draft !== null) {
        executeOps(ctx, drawOps([draft], view.region.x, view.region.y, view.scale, view.scale), base);
      }
    }
    ctx.restore();
    if (state.mode === "crop") {
      const shown = g !== null && g.kind === "crop" ? g.draft : (crop ?? fullCrop(frame));
      paintCropOverlay(ctx, view, shown, colors, base, state.shape === "circle");
    }
  }, [colors, crop, edit, frame, picture, stage, state, view]);

  // A frame requested during a gesture may run after the gesture's dispatch has
  // re-rendered: it must paint the newest state, not the closure it was asked from.
  const paintRef = useRef(paint);
  const schedulePaint = useCallback(() => {
    if (frameRequest.current !== null) return;
    frameRequest.current = requestAnimationFrame(() => {
      frameRequest.current = null;
      paintRef.current();
    });
  }, []);

  useEffect(() => {
    paintRef.current = paint;
    paint();
  }, [paint]);

  useEffect(
    () => () => {
      if (frameRequest.current !== null) cancelAnimationFrame(frameRequest.current);
    },
    []
  );

  useEffect(() => {
    if (text !== null) textRef.current?.focus();
  }, [text]);

  // Wheel zoom on a zoomable fixed-aspect crop: a native listener (React's is passive), one undo step per burst,
  // and the page scrolls on as usual whenever the wheel would not change the zoom.
  const stateRef = useRef(state);
  stateRef.current = state;
  const wheelFresh = useRef(true);
  const wheelTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return undefined;
    const onWheel = (e: WheelEvent): void => {
      const current = stateRef.current;
      if (!current.zoomable || current.aspect === null || e.deltaY === 0) return;
      const e1 = currentEdit(current);
      const f = frameOf(e1);
      const zoom = cropZoom(e1.crop ?? fullCrop(f), f, current.aspect);
      const pixels = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
      const next = Math.min(MAX_CROP_ZOOM, Math.max(1, zoom * Math.exp(-pixels / WHEEL_ZOOM_PIXELS)));
      if (Math.abs(next - zoom) < 1e-6) return;
      e.preventDefault();
      dispatch({ type: "setZoom", zoom: next, newStep: wheelFresh.current });
      wheelFresh.current = false;
      if (wheelTimer.current !== null) clearTimeout(wheelTimer.current);
      wheelTimer.current = setTimeout(() => {
        wheelFresh.current = true;
        wheelTimer.current = null;
      }, WHEEL_IDLE_MS);
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      canvas.removeEventListener("wheel", onWheel);
      if (wheelTimer.current !== null) clearTimeout(wheelTimer.current);
    };
  }, [dispatch]);

  const commitText = useCallback(() => {
    const draft = textDraftRef.current;
    if (draft === null) return;
    textDraftRef.current = null;
    setText(null);
    if (draft.value.trim().length > 0) {
      dispatch({
        type: "addShape",
        shape: { type: "text", color: draft.color, size: draft.size, at: draft.at, text: draft.value.trimEnd() },
      });
    }
  }, [dispatch]);

  // Escape closes the text field before anything else hears it.
  useEffect(() => {
    if (text === null) return undefined;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setText(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [text]);

  const pointAt = (e: ReactPointerEvent<HTMLCanvasElement>): EditPoint => {
    const box = e.currentTarget.getBoundingClientRect();
    return viewToFrame(view, { x: e.clientX - box.left, y: e.clientY - box.top });
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    // Keeps focus where it is: the press must not blur the text field it opens.
    e.preventDefault();
    pointersRef.current.add(e.pointerId);
    if (pointersRef.current.size > 1) {
      gestureRef.current = null;
      schedulePaint();
      return;
    }
    if (text !== null) {
      commitText();
      return;
    }
    const p = pointAt(e);
    if (state.mode === "crop") {
      const shown = crop ?? fullCrop(frame);
      const grab = (e.pointerType === "mouse" ? GRAB_MOUSE : GRAB_TOUCH) / view.scale;
      const handle = cropHandleAt(p, shown, grab);
      if (handle === null) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      gestureRef.current = { kind: "crop", pointerId: e.pointerId, handle, from: p, start: shown, draft: shown };
      return;
    }
    const inside = clampPoint(p, view.region);
    if (state.tool === "text") {
      setText({ at: inside, color: state.color, size: currentFontSize(state), value: "" });
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    gestureRef.current = { kind: "stroke", pointerId: e.pointerId, points: [inside] };
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    const g = gestureRef.current;
    if (g === null || g.pointerId !== e.pointerId) return;
    const p = pointAt(e);
    if (g.kind === "stroke") {
      const q = clampPoint(p, view.region);
      const last = g.points[g.points.length - 1];
      const step = MIN_STEP / view.scale;
      if (last !== undefined && Math.abs(q.x - last.x) < step && Math.abs(q.y - last.y) < step) return;
      g.points = state.tool === "pencil" ? [...g.points, q] : [g.points[0] ?? q, q];
    } else if (g.handle === "inside") {
      g.draft = moveCrop(g.start, p.x - g.from.x, p.y - g.from.y, frame);
    } else {
      g.draft =
        state.aspect !== null
          ? resizeCropLocked(g.start, g.handle, p, frame, state.aspect)
          : resizeCrop(g.start, g.handle, p, frame);
    }
    schedulePaint();
  };

  const endGesture = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    pointersRef.current.delete(e.pointerId);
    const g = gestureRef.current;
    if (g === null || g.pointerId !== e.pointerId) return;
    gestureRef.current = null;
    if (g.kind === "stroke") {
      const shape = shapeFor(state.tool, state.color, currentLineWidth(state), g.points);
      if (shape !== null) dispatch({ type: "addShape", shape });
    } else {
      dispatch({ type: "setCrop", crop: g.draft });
    }
    schedulePaint();
  };

  const onPointerCancel = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    pointersRef.current.delete(e.pointerId);
    if (gestureRef.current?.pointerId === e.pointerId) gestureRef.current = null;
    schedulePaint();
  };

  const onSubmitText = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    commitText();
  };

  const textAt = text === null ? null : frameToView(view, text.at);
  const textStyle: CSSProperties | undefined =
    text === null || textAt === null
      ? undefined
      : {
          position: "absolute",
          left: textAt.x,
          top: textAt.y,
          font: textFont(Math.max(12, text.size * view.scale)),
          color: text.color,
          background: outlineColorFor(text.color),
          border: "none",
          outline: "none",
          padding: 0,
          margin: 0,
          maxWidth: Math.max(0, view.offsetX + view.size.width - textAt.x),
        };

  return (
    <div
      ref={stageRef}
      style={{ position: "absolute", inset: 0, overflow: "hidden", background: colors.backdrop }}
    >
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={props.label}
        data-testid="image-editor-canvas"
        data-mode={state.mode}
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", touchAction: "none" }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={tracked(
          IMAGE_EDITOR_EVENTS.canvasGesture,
          (_e: ReactPointerEvent<HTMLCanvasElement>) => ({
            mode: state.mode,
            tool: state.mode === "crop" ? "crop" : state.tool,
          }),
          endGesture
        )}
        onPointerCancel={onPointerCancel}
      />
      {text !== null ? (
        <form
          onSubmit={tracked(IMAGE_EDITOR_EVENTS.textAdded, {}, onSubmitText)}
          style={{ margin: 0 }}
        >
          <input
            ref={textRef}
            aria-label={props.textLabel}
            placeholder={props.textPlaceholder}
            data-testid="image-editor-text"
            value={text.value}
            size={Math.max(8, text.value.length + 1)}
            style={textStyle}
            onChange={(e) => {
              const value = e.target.value;
              setText((d) => (d === null ? d : { ...d, value }));
            }}
            onBlur={commitText}
          />
        </form>
      ) : null}
    </div>
  );
}
