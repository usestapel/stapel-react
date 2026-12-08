/**
 * The web app manifest, typed: a builder that fills the defaults an
 * installable app needs and refuses a manifest no browser would install, plus
 * the `<head>` tags that go with it (the manifest link, theme colour, the
 * iOS-only meta and touch icon Safari still reads instead of the manifest).
 *
 * Shortcuts, the share target and protocol/file handlers are manifest members,
 * so they are opt-in fields here rather than separate helpers.
 */

/** One icon. `sizes` like `"192x192"`; `purpose` `"maskable"` for Android's adaptive shape. */
export interface ManifestIcon {
  readonly src: string;
  readonly sizes: string;
  readonly type?: string;
  readonly purpose?: "any" | "maskable" | "monochrome" | "any maskable";
}

/** An app shortcut (long-press on the home-screen icon, the dock's context menu). */
export interface ManifestShortcut {
  readonly name: string;
  readonly short_name?: string;
  readonly description?: string;
  /** In-scope URL the shortcut opens. */
  readonly url: string;
  readonly icons?: readonly ManifestIcon[];
}

/** The Web Share Target: the installed app appears in the system share sheet. */
export interface ManifestShareTarget {
  /** In-scope URL that receives the share. */
  readonly action: string;
  readonly method?: "GET" | "POST";
  readonly enctype?: "application/x-www-form-urlencoded" | "multipart/form-data";
  readonly params: {
    readonly title?: string;
    readonly text?: string;
    readonly url?: string;
    readonly files?: readonly { readonly name: string; readonly accept: readonly string[] }[];
  };
}

/** A protocol handler (`web+app://…` links open the installed app). */
export interface ManifestProtocolHandler {
  readonly protocol: string;
  readonly url: string;
}

/** A file handler (Chromium desktop: the installed app opens these file types). */
export interface ManifestFileHandler {
  readonly action: string;
  readonly accept: Readonly<Record<string, readonly string[]>>;
}

export type ManifestDisplay = "fullscreen" | "standalone" | "minimal-ui" | "browser";

/** The manifest as served (`manifest.webmanifest`), member names as the spec spells them. */
export interface WebAppManifest {
  readonly name: string;
  readonly short_name?: string;
  readonly description?: string;
  readonly id: string;
  readonly start_url: string;
  readonly scope: string;
  readonly display: ManifestDisplay;
  readonly display_override?: readonly (ManifestDisplay | "window-controls-overlay" | "tabbed")[];
  readonly orientation?: "any" | "natural" | "portrait" | "landscape";
  readonly theme_color?: string;
  readonly background_color?: string;
  readonly lang?: string;
  readonly dir?: "ltr" | "rtl" | "auto";
  readonly categories?: readonly string[];
  readonly icons: readonly ManifestIcon[];
  readonly shortcuts?: readonly ManifestShortcut[];
  readonly share_target?: ManifestShareTarget;
  readonly protocol_handlers?: readonly ManifestProtocolHandler[];
  readonly file_handlers?: readonly ManifestFileHandler[];
}

/** What {@link defineWebAppManifest} takes: camel case, defaults filled. */
export interface WebAppManifestInput {
  readonly name: string;
  readonly shortName?: string;
  readonly description?: string;
  /** Stable app identity; default the start URL. */
  readonly id?: string;
  /** Default `"/"`. */
  readonly startUrl?: string;
  /** Default `"/"`. */
  readonly scope?: string;
  /** Default `"standalone"`. */
  readonly display?: ManifestDisplay;
  readonly displayOverride?: WebAppManifest["display_override"];
  readonly orientation?: WebAppManifest["orientation"];
  /** The browser chrome colour; also the `<meta name="theme-color">`. Take it from the app's tokens. */
  readonly themeColor?: string;
  /** The splash screen colour. */
  readonly backgroundColor?: string;
  readonly lang?: string;
  readonly dir?: WebAppManifest["dir"];
  readonly categories?: readonly string[];
  /** At least one icon of 192 px and one of 512 px (the installability floor). */
  readonly icons: readonly ManifestIcon[];
  readonly shortcuts?: readonly ManifestShortcut[];
  readonly shareTarget?: ManifestShareTarget;
  readonly protocolHandlers?: readonly ManifestProtocolHandler[];
  readonly fileHandlers?: readonly ManifestFileHandler[];
}

function largestSide(sizes: string): number {
  let best = 0;
  for (const size of sizes.split(/\s+/)) {
    if (size === "any") return Number.POSITIVE_INFINITY;
    const [w, h] = size.split("x").map(Number);
    if (w !== undefined && h !== undefined && Number.isFinite(w) && Number.isFinite(h)) {
      best = Math.max(best, Math.min(w, h));
    }
  }
  return best;
}

function inScope(url: string, scope: string): boolean {
  if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return false;
  return url.startsWith(scope) || (!url.startsWith("/") && scope === "/");
}

/**
 * What would keep a browser from installing `manifest`, or make a declared
 * feature silently not work. Empty = installable as far as the manifest goes
 * (a browser also wants a secure origin and, for Chromium's prompt, some
 * engagement).
 */
