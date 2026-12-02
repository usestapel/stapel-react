/**
 * The pre-paint theme bootstrap: an inline `<script>` for `<head>` that
 * stamps `<html>` with the remembered theme BEFORE the first frame, so a
 * dark-preferring reader never sees a light flash while the bundle loads.
 *
 * It writes exactly what `@stapel/shell-react/theme`'s
 * `applyThemePreference` writes — `data-theme`, the dark classes and
 * `color-scheme` — and reads the key that function persists
 * (`stapel:repo:theme:preference`, a JSON string). `system` resolves through
 * `prefers-color-scheme` here, once; following the OS afterwards is the
 * bundle's job (`watchSystemTheme`).
 *
 * The script runs before any module, so it cannot import anything: it is a
 * string, built here so every host emits the same one instead of copying a
 * hand-written snippet that drifts from the writer. It never throws — no
 * storage (private mode), no `matchMedia`, a corrupt value all fall back to
 * `defaultPreference`.
 *
 * ```tsx
 * // index.html via a build plugin, or a server-rendered <head>:
 * <script dangerouslySetInnerHTML={{ __html: themeBootstrapScript() }} />
 * ```
 *
 * Under a Content-Security-Policy without `'unsafe-inline'`, hash the
 * returned string (it is deterministic for given options) or pass a nonce
 * to the script element.
 */

/** Where `applyThemePreference` persists the choice: core's repository key
 * scheme `stapel:repo:<namespace>:<key>` for namespace `theme`, key
 * `preference`. */
export const THEME_PREFERENCE_STORAGE_KEY = "stapel:repo:theme:preference";

export type ThemeBootstrapPreference = "light" | "dark" | "system";

export interface ThemeBootstrapOptions {
  /** The storage key to read. Default {@link THEME_PREFERENCE_STORAGE_KEY}. */
  readonly storageKey?: string;
  /** What to apply when nothing (readable) is stored. Default `system`. */
  readonly defaultPreference?: ThemeBootstrapPreference;
  /** Classes toggled on `<html>` for dark. Default `["dark"]` — the same
   * default as `applyThemePreference`; `[]` for attribute only. */
  readonly darkClasses?: readonly string[];
  /** A `data-brand` to stamp as well, when the host knows it at render time
   * (a server that resolved the site). Omitted: the attribute is untouched. */
  readonly brand?: string;
}

/** The body, with its four inputs as parameters. Kept ES5 so it runs on any
 * browser that reaches the page, before any polyfill. */
const BODY =
  "function(k,d,c,b){try{var p=d;try{var r=localStorage.getItem(k);if(r){var v=JSON.parse(r);" +
  'if(v==="light"||v==="dark"||v==="system")p=v}}catch(e){}' +
  'var m=p==="system"?(window.matchMedia&&matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"):p;' +
  'var h=document.documentElement;h.setAttribute("data-theme",m);' +
  'for(var i=0;i<c.length;i++){if(m==="dark")h.classList.add(c[i]);else h.classList.remove(c[i])}' +
  'h.style.colorScheme=m;if(b)h.setAttribute("data-brand",b)}catch(e){}}';

/** A JSON literal that is also safe inside an HTML `<script>` element. */
function literal(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/**
 * The inline script's source (without the `<script>` tags). Deterministic
 * for given options.
 */
export function themeBootstrapScript(options: ThemeBootstrapOptions = {}): string {
  const args = [
    literal(options.storageKey ?? THEME_PREFERENCE_STORAGE_KEY),
    literal(options.defaultPreference ?? "system"),
    literal(options.darkClasses ?? ["dark"]),
    literal(options.brand ?? ""),
  ].join(",");
  return `(${BODY})(${args});`;
}
