/**
 * `@stapel/image/editor` — the image editor: the default antd component
 * (`<ImageEditor>`) plus everything of the headless core
 * (`@stapel/image/editor/core`), its copy keys and its analytics names.
 */
export * from "../editor/index.js";
export { ImageEditor, CROP_ASPECTS } from "./ImageEditor.js";
export type { ImageEditorProps, ImageEditorResult } from "./ImageEditor.js";
export { IMAGE_EDITOR_I18N_KEYS, imageEditorI18nBundleEn, registerImageEditorI18n } from "../i18n/keys.js";
export type { ImageEditorI18nKey } from "../i18n/keys.js";
export { IMAGE_EDITOR_EVENTS } from "../analytics/events.js";
export type { ImageEditorEventName } from "../analytics/events.js";
