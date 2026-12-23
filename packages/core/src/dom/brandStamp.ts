/**
 * The names the brand's cold-start sources go by, shared by the two readers
 * that must agree: `brandBootstrapScript` (before any module) and
 * `SiteProvider` (its first render).
 */

/**
 * `<meta name="stapel-brand" content="<theme>">`: the server's stamp. A
 * server that knows the host's brand writes the token-set key (the value of
 * `data-brand`) into `content`; empty or absent means "not stamped".
 */
export const BRAND_META_NAME = "stapel-brand";

/** Where `SiteProvider` remembers a `site/` answer whose brand is one
 * of `sites` and not the fallback's: core's repository key scheme, `localStorage`, per origin. */
export const SITE_MEMORY_STORAGE_KEY = "stapel:repo:site:last-good";

/** A host as the registry and the browser both spell it: lowercase, and
 * `www.` is an alias of the bare name. */
export function bareHost(host: string): string {
  return host.toLowerCase().replace(/^www\./, "");
}
