/**
 * The editor's rules that an inline style cannot say: the sizes that depend on
 * the pointer and on the editor's own width (a host may open it in a narrow
 * dialog on a wide screen).
 */
import { spacing } from "@stapel/tokens-antd";
import { PHONE_CONTROL_HEIGHT } from "@stapel/tokens-antd/skin";

export const IMAGE_EDITOR_CLASS = "stapel-image-editor";
export const IMAGE_EDITOR_STYLE_HREF = "stapel-image-editor";

/** The class of one part of the editor. */
export const editorPart = (part: "root" | "bar" | "choice" | "option" | "label" | "icon" | "word" | "zoom"): string =>
  `${IMAGE_EDITOR_CLASS}-${part}`;

/** The editor is a phone's at this width and under. */
const NARROW = 480;
/** Up to this width a word and its icon do not both fit. */
const TIGHT = 360;
/** The editor's preferred width in a parent that takes its own from it: every word keeps its icon. */
const NATURAL = 390;
/** The width it asks for at the least, where the screen has it: the toolbars fit. */
const LEAST = 320;
/** antd's slider without its margins. */
const SLIDER_HEIGHT = 12;

export function imageEditorCss(): string {
  const root = `.${IMAGE_EDITOR_CLASS}`;
  // Doubled, to win over antd's own two classes.
  const part = (name: Parameters<typeof editorPart>[0]): string => `${root} .${editorPart(name)}.${editorPart(name)}`;
  const px = (n: number): string => `${String(n)}px`;
  const finger = px(PHONE_CONTROL_HEIGHT);
  const reach = px((SLIDER_HEIGHT - PHONE_CONTROL_HEIGHT) / 2);
  return [
    `${root}{container-type:inline-size}`,
    // A size container tells its parent no width of its own. This line without height does: two letters NATURAL apart,
    // which may wrap, so the parent can be narrower, down to LEAST. It comes after the editor: a parent that aligns by
    // a line of text takes the first one.
    `.${editorPart("root")}{min-inline-size:0;max-inline-size:100%}`,
    `.${editorPart("root")}.${editorPart("root")}::after{content:"a a";flex:none;visibility:hidden;` +
      `font-size:0;line-height:0;letter-spacing:0;text-indent:0;white-space:normal;word-spacing:${px(NATURAL)};` +
      `min-inline-size:min(${px(LEAST)},100vw - ${px(2 * spacing[4])});max-inline-size:100%}`,
    `${part("bar")}{padding:${px(spacing[2])} ${px(spacing[3])}}`,
    // A choice too long for its row is cut inside its options, never by the screen.
    `${part("choice")}{max-inline-size:100%;min-inline-size:0}`,
    `${part("option")}{min-inline-size:0}`,
    `@container (max-width:${px(NARROW)}){` +
      `${part("bar")}{padding-inline:${px(spacing[1])}}` +
      `${part("label")}{padding-inline:${px(spacing[2])}}}`,
    `@container (max-width:${px(TIGHT)}){${part("icon")}{display:none}` +
      `${part("label")}{padding-inline:${px(spacing[1])}}` +
      `${part("word")}{padding-inline:${px(spacing[2])}}` +
      `${part("icon")}+*{margin-inline-start:0}}`,
    `@media (pointer:coarse){` +
      // Tripled, to win over antd's round button and its three classes.
      `${root}${root}${root} button{min-inline-size:${finger};min-block-size:${finger}}` +
      `${part("option")}{min-inline-size:${finger}}` +
      `${part("label")}{min-block-size:${finger};line-height:${finger}}` +
      // The thin rail takes a finger from a full target around it.
      `${part("zoom")}::before{content:"";position:absolute;inset:${reach} 0}}`,
  ].join("\n");
}
