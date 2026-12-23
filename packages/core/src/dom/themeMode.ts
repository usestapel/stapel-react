/**
 * The document's theme mode and brand scope: the two `<html>` attributes
 * `@stapel/tokens`' generated `tokens.css` keys on, read once or followed.
 *
 * `useThemeMode()` — the mode the document is in RIGHT NOW, and again the
 * moment it changes. `useHostBrand()` — the scoped token set the document is
 * wearing, on the same terms.
 *
 * `resolveThemeMode()` answers the first question once, at call
 * time, and that was the class defect across nine copied `theme.tsx` files
 * (audit CF-1): every skin read it during render and nothing subscribed, so
 * a runtime theme toggle left already-mounted skins on the old side until
 * something unrelated re-rendered them. These hooks are the subscription.
 *
 * Two signals, not one, because `@stapel/tokens`' generated `tokens.css`
 * keys on two attributes of `<html>` and they are peers: `data-theme` picks
 * the side (`:root` = light, `[data-theme="dark"]` = dark) and `data-brand`
 * picks the ramp (`:root[data-brand="…"]`). Both resolve to the same
 * `--stapel-<role>` custom properties the bridge reads, so a consumer that
 * watches only one of them serves a stale theme whenever the other moves —
 * which is not hypothetical: a multibrand host learns its brand from the
 * network and stamps `data-brand` in an effect, AFTER the render that built
 * the theme, so every antd control kept the fallback brand's colours until
 * something unrelated re-rendered (owner report 2026-08-30, worked around in
 * the host with a private observer this makes unnecessary).
 *
 * ONE MutationObserver serves the whole document, however many components
 * subscribe, and it dispatches per attribute — a `data-brand` change never
 * wakes a theme-mode subscriber, so neither hook pays for the other. It
 * delivers on the next microtask (before paint, so no frame ever shows the
 * old value), and `useSyncExternalStore` makes the first client render read
 * the live value instead of a default.
 *
 * Deliberately NOT `prefers-color-scheme`: the stylesheet ships no media
 * query, so an OS-dark/host-light document would serve light custom
 * properties while this reported dark. The attributes are the only signals
 * that cannot disagree with the stylesheet (see `resolveThemeMode`).
 *
 * `@stapel/shell-react/theme`'s `useDocumentThemeMode` is the same hook plus
 * a synchronous listener for the shell's own applier; it aliases to this one.
 */
import { useSyncExternalStore } from "react";
import { cssVar } from "@stapel/tokens";

/** Light or dark — the half of every role's `{light,dark}` pair. */
export type ThemeMode = "light" | "dark";

/**
 * The attribute `@stapel/tokens`' generated `tokens.css` keys its dark block
 * on (`:root` = light, `[data-theme="dark"]` = dark — see that package's
 * `gen/lib.mjs#renderCss`). It is the ONE switch a host flips to change
 * theme, so it is also the ONE signal every reader here uses.
 */
export const THEME_ATTRIBUTE = "data-theme";

/**
 * The attribute `@stapel/tokens`' generated `tokens.css` keys a SCOPED token
 * set on (`:root[data-brand="<brand>"]` and its dark twin — see that
 * package's `gen/lib.mjs#scopeSelectors`). The second of the two switches a
 * host flips, and a peer of the first: one picks the side, the other picks
 * the ramp, and both change the same live `--stapel-<role>` values.
 *
 * A multibrand host writes it before first paint from what it already knows
 * (`brandBootstrapScript`, `SiteProvider`'s first render) and again when
 * `site/` answers — so anything that caches a built theme has to treat it as
 * live, not as a boot-time constant.
 */
export const BRAND_ATTRIBUTE = "data-brand";

/**
 * The host's current `<html data-brand>` — the scoped token set in force, or
 * `""` where the host declares none (the unscoped `:root` ramp) or there is
 * no DOM.
 *
 * The brand's IDENTITY; {@link hostBrandFingerprint} reports its VALUE. Both
 * belong in the cache key of anything built from live tokens, because
 * neither implies the other.
 */
export function hostBrandScope(): string {
  if (typeof document === "undefined") return "";
  return document.documentElement.getAttribute(BRAND_ATTRIBUTE) ?? "";
}

/**
 * Which mode the host's document is ACTUALLY in, read from the same
 * `data-theme` attribute `tokens.css` keys its dark block on.
 *
 * "Default to light" is not a neutral default — it is a wrong answer on
 * every dark deployment, and it once rendered an error alert at 1.03:1
 * contrast (a light-derived background under live dark text). Anything that
 * picks a `{light,dark}` half reads this instead of hardcoding one.
 *
 * Deliberately does NOT consult `prefers-color-scheme`: `tokens.css` ships
 * no `@media (prefers-color-scheme)` block, so an OS-dark/host-light
 * document would serve LIGHT custom properties while this returned `"dark"`.
 * The attribute is the only signal that cannot disagree with the stylesheet.
 * `"light"` where there is no DOM (SSR, node tests), matching `tokens.css`'
 * `:root` default.
 */
