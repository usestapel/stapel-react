/**
 * Which brand to wear before `site/` answers, from what the browser already
 * holds. Order: the server's stamp in the HTML, the remembered answer, the
 * hostname, the fallback. The stamp leads because it is about this request; a
 * host moved to another brand must not show a returning visitor the old one. `brandBootstrapScript` (`@stapel/core/dom`) is the
 * same decision as an inline script; the two are tested against one table.
 */
import { BRAND_META_NAME, SITE_MEMORY_STORAGE_KEY, bareHost } from "./dom/brandStamp.js";
import { BRAND_ATTRIBUTE } from "./dom/themeMode.js";
import { reachableLocalStorage } from "./storage.js";
import type { Site } from "./site.js";

export interface ColdStart {
  readonly site: Site;
  /** The `data-brand` to wear, `""` for none. The stamp's own value even when
   * no carried site has it: the server knows the host, the build may not. */
  readonly theme: string;
}

export const themeOf = (site: Site): string => site.brand?.theme ?? "";

const wearing = (site: Site): ColdStart => ({ site, theme: themeOf(site) });

const carries = (theme: string, fallback: Site, sites: readonly Site[]): boolean =>
  theme !== "" && [fallback, ...sites].some((site) => themeOf(site) === theme);

/** Only a brand this build carries: any other has no tokens here to wear. */
function remembered(
  fallback: Site,
  sites: readonly Site[],
  parse: (raw: unknown) => Site
): Site | undefined {
  try {
    const site = parse(
      JSON.parse(reachableLocalStorage()?.getItem(SITE_MEMORY_STORAGE_KEY) ?? "null")
    );
    return carries(themeOf(site), fallback, sites) ? site : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Remember an answer the next load could not guess from `fallback`. Every
 * other answer (the fallback's own brand, none, one the build does not carry)
 * stores nothing and drops what an earlier identity left.
 */
export function rememberSite(site: Site, fallback: Site, sites: readonly Site[]): void {
  try {
    const area = reachableLocalStorage();
    // Removed first, so a write refused for quota cannot leave the old brand.
    area?.removeItem(SITE_MEMORY_STORAGE_KEY);
    const theme = themeOf(site);
    if (theme !== themeOf(fallback) && carries(theme, fallback, sites)) {
      area?.setItem(SITE_MEMORY_STORAGE_KEY, JSON.stringify(site));
    }
  } catch {
    // Quota or a blocked area: the next load falls through to the stamp.
  }
}

export function coldStart(
  fallback: Site,
  sites: readonly Site[],
  parse: (raw: unknown) => Site
): ColdStart {
  if (typeof document === "undefined") return wearing(fallback);
  const memory = remembered(fallback, sites, parse);

  const hostname = bareHost(window.location.hostname);
  const here = sites.find((site) => site.brand !== null && bareHost(site.host) === hostname);

  const theme =
    document
      .querySelector<HTMLMetaElement>(`meta[name=${BRAND_META_NAME}]`)
      ?.content.trim() || document.documentElement.getAttribute(BRAND_ATTRIBUTE);
  if (theme) {
    // This host's own answer or entry first: hosts may share a brand, not a locale.
    const carried = [memory ?? fallback, here ?? fallback, fallback, ...sites].find((s) => themeOf(s) === theme);
    return { site: carried ?? fallback, theme };
  }

  // The fallback's own logo proves nothing: it is what an unstamped build ships.
  const icon = document.querySelector("link[rel~=icon]")?.getAttribute("href");
  const byIcon = icon
    ? sites.find((s) => s.brand?.logo === icon && themeOf(s) !== themeOf(fallback))
    : undefined;
  return wearing(byIcon ?? memory ?? here ?? fallback);
}
