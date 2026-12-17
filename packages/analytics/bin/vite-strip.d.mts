/** Blank declaration metadata in one module; null when unchanged. */
export function stripDeclarations(code: string, id: string): Promise<string | null>;

export interface StapelStripOptions {
  /** True keeps everything (test ids need mark names). */
  readonly testIds?: boolean;
}

/** Vite/Rollup plugin: blanks event descriptions and mark metadata in production builds. */
export function stapelStrip(options?: StapelStripOptions): {
  name: string;
  enforce: "pre";
  apply: "build";
  transform(code: string, id: string): Promise<{ code: string; map: null } | null>;
};
