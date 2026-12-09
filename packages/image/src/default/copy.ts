import { useCallback } from "react";
import { useOptionalI18n } from "@stapel/core";
import { imageEditorI18nBundleEn } from "../i18n/keys.js";
import type { ImageEditorI18nKey } from "../i18n/keys.js";

type Params = Readonly<Record<string, string | number>>;

function interpolate(text: string, params: Params | undefined): string {
  if (params === undefined) return text;
  return text.replace(/\{(\w+)\}/g, (whole, name: string) =>
    Object.hasOwn(params, name) ? String(params[name]) : whole
  );
}

/**
 * The editor's translate function: the host's engine first, then the English
 * floor, so an app that registered nothing still shows words, never keys.
 */
export function useEditorCopy(): (key: ImageEditorI18nKey, params?: Params) => string {
  const engine = useOptionalI18n();
  return useCallback(
    (key: ImageEditorI18nKey, params?: Params) => {
      const resolved = engine?.t(key, params);
      if (resolved !== undefined && resolved !== key) return resolved;
      return interpolate(imageEditorI18nBundleEn[key] ?? key, params);
    },
    [engine]
  );
}
