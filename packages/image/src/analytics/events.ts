/**
 * The image editor's analytics vocabulary, the same names the mobile twin
 * records (`ImageEditorEvents`). Nothing about the picture's content is ever
 * a prop: no text, no coordinates, no file names.
 *
 * Constants rather than `defineEvent` declarations: the package carries no
 * `@stapel/analytics` runtime and emits through the `Analytics` seam the host
 * provides (`AnalyticsContext`); without one, nothing is sent.
 */
export const IMAGE_EDITOR_EVENTS = {
  /** A drawing tool was picked. Prop: `tool`. */
  toolSelected: "image_editor.tool.selected",
  /** The editor switched between cropping and drawing. Prop: `mode`. */
  modeSwitched: "image_editor.mode.switched",
  /** A drawing colour was picked. Prop: `index` (0-based place in the palette). */
  colorPicked: "image_editor.color.picked",
  /** A stroke thickness was picked. Prop: `thickness`. */
  thicknessPicked: "image_editor.thickness.picked",
  /** A crop aspect was picked. Prop: `aspect` (`free` or `w:h`). */
  aspectPicked: "image_editor.crop.aspect_picked",
  /** The last change was undone. Prop: `via` (`button` or `shortcut`). */
  undone: "image_editor.edit.undone",
  /** An undone change was redone. Prop: `via`. */
  redone: "image_editor.edit.redone",
  /** Every change was reset. */
  reset: "image_editor.edit.reset",
  /** The picture was turned a quarter. Prop: `direction` (`left` or `right`). */
  rotated: "image_editor.image.rotated",
  /** The picture was mirrored. Prop: `axis` (`horizontal` or `vertical`). */
  flipped: "image_editor.image.flipped",
  /** A press on the picture ended (a stroke, a crop drag or a text spot). Props: `mode`, `tool`. */
  canvasGesture: "image_editor.canvas.gesture",
  /** A text mark was added. */
  textAdded: "image_editor.text.added",
  /** Another picture was picked in place of one that does not open. */
  anotherPicked: "image_editor.source.another_picked",
  /** A picture that does not open was taken unedited. */
  originalUsed: "image_editor.source.original_used",
  /** The edit was accepted. Prop: `changed`. */
  done: "image_editor.edit.done",
  /** The editor's cancel was pressed (with changes it asks first). Prop: `via`. */
  cancelled: "image_editor.edit.cancelled",
  /** Discarding the changes was confirmed. */
  discarded: "image_editor.edit.discarded",
} as const;

/** One of the editor's event names. */
export type ImageEditorEventName = (typeof IMAGE_EDITOR_EVENTS)[keyof typeof IMAGE_EDITOR_EVENTS];
