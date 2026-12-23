/**
 * The pre-paint brand bootstrap: an inline `<script>` for `<head>` that puts
 * `data-brand` on `<html>` BEFORE the first frame, so one build serving
 * several brands never paints the default one first and fades out of it.
 *
 * It reads the sources `SiteProvider` reads on its first render, in the same
 * order: the server's stamp (`<meta name="stapel-brand">`, else a
 * `data-brand` already on `<html>`, else an icon link pointing at another
 * carried brand's logo), the remembered `site/` answer when the build carries
 * its brand, the hostname, the fallback. Nothing known: the attribute is
 * untouched. It never throws: blocked storage and a corrupt value fall through.
 *
 * A script of its own beside `themeBootstrapScript()`, whose output is
 * CSP-hashed by hosts that have one brand and need none of this. Put it
 * after the stamp and the icon link: it sees only the markup above it.
 *
 * ```tsx
 * <script dangerouslySetInnerHTML={{ __html: themeBootstrapScript() + brandBootstrapScript() }} />
 * ```
 *
 * Under a Content-Security-Policy without `'unsafe-inline'`, hash the
 * returned string (it is deterministic for given options) or pass a nonce
 * to the script element, exactly as for the theme bootstrap.
 */
import type { Site } from "../site.js";
import { BRAND_META_NAME, SITE_MEMORY_STORAGE_KEY, bareHost } from "./brandStamp.js";
import { literal } from "./literal.js";

/** The same two values `<SiteProvider>` gets. Without them the script reads
 * the server's stamp only. */
export interface BrandBootstrapOptions {
  readonly fallback: Site;
  readonly sites?: readonly Site[];
}

/** k: memory key, m: meta selector, f: fallback theme, s: [theme, logo, host][].
 * ES5, like the theme bootstrap. */
const BODY =
  "function(k,m,f,s){try{var h=document.documentElement,b,i,e,n,r;" +
  'e=document.querySelector(m);b=e&&e.content.trim()||h.getAttribute("data-brand");' +
  "e=document.querySelector('link[rel~=icon]');e=e&&e.getAttribute(\"href\");" +
  "for(i=0;!b&&i<s.length;i++)if(e&&s[i][1]===e&&s[i][0]!==f)b=s[i][0];" +
  "if(!b)try{r=JSON.parse(localStorage.getItem(k)).brand.theme;if(r===f)b=f;" +
  "for(i=0;!b&&i<s.length;i++)if(s[i][0]===r)b=r}catch(x){}" +
  'n=location.hostname.replace(/^www\\./,"");' +
  "for(i=0;!b&&i<s.length;i++)if(s[i][2]===n)b=s[i][0];" +
  'if(b=b||f)h.setAttribute("data-brand",b)}catch(x){}}';

/**
 * The inline script's source (without the `<script>` tags). Deterministic
 * for given options.
 */
export function brandBootstrapScript(options?: BrandBootstrapOptions): string {
  const sites = (options?.sites ?? []).flatMap((site) =>
    site.brand === null ? [] : [[site.brand.theme, site.brand.logo, bareHost(site.host)]]
  );
  const args = [
    literal(SITE_MEMORY_STORAGE_KEY),
    literal(`meta[name=${BRAND_META_NAME}]`),
    literal(options?.fallback.brand?.theme ?? ""),
    literal(sites),
  ].join(",");
  return `(${BODY})(${args});`;
}
