/**
 * `<ImageEditor>` — the default antd skin of the image editor: crop (free or a
 * fixed aspect), quarter turns, flips, pencil / arrow / line / rectangle /
 * text marks in the shared palette, undo / redo / reset. It edits a
 * `stapel.image-edit` value over the pristine source and, on Done, renders it
 * once ({@link renderEdit}); the result carries both, so a host can store the
 * edit and re-open the editor on the original later.
 *
 * Touch and mouse through pointer events; Ctrl/Cmd+Z undoes, Ctrl/Cmd+Shift+Z
 * and Ctrl+Y redo, Escape leaves (asking first when there are changes). It
 * fills its parent: give it a sized box (a full-screen sheet on a phone).
 */
import { useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import type { ChangeEvent, ReactElement, RefObject } from "react";
import { Alert, Button, Segmented, Slider, Spin, theme as antdTheme } from "antd";
import { spacing } from "@stapel/tokens-antd";
import type { ThemeMode } from "@stapel/tokens-antd";
import { SkinConfirm, SkinTheme } from "@stapel/tokens-antd/skin";
import { EDIT_PALETTE, EDIT_THICKNESSES, shapesOutside } from "../editor/geometry.js";
import type { EditPaletteName, EditThickness } from "../editor/geometry.js";
import { frameOf, fullCrop, isEmptyEdit } from "../editor/model.js";
import type { EditTool, ImageEdit, PixelSize } from "../editor/model.js";
import { avatarEditorOptions, renderAvatar } from "../editor/avatar.js";
import type { AvatarOptions } from "../editor/avatar.js";
import { MAX_CROP_ZOOM, cropZoom } from "../editor/crop.js";
import { ImageDecodeError } from "../editor/decodeError.js";
import { decodePicture, renderEdit, workingCopy } from "../editor/render.js";
import type { DecodedPicture, DownscalePolicy } from "../editor/render.js";
import {
  canRedoEdit,
  canResetEdit,
  canUndoEdit,
  currentEdit,
  hasChanges,
  imageEditorReducer,
  initImageEditorState,
} from "../editor/state.js";
import type { EditorMode, ImageEditorOptions } from "../editor/state.js";
import { IMAGE_EDITOR_EVENTS } from "../analytics/events.js";
import { IMAGE_EDITOR_I18N_KEYS as K } from "../i18n/keys.js";
import type { ImageEditorI18nKey } from "../i18n/keys.js";
import { useEditorCopy } from "./copy.js";
import { EditorCanvas } from "./EditorCanvas.js";
import type { StageColors } from "./EditorCanvas.js";
import { IMAGE_EDITOR_CLASS, IMAGE_EDITOR_STYLE_HREF, editorPart, imageEditorCss } from "./editorStyle.js";
import {
  CloseGlyph,
  CheckGlyph,
  CropGlyph,
  FlipHorizontalGlyph,
  FlipVerticalGlyph,
  PencilGlyph,
  RedoGlyph,
  ResetGlyph,
  RotateLeftGlyph,
  RotateRightGlyph,
  ToolGlyph,
  UndoGlyph,
} from "./icons.js";
import { useEditorTracking } from "./tracking.js";

/** What `<ImageEditor>` hands back on Done. */
export interface ImageEditorResult {
  /** The edit, in the shared format (`encodeImageEdit` writes it). */
  readonly edit: ImageEdit;
  /** The rendered picture; the source itself when nothing changed. */
  readonly blob: Blob;
  /** Whether the edit changes anything (false: `blob` is the untouched source). */
  readonly changed: boolean;
}

export interface ImageEditorProps {
  /** The pristine picture (a `File` from an input, a fetched `Blob`). EXIF orientation is honoured. */
  readonly source: Blob;
  /** A previous edit of the same picture to continue from (re-opening never flattens). */
  readonly initialEdit?: ImageEdit | null;
  /** Fixed aspect, tools offered, opening mode, history depth. */
  readonly options?: ImageEditorOptions;
  /** How the result is sized and encoded. Default: 1920 x 1080 box, JPEG 0.8, under 1 MiB. Ignored in avatar mode. */
  readonly policy?: DownscalePolicy;
  /**
   * Avatar mode: a locked square crop drawn as a circle, zoom slider and wheel, turns and flips, no drawing marks;
   * the result is a square of `size` px (default 512), a PNG when the crop has transparency and no `background` is
   * named, otherwise a JPEG. `true` takes the defaults.
   */
  readonly avatar?: boolean | AvatarOptions;
  /** The edit was accepted and rendered. */
  readonly onDone: (result: ImageEditorResult) => void;
  /** The editor was left without a result (after confirming when there were changes). */
  readonly onCancel: () => void;
  /**
   * The picture does not open and the person picked another file: hand it back as `source`, with no `initialEdit`.
   * Without it such a picture offers no choice of another.
   */
  readonly onPickAnother?: (file: File) => void;
  /**
   * The picture does not open and the person takes it as it is: `source`, unedited and not re-encoded. Pass it only
   * where the server accepts any file. Without it the offer is not made.
   */
  readonly onUseOriginal?: (source: Blob) => void;
  /** Pin the theme side (a demo showing both). Defaults to the document's live mode. */
  readonly mode?: ThemeMode;
  readonly "data-testid"?: string;
}

const TOOL_KEYS: Readonly<Record<EditTool, ImageEditorI18nKey>> = {
  pencil: K.toolPencil,
  arrow: K.toolArrow,
  line: K.toolLine,
  rect: K.toolRect,
  text: K.toolText,
};

const COLOR_KEYS: Readonly<Record<EditPaletteName, ImageEditorI18nKey>> = {
  red: K.colorRed,
  orange: K.colorOrange,
  green: K.colorGreen,
  blue: K.colorBlue,
  white: K.colorWhite,
  black: K.colorBlack,
};

const THICKNESS_KEYS: Readonly<Record<EditThickness, ImageEditorI18nKey>> = {
  thin: K.thin,
  medium: K.medium,
  bold: K.bold,
};

/** Thickness dots, smallest to largest, on the spacing scale. */
const THICKNESS_DOT: Readonly<Record<EditThickness, number>> = {
  thin: spacing[1],
  medium: spacing[2],
  bold: spacing[3],
};

/** What the picker of another picture shows: the formats every browser opens, so not the one that just failed. */
const PICKABLE = "image/jpeg,image/png,image/webp,image/gif";

/** The aspect choices of a free crop, `[width, height]`; null = free. */
export const CROP_ASPECTS: readonly (readonly [number, number] | null)[] = [
  null,
  [1, 1],
  [4, 3],
  [3, 4],
  [16, 9],
  [9, 16],
];

function aspectId(a: readonly [number, number] | null): string {
  return a === null ? "free" : `${String(a[0])}:${String(a[1])}`;
}

function luma(color: string): number {
  const m = /^#([0-9a-f]{6})/i.exec(color);
  if (m === null || m[1] === undefined) return 0;
  const v = parseInt(m[1], 16);
  return ((v >> 16) & 0xff) * 0.299 + ((v >> 8) & 0xff) * 0.587 + (v & 0xff) * 0.114;
}

type Load =
  | { readonly status: "loading" }
  | { readonly status: "failed"; readonly error: unknown }
  | { readonly status: "ready"; readonly picture: DecodedPicture; readonly source: PixelSize };

export function ImageEditor(props: ImageEditorProps): ReactElement {
  return (
    <SkinTheme
      {...(props.mode !== undefined ? { mode: props.mode } : {})}
      surface="raised"
      className={editorPart("root")}
      style={{ height: "100%", minHeight: 0, display: "flex", flexDirection: "column" }}
      {...(props["data-testid"] !== undefined ? { "data-testid": props["data-testid"] } : {})}
    >
      <style href={IMAGE_EDITOR_STYLE_HREF} precedence="default">
        {imageEditorCss()}
      </style>
      <EditorLoader {...props} />
    </SkinTheme>
  );
}

function EditorLoader(props: ImageEditorProps): ReactElement {
  const t = useEditorCopy();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const place = useRef<HTMLElement>(null);
  /** Another picture was picked: the pressed button goes away with the failure and must not take the focus along. */
  const picked = useRef(false);
  /** The focus was last put outside the editor: it is the person's and stays there. */
  const away = useRef(false);

  useEffect(() => {
    const onFocus = (e: FocusEvent): void => {
      away.current = place.current !== null && !e.composedPath().includes(place.current);
    };
    document.addEventListener("focusin", onFocus);
    return () => document.removeEventListener("focusin", onFocus);
  }, []);

  useEffect(() => {
    let alive = true;
    let held: DecodedPicture | null = null;
    setLoad({ status: "loading" });
    decodePicture(props.source)
      .then((full) => {
        const source = { width: full.width, height: full.height };
        const picture = workingCopy(full);
        if (!alive) {
          picture.close();
          return;
        }
        held = picture;
        setLoad({ status: "ready", picture, source });
      })
      .catch((error: unknown) => {
        if (alive) setLoad({ status: "failed", error });
      });
    return () => {
      alive = false;
      held?.close();
    };
  }, [props.source]);

  useEffect(() => {
    if (!picked.current) return;
    if (!away.current) place.current?.focus({ preventScroll: true });
    if (load.status !== "loading") picked.current = false;
  }, [load]);

  if (load.status === "ready") {
    return <LoadedEditor {...props} place={place} picture={load.picture} decoded={load.source} />;
  }
  const { onPickAnother } = props;
  return (
    <div
      ref={(el) => {
        place.current = el;
      }}
      tabIndex={-1}
      role="status"
      className={IMAGE_EDITOR_CLASS}
      style={{
        flex: 1,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: spacing[4],
        padding: spacing[4],
        outline: "none",
      }}
    >
      {load.status === "loading" ? (
        <Spin aria-label={t(K.loading)} />
      ) : (
        <LoadFailure
          {...props}
          {...(onPickAnother !== undefined
            ? {
                onPickAnother: (file: File) => {
                  picked.current = true;
                  away.current = false;
                  onPickAnother(file);
                },
              }
            : {})}
          error={load.error}
        />
      )}
    </div>
  );
}

/** Why the picture does not open, and what can be done about it. */
function LoadFailure(props: ImageEditorProps & { readonly error: unknown }): ReactElement {
  const { error, source, onCancel, onPickAnother, onUseOriginal } = props;
  const t = useEditorCopy();
  const { tracked } = useEditorTracking();
  const input = useRef<HTMLInputElement>(null);
  const reason =
    error instanceof ImageDecodeError
      ? error.reason === "unsupported"
        ? t(K.loadUnsupported, { format: error.format ?? "" })
        : t(K.loadDamaged)
      : undefined;
  return (
    <>
      <Alert type="error" showIcon title={t(K.loadFailed)} description={reason} data-testid="image-editor-load-failed" />
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: spacing[2] }}>
        {onPickAnother !== undefined ? (
          <>
            <input
              ref={input}
              type="file"
              accept={PICKABLE}
              hidden
              data-testid="image-editor-pick-another-input"
              onChange={tracked(IMAGE_EDITOR_EVENTS.anotherPicked, {}, (e: ChangeEvent<HTMLInputElement>) => {
                const file = e.target.files?.[0];
                // Emptied, so that picking the same file once more is a change too.
                e.target.value = "";
                if (file !== undefined) onPickAnother(file);
              })}
            />
            <Button
              type="primary"
              data-testid="image-editor-pick-another"
              data-analytics="none"
              data-analytics-reason="opens the system's file picker; the picked file is the event"
              onClick={() => input.current?.click()}
            >
              {t(K.pickAnother)}
            </Button>
          </>
        ) : null}
        {onUseOriginal !== undefined ? (
          <Button
            data-testid="image-editor-use-original"
            onClick={tracked(IMAGE_EDITOR_EVENTS.originalUsed, {}, () => onUseOriginal(source))}
          >
            {t(K.useOriginal)}
          </Button>
        ) : null}
        <Button
          data-testid="image-editor-cancel"
          onClick={tracked(IMAGE_EDITOR_EVENTS.cancelled, { via: "button" }, onCancel)}
        >
          {t(K.cancel)}
        </Button>
      </div>
    </>
  );
}