export function resolveThemeMode(): ThemeMode {
  if (typeof document === "undefined") return "light";
  return document.documentElement.getAttribute(THEME_ATTRIBUTE) === "dark"
    ? "dark"
    : "light";
}

/**
 * The document's live custom-property scope for `mode`, or `null` where the
 * compiled-in token defaults are the only honest answer: no DOM, or the
 * document is in the OTHER mode. Live `--stapel-<role>` values resolve
 * through whichever `data-theme` is active, so serving them for a different
 * `mode` would weld half a light theme to half a dark one.
 *
 * ONE `getComputedStyle` per call; the declaration it returns is live, so a
 * caller reading many roles reuses this one handle.
 */
export function liveTokenScope(mode: ThemeMode = resolveThemeMode()): CSSStyleDeclaration | null {
  if (typeof document === "undefined") return null;
  if (resolveThemeMode() !== mode) return null;
  return getComputedStyle(document.documentElement);
}

/**
 * The host's LIVE `--stapel-brand` for `mode`, or `""` where there is nothing
 * live to read (see {@link liveTokenScope}) or the host's generated
 * `tokens.css` has not reached the document.
 *
 * A cheap cache key for anything built from live tokens: a late stylesheet,
 * a swapped theme file or a customization landing after first paint all
 * change this string.
 */
export function hostBrandFingerprint(mode: ThemeMode = resolveThemeMode()): string {
  const live = liveTokenScope(mode);
  if (live === null) return "";
  const propertyName = cssVar("brand").slice("var(".length, -1);
  return live.getPropertyValue(propertyName).trim();
}

type Listener = () => void;

/** Subscribers per watched attribute, so each wakes only for its own signal. */
const listeners = new Map<string, Set<Listener>>([
  [THEME_ATTRIBUTE, new Set<Listener>()],
  [BRAND_ATTRIBUTE, new Set<Listener>()],
]);

/** The single observer, created with the first subscriber and disconnected
 * with the last — a host that never mounts a skin pays nothing, and a page
 * of 200 skins pays for one. */
let observer: MutationObserver | null = null;

function subscribeAttribute(attribute: string, onChange: Listener): () => void {
  if (typeof document === "undefined" || typeof MutationObserver === "undefined") {
    return () => undefined;
  }
  const set = listeners.get(attribute);
  if (set === undefined) return () => undefined;
  set.add(onChange);
  if (observer === null) {
    observer = new MutationObserver((records) => {
      for (const record of records) {
        // A copy, because a listener may unsubscribe (React does, on the
        // unmount a theme change can itself cause) while we are iterating.
        for (const listener of [...(listeners.get(record.attributeName ?? "") ?? [])]) {
          listener();
        }
      }
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: [THEME_ATTRIBUTE, BRAND_ATTRIBUTE],
    });
  }
  return () => {
    set.delete(onChange);
    if (observer !== null && [...listeners.values()].every((s) => s.size === 0)) {
      observer.disconnect();
      observer = null;
    }
  };
}

/**
 * Subscribe to `data-theme` changes on the document element. Returns an
 * unsubscribe; a no-op where there is no document. Exported for a non-React
 * consumer (a canvas, a chart library's own theme option).
 */
export function subscribeThemeMode(onChange: () => void): () => void {
  return subscribeAttribute(THEME_ATTRIBUTE, onChange);
}

/**
 * Subscribe to `data-brand` changes on the document element — the scoped
 * token set. Same contract as {@link subscribeThemeMode}, for the other half
 * of what `tokens.css` keys on.
 */
export function subscribeHostBrand(onChange: () => void): () => void {
  return subscribeAttribute(BRAND_ATTRIBUTE, onChange);
}

/** `"light"` where there is no DOM — `tokens.css`' `:root` default, the same
 * answer `resolveThemeMode()` gives on the server. */
function serverThemeMode(): ThemeMode {
  return "light";
}

/** `""` where there is no DOM — no scope, i.e. `tokens.css`' unscoped
 * `:root` ramp, the same answer `hostBrandScope()` gives on the server. */
function serverHostBrand(): string {
  return "";
}

/**
 * The document's theme mode, reactive. Anything that picks a `{light,dark}`
 * half itself — a skin in any CSS paradigm, a chart's theme option — reads it
 * here, never `"light"`.
 */
export function useThemeMode(): ThemeMode {
  return useSyncExternalStore(subscribeThemeMode, resolveThemeMode, serverThemeMode);
}

/**
 * The document's brand scope, reactive — `""` when the host declares none.
 *
 * The VALUE is rarely what a caller wants (a skin renders no brand name);
 * the RE-RENDER is. A component that builds anything from the live
 * `--stapel-*` custom properties reads this so that a host stamping
 * `data-brand` after first paint repaints it, exactly as a `data-theme` flip
 * does.
 */
export function useHostBrand(): string {
  return useSyncExternalStore(subscribeHostBrand, hostBrandScope, serverHostBrand);
}
