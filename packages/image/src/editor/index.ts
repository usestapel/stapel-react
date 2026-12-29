/**
 * `@stapel/image/editor/core` — the headless image editor: the
 * `stapel.image-edit` model and file format, the edit geometry, the undo /
 * redo state machine, and the canvas renderer. No React, no component library.
 */
export {
  EDIT_TOOLS,
  emptyEdit,
  frameOf,
  fullCrop,
  isFullFrame,
  regionOf,
  isEmptyEdit,
  sameEdit,
} from "./model.js";
export type {
  PixelSize,
  EditPoint,
  EditRect,
  EditColor,
  EditTool,
  PencilShape,
  LineShape,
  ArrowShape,
  RectShape,
  TextShape,
  UnknownShape,
  EditShape,
  QuarterTurns,
  ImageEdit,
} from "./model.js";
export {
  EDIT_THICKNESSES,
  THICKNESS_BASE,
  EDIT_GEOMETRY,
  EDIT_PALETTE,
  hexOf,
  OUTLINE_DARK,
  OUTLINE_LIGHT,
  scaleFactor,
  lineWidthFor,
  fontSizeFor,
  distance,
  rectBetween,
  rectContains,
  arrowHead,
  parseEditColor,
  outlineColorFor,
  textOutlineWidth,
  textLines,
  textBaselines,
  textBlockHeight,
  textFont,
  isMeaningful,
  shapeFor,
  anchorPoints,
  shapesOutside,
} from "./geometry.js";
export type { EditThickness, EditPaletteName, EditPaletteEntry, EditGeometry, ArrowHead } from "./geometry.js";
export {
  clampCrop,
  cropHandleAt,
  grabRadius,
  resizeCrop,
  resizeCropLocked,
  moveCrop,
  centeredAspectCrop,
  MAX_CROP_ZOOM,
  cropAtZoom,
  cropZoom,
} from "./crop.js";
export type { CropHandle } from "./crop.js";
export { DEFAULT_AVATAR_SIZE, MIN_AVATAR_SIZE, avatarEditorOptions, avatarPolicy, renderAvatar } from "./avatar.js";
export type { AvatarOptions } from "./avatar.js";
export {
  IDENTITY,
  thenMatrix,
  scaleMatrix,
  translateMatrix,
  quarterTurnMatrix,
  mirrorMatrix,
  applyMatrix,
  invertMatrix,
  sourceToFrame,
  mapShape,
  rotatedClockwise,
  rotatedCounterClockwise,
  mirroredHorizontally,
  mirroredVertically,
  pencilPath,
  drawOps,
  renderPlan,
} from "./transform.js";
export type { Matrix, PathSegment, DrawOp, RenderPlan } from "./transform.js";
export {
  IMAGE_EDIT_FORMAT,
  IMAGE_EDIT_VERSION,
  ImageEditFormatError,
  imageEditToJson,
  imageEditFromJson,
  encodeImageEdit,
  decodeImageEdit,
  decodeImageEditOrNull,
} from "./format.js";
export {
  DEFAULT_HISTORY_LIMIT,
  createHistory,
  pushHistory,
  undoHistory,
  redoHistory,
  canUndo,
  canRedo,
} from "./history.js";
export type { EditHistory } from "./history.js";
export {
  startEdit,
  initImageEditorState,
  imageEditorReducer,
  currentEdit,
  canUndoEdit,
  canRedoEdit,
  canResetEdit,
  hasChanges,
  currentLineWidth,
  currentFontSize,
} from "./state.js";
export type {
  CropShape,
  EditorMode,
  ImageEditorOptions,
  ImageEditorState,
  ImageEditorAction,
  ImageEditorInit,
} from "./state.js";
export {
  FULL_HD_POLICY,
  MIN_JPEG_QUALITY,
  fitToPolicy,
  outputSize,
  exportPlan,
  decodePicture,
  workingCopy,
  executeOps,
  pictureToOutput,
  drawPicture,
  renderEdit,
} from "./render.js";
export type { DownscalePolicy, Canvas2D, DecodedPicture, RenderEditOptions } from "./render.js";
export { ImageDecodeError } from "./decodeError.js";
export type { ImageDecodeReason } from "./decodeError.js";
export { fitView, viewToFrame, frameToView, clampPoint } from "./viewport.js";
export type { EditorView } from "./viewport.js";
