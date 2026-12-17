/** A version 3 source map. */
export interface StripSourceMap {
  readonly version: 3;
  readonly sources: string[];
  readonly names: string[];
  readonly mappings: string;
}

/** Blank declaration metadata in one module; null when unchanged. */
export function stripDeclarations(code: string, id: string): Promise<string | null>;

/** `stripDeclarations` with a character-exact source map of the rewrite; null when unchanged. */
export function stripWithMap(
  code: string,
  id: string
): Promise<{ code: string; map: StripSourceMap } | null>;

export interface StapelStripOptions {
  /** True keeps everything (test ids need mark names). */
  readonly testIds?: boolean;
}

/**
 * Vite/Rollup plugin for production builds with test ids off: every event and
 * prop description and every mark name become "" (app code must not read
 * them at run time); event names and options stay.
 */
export function stapelStrip(options?: StapelStripOptions): {
  name: string;
  enforce: "pre";
  apply: "build";
  transform(code: string, id: string): Promise<{ code: string; map: StripSourceMap } | null>;
};