interface LoadedProps extends ImageEditorProps {
  readonly place: RefObject<HTMLElement | null>;
  readonly picture: DecodedPicture;
  readonly decoded: PixelSize;
}

function LoadedEditor(props: LoadedProps): ReactElement {
  const { picture, onDone, onCancel } = props;
  const t = useEditorCopy();
  const { token } = antdTheme.useToken();
  const { track, tracked } = useEditorTracking();
  const [state, dispatch] = useReducer(
    imageEditorReducer,
    {
      source: props.initialEdit?.source ?? props.decoded,
      initial: props.initialEdit ?? null,
      ...(props.avatar ? { options: avatarEditorOptions(props.options) } : props.options !== undefined ? { options: props.options } : {}),
    },
    initImageEditorState
  );
  // A slider drag or key press is one undo step: the first change after it starts a new one.
  const zoomFresh = useRef(true);
  const [busy, setBusy] = useState(false);
  const [exportFailed, setExportFailed] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const edit = currentEdit(state);
  const canUndo = canUndoEdit(state);
  const canRedo = canRedoEdit(state);
  const canReset = canResetEdit(state);
  const changed = hasChanges(state);
  const zoom = state.aspect !== null && state.zoomable ? cropZoom(edit.crop ?? fullCrop(frameOf(edit)), frameOf(edit), state.aspect) : 1;
  const marksOutside =
    state.mode === "crop" && edit.crop !== null && shapesOutside(edit.shapes, edit.crop ?? fullCrop(frameOf(edit)));

  // The stage is dark in both themes (the darker of text and surface) and the
  // crop frame is the lighter of the two, so it reads over any picture.
  const textIsDarker = luma(token.colorText) < luma(token.colorBgContainer);
  const colors: StageColors = {
    backdrop: textIsDarker ? token.colorText : token.colorBgContainer,
    mask: token.colorBgMask,
    frame: textIsDarker ? token.colorBgContainer : token.colorText,
  };

  const requestCancel = (): void => {
    if (busy) return;
    if (changed) setConfirming(true);
    else onCancel();
  };

  const finish = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setExportFailed(false);
    try {
      const blob = props.avatar
        ? await renderAvatar(props.source, edit, { ...(props.avatar === true ? {} : props.avatar), picture })
        : await renderEdit(props.source, edit, {
            picture,
            ...(props.policy !== undefined ? { policy: props.policy } : {}),
          });
      setBusy(false);
      onDone({ edit, blob, changed: props.avatar ? true : !isEmptyEdit(edit) });
    } catch {
      setBusy(false);
      setExportFailed(true);
    }
  };

  // A layout effect: the shortcuts are live in the commit that shows the
  // editor, not a passive-effect flush later (an early Escape would be lost).
  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (target !== null && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === "z" && !e.shiftKey) {
        e.preventDefault();
        if (!canUndo) return;
        track(IMAGE_EDITOR_EVENTS.undone, { via: "shortcut" });
        dispatch({ type: "undo" });
      } else if (mod && ((key === "z" && e.shiftKey) || key === "y")) {
        e.preventDefault();
        if (!canRedo) return;
        track(IMAGE_EDITOR_EVENTS.redone, { via: "shortcut" });
        dispatch({ type: "redo" });
      } else if (e.key === "Escape" && !confirming && !busy) {
        e.preventDefault();
        track(IMAGE_EDITOR_EVENTS.cancelled, { via: "shortcut" });
        if (changed) setConfirming(true);
        else onCancel();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [busy, canRedo, canUndo, changed, confirming, onCancel, track]);

  const bar = {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: spacing[2],
  } as const;
  const choice = {
    className: editorPart("choice"),
    classNames: { item: editorPart("option"), label: editorPart("label"), icon: editorPart("icon") },
  };

  return (
    <section
      ref={props.place}
      tabIndex={-1}
      className={IMAGE_EDITOR_CLASS}
      aria-label={t(K.title)}
      data-testid="image-editor"
      data-mode={state.mode}
      style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", color: token.colorText, outline: "none" }}
    >
      <div className={editorPart("bar")} style={{ ...bar, justifyContent: "space-between", flexWrap: "nowrap", borderBottom: `1px solid ${token.colorBorderSecondary}` }}>
        <Button
          type="text"
          className={editorPart("word")}
          icon={<CloseGlyph />}
          classNames={{ icon: editorPart("icon") }}
          data-testid="image-editor-cancel"
          onClick={tracked(IMAGE_EDITOR_EVENTS.cancelled, { via: "button" }, requestCancel)}
        >
          {t(K.cancel)}
        </Button>
        <div style={{ display: "flex", alignItems: "center", gap: spacing[1] }}>
          <Button
            type="text"
            icon={<UndoGlyph />}
            aria-label={t(K.undo)}
            data-testid="image-editor-undo"
            disabled={!canUndo}
            onClick={tracked(IMAGE_EDITOR_EVENTS.undone, { via: "button" }, () => dispatch({ type: "undo" }))}
          />
          <Button
            type="text"
            icon={<RedoGlyph />}
            aria-label={t(K.redo)}
            data-testid="image-editor-redo"
            disabled={!canRedo}
            onClick={tracked(IMAGE_EDITOR_EVENTS.redone, { via: "button" }, () => dispatch({ type: "redo" }))}
          />
        </div>
        <Button
          type="primary"
          className={editorPart("word")}
          icon={<CheckGlyph />}
          classNames={busy ? {} : { icon: editorPart("icon") }}
          loading={busy}
          data-testid="image-editor-done"
          onClick={tracked(IMAGE_EDITOR_EVENTS.done, { changed: !isEmptyEdit(edit) }, () => void finish())}
        >
          {busy ? t(K.preparing) : t(K.done)}
        </Button>
      </div>

      <div style={{ position: "relative", flex: 1, minHeight: 0 }}>
        <EditorCanvas
          picture={picture}
          state={state}
          dispatch={dispatch}
          colors={colors}
          padding={spacing[4]}
          label={t(K.canvas)}
          textLabel={t(K.textLabel)}
          textPlaceholder={t(K.textPlaceholder)}
        />
      </div>

      {exportFailed ? <Alert type="error" banner showIcon title={t(K.exportFailed)} /> : null}
      {marksOutside ? <Alert type="warning" banner showIcon title={t(K.marksOutside)} /> : null}

      <div className={editorPart("bar")} style={{ ...bar, flexDirection: "column", borderTop: `1px solid ${token.colorBorderSecondary}` }}>
        {state.mode === "draw" ? (
          <>
            <div role="radiogroup" aria-label={t(K.tools)} style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: spacing[1] }}>
              {state.tools.map((tool) => (
                <Button
                  key={tool}
                  role="radio"
                  aria-checked={state.tool === tool}
                  aria-label={t(TOOL_KEYS[tool])}
                  data-testid={`image-editor-tool-${tool}`}
                  type={state.tool === tool ? "primary" : "text"}
                  icon={<ToolGlyph tool={tool} />}
                  onClick={tracked(IMAGE_EDITOR_EVENTS.toolSelected, { tool }, () => dispatch({ type: "setTool", tool }))}
                />
              ))}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: spacing[3] }}>
              <div role="radiogroup" aria-label={t(K.palette)} style={{ display: "flex", gap: spacing[1] }}>
                {EDIT_PALETTE.map((entry, index) => (
                  <Button
                    key={entry.name}
                    role="radio"
                    aria-checked={state.color === entry.color}
                    aria-label={t(COLOR_KEYS[entry.name])}
                    data-testid={`image-editor-color-${entry.name}`}
                    type="text"
                    shape="circle"
                    onClick={tracked(IMAGE_EDITOR_EVENTS.colorPicked, { index }, () =>
                      dispatch({ type: "setColor", color: entry.color })
                    )}
                    icon={
                      <span
                        aria-hidden="true"
                        style={{
                          display: "block",
                          width: spacing[5],
                          height: spacing[5],
                          borderRadius: "50%",
                          background: entry.color,
                          boxShadow:
                            state.color === entry.color
                              ? `0 0 0 2px ${token.colorBgContainer}, 0 0 0 4px ${token.colorPrimary}`
                              : `inset 0 0 0 1px ${token.colorBorder}`,
                        }}
                      />
                    }
                  />
                ))}
              </div>
              <div role="radiogroup" aria-label={t(K.thickness)} style={{ display: "flex", gap: spacing[1] }}>
                {EDIT_THICKNESSES.map((thickness) => (
                  <Button
                    key={thickness}
                    role="radio"
                    aria-checked={state.thickness === thickness}
                    aria-label={t(THICKNESS_KEYS[thickness])}
                    data-testid={`image-editor-thickness-${thickness}`}
                    type={state.thickness === thickness ? "primary" : "text"}
                    shape="circle"
                    onClick={tracked(IMAGE_EDITOR_EVENTS.thicknessPicked, { thickness }, () =>
                      dispatch({ type: "setThickness", thickness })
                    )}
                    icon={
                      <span
                        aria-hidden="true"
                        style={{
                          display: "block",
                          width: THICKNESS_DOT[thickness],
                          height: THICKNESS_DOT[thickness],
                          borderRadius: "50%",
                          background: "currentColor",
                        }}
                      />
                    }
                  />
                ))}
              </div>
            </div>
          </>
        ) : (
          <>
            {!state.aspectFixed ? (
              <Segmented
                {...choice}
                aria-label={t(K.aspect)}
                data-testid="image-editor-aspect"
                value={aspectId(CROP_ASPECTS.find((a) => a !== null && Math.abs(a[0] / a[1] - (state.aspect ?? 0)) < 1e-6) ?? null)}
                options={CROP_ASPECTS.map((a) => ({
                  value: aspectId(a),
                  label: a === null ? t(K.aspectFree) : t(K.aspectRatio, { width: a[0], height: a[1] }),
                }))}
                onChange={tracked(
                  IMAGE_EDITOR_EVENTS.aspectPicked,
                  (value: string) => ({ aspect: value }),
                  (value: string) => {
                    const picked = CROP_ASPECTS.find((a) => aspectId(a) === value) ?? null;
                    dispatch({ type: "setAspect", aspect: picked === null ? null : picked[0] / picked[1] });
                  }
                )}
              />
            ) : null}
            {state.zoomable ? (
              <div
                data-testid="image-editor-zoom"
                data-analytics="none"
                data-analytics-reason="bookkeeping for undo grouping; the slider change is the interaction"
                style={{ boxSizing: "border-box", width: "min(100%, 336px)", padding: `0 ${String(spacing[2])}px` }}
                onPointerDownCapture={() => (zoomFresh.current = true)}
                onKeyUpCapture={() => (zoomFresh.current = true)}
                onBlurCapture={() => (zoomFresh.current = true)}
              >
                <Slider
                  className={editorPart("zoom")}
                  aria-label={t(K.zoom)}
                  min={1}
                  max={MAX_CROP_ZOOM}
                  step={0.01}
                  tooltip={{ open: false }}
                  value={zoom}
                  onChange={(value: number) => {
                    dispatch({ type: "setZoom", zoom: value, newStep: zoomFresh.current });
                    zoomFresh.current = false;
                  }}
                />
              </div>
            ) : null}
            <div style={{ display: "flex", gap: spacing[1] }}>
              <Button
                type="text"
                icon={<RotateLeftGlyph />}
                aria-label={t(K.rotateLeft)}
                data-testid="image-editor-rotate-left"
                onClick={tracked(IMAGE_EDITOR_EVENTS.rotated, { direction: "left" }, () => dispatch({ type: "rotateLeft" }))}
              />
              <Button
                type="text"
                icon={<RotateRightGlyph />}
                aria-label={t(K.rotateRight)}
                data-testid="image-editor-rotate-right"
                onClick={tracked(IMAGE_EDITOR_EVENTS.rotated, { direction: "right" }, () => dispatch({ type: "rotateRight" }))}
              />
              <Button
                type="text"
                icon={<FlipHorizontalGlyph />}
                aria-label={t(K.flipHorizontal)}
                data-testid="image-editor-flip-horizontal"
                onClick={tracked(IMAGE_EDITOR_EVENTS.flipped, { axis: "horizontal" }, () => dispatch({ type: "flipHorizontal" }))}
              />
              <Button
                type="text"
                icon={<FlipVerticalGlyph />}
                aria-label={t(K.flipVertical)}
                data-testid="image-editor-flip-vertical"
                onClick={tracked(IMAGE_EDITOR_EVENTS.flipped, { axis: "vertical" }, () => dispatch({ type: "flipVertical" }))}
              />
            </div>
          </>
        )}
        <div style={{ display: "flex", alignItems: "center", gap: spacing[2], maxWidth: "100%" }}>
          {state.tools.length > 0 ? (
            <Segmented
              {...choice}
              aria-label={t(K.modes)}
              data-testid="image-editor-mode"
              value={state.mode}
              options={[
                { value: "draw", label: t(K.modeDraw), icon: <PencilGlyph /> },
                { value: "crop", label: t(K.modeCrop), icon: <CropGlyph /> },
              ]}
              onChange={tracked(
                IMAGE_EDITOR_EVENTS.modeSwitched,
                (mode: EditorMode) => ({ mode }),
                (mode: EditorMode) => dispatch({ type: "setMode", mode })
              )}
            />
          ) : null}
          <Button
            type="text"
            icon={<ResetGlyph />}
            aria-label={t(K.reset)}
            data-testid="image-editor-reset"
            style={{ flex: "none" }}
            disabled={!canReset}
            onClick={tracked(IMAGE_EDITOR_EVENTS.reset, {}, () => dispatch({ type: "reset" }))}
          />
        </div>
      </div>

      <SkinConfirm
        open={confirming}
        danger
        title={t(K.discardTitle)}
        body={t(K.discardMessage)}
        confirmLabel={t(K.discardConfirm)}
        cancelLabel={t(K.discardKeep)}
        data-testid="image-editor-discard"
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          track(IMAGE_EDITOR_EVENTS.discarded);
          setConfirming(false);
          onCancel();
        }}
      />
    </section>
  );
}