export function manifestProblems(manifest: WebAppManifest): readonly string[] {
  const problems: string[] = [];
  if (manifest.name.trim() === "" && (manifest.short_name ?? "").trim() === "") problems.push("name: empty");
  if (manifest.display === "browser") problems.push("display: 'browser' is not installable");
  const anyIcons = manifest.icons.filter((i) => (i.purpose ?? "any").split(" ").includes("any"));
  if (!anyIcons.some((i) => largestSide(i.sizes) >= 192)) problems.push("icons: no 'any' icon of at least 192x192");
  if (!anyIcons.some((i) => largestSide(i.sizes) >= 512)) problems.push("icons: no 'any' icon of at least 512x512");
  if (!inScope(manifest.start_url, manifest.scope)) problems.push(`start_url: '${manifest.start_url}' is outside scope '${manifest.scope}'`);
  for (const s of manifest.shortcuts ?? []) {
    if (!inScope(s.url, manifest.scope)) problems.push(`shortcuts: '${s.url}' is outside scope`);
  }
  const share = manifest.share_target;
  if (share !== undefined) {
    if (!inScope(share.action, manifest.scope)) problems.push(`share_target: action '${share.action}' is outside scope`);
    if ((share.params.files?.length ?? 0) > 0 && (share.method !== "POST" || share.enctype !== "multipart/form-data")) {
      problems.push("share_target: files need method POST and enctype multipart/form-data");
    }
  }
  for (const p of manifest.protocol_handlers ?? []) {
    if (!/^(web\+[a-z]+|bitcoin|geo|im|irc|ircs|magnet|mailto|matrix|mms|news|nntp|openpgp4fpr|sip|sms|smsto|ssh|tel|urn|webcal|wtai|xmpp)$/.test(p.protocol)) {
      problems.push(`protocol_handlers: '${p.protocol}' is neither safelisted nor web+<name>`);
    }
    if (!p.url.includes("%s")) problems.push(`protocol_handlers: '${p.url}' has no %s`);
  }
  return problems;
}

/**
 * The manifest with its defaults. Throws when a browser would not install it
 * ({@link manifestProblems}): a build that ships an uninstallable manifest
 * should fail at the build, not in a person's browser.
 */
export function defineWebAppManifest(input: WebAppManifestInput): WebAppManifest {
  const startUrl = input.startUrl ?? "/";
  const manifest: WebAppManifest = {
    name: input.name,
    ...(input.shortName !== undefined ? { short_name: input.shortName } : {}),
    ...(input.description !== undefined ? { description: input.description } : {}),
    id: input.id ?? startUrl,
    start_url: startUrl,
    scope: input.scope ?? "/",
    display: input.display ?? "standalone",
    ...(input.displayOverride !== undefined ? { display_override: input.displayOverride } : {}),
    ...(input.orientation !== undefined ? { orientation: input.orientation } : {}),
    ...(input.themeColor !== undefined ? { theme_color: input.themeColor } : {}),
    ...(input.backgroundColor !== undefined ? { background_color: input.backgroundColor } : {}),
    ...(input.lang !== undefined ? { lang: input.lang } : {}),
    ...(input.dir !== undefined ? { dir: input.dir } : {}),
    ...(input.categories !== undefined ? { categories: input.categories } : {}),
    icons: input.icons,
    ...(input.shortcuts !== undefined ? { shortcuts: input.shortcuts } : {}),
    ...(input.shareTarget !== undefined ? { share_target: input.shareTarget } : {}),
    ...(input.protocolHandlers !== undefined ? { protocol_handlers: input.protocolHandlers } : {}),
    ...(input.fileHandlers !== undefined ? { file_handlers: input.fileHandlers } : {}),
  };
  const problems = manifestProblems(manifest);
  if (problems.length > 0) {
    throw new Error(`web app manifest is not installable:\n  - ${problems.join("\n  - ")}`);
  }
  return manifest;
}

/** One `<head>` tag, framework-neutral (the Vite plugin maps it to its own descriptor). */
export interface HeadTag {
  readonly tag: "link" | "meta";
  readonly attrs: Readonly<Record<string, string>>;
}

/** What {@link manifestHeadTags} takes. */
export interface HeadTagsOptions {
  /** Where the manifest is served. Default `"/manifest.webmanifest"`. */
  readonly manifestHref?: string;
}

/**
 * The tags an installable app puts in `<head>`. iOS Safari reads the
 * touch icon and the `apple-mobile-web-app-*` meta instead of (or before)
 * the manifest, so they are derived from it here rather than kept in step by
 * hand.
 */
export function manifestHeadTags(manifest: WebAppManifest, options: HeadTagsOptions = {}): readonly HeadTag[] {
  const tags: HeadTag[] = [{ tag: "link", attrs: { rel: "manifest", href: options.manifestHref ?? "/manifest.webmanifest" } }];
  if (manifest.theme_color !== undefined) tags.push({ tag: "meta", attrs: { name: "theme-color", content: manifest.theme_color } });
  tags.push({ tag: "meta", attrs: { name: "mobile-web-app-capable", content: "yes" } });
  tags.push({ tag: "meta", attrs: { name: "apple-mobile-web-app-capable", content: "yes" } });
  tags.push({ tag: "meta", attrs: { name: "apple-mobile-web-app-title", content: manifest.short_name ?? manifest.name } });
  tags.push({ tag: "meta", attrs: { name: "apple-mobile-web-app-status-bar-style", content: "default" } });
  const touch = [...manifest.icons]
    .filter((i) => (i.purpose ?? "any").split(" ").includes("any"))
    .sort((a, b) => Math.abs(largestSide(a.sizes) - 180) - Math.abs(largestSide(b.sizes) - 180))[0];
  if (touch !== undefined) tags.push({ tag: "link", attrs: { rel: "apple-touch-icon", href: touch.src } });
  return tags;
}
