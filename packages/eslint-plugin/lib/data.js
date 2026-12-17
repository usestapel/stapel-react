// Data layer for the guardrail rules (frontend-guardrails §2.1: "Data-driven,
// out of the SAME artifacts"). Rules never carry their own token / i18n lists —
// they read the generated manifests the codegen writes, so lint and code cannot
// drift. Everything here is defensive: a missing manifest degrades a rule to a
// no-op (empty catalog) rather than crashing the lint run, and every lookup is
// overridable via `settings.stapel` so consumers (and RuleTester) stay
// deterministic.
import { createRequire } from "node:module";
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const HERE = dirname(fileURLToPath(import.meta.url));

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

/** Walk up from `start` until a directory contains `marker`; null if none. */
function findUp(marker, start) {
  let dir = start;
  for (;;) {
    if (existsSync(join(dir, marker))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/** Nearest pnpm/monorepo workspace root above `from`. */
function workspaceRoot(from) {
  return (
    findUp("pnpm-workspace.yaml", from) ??
    findUp("pnpm-lock.yaml", from) ??
    null
  );
}

// ── Token catalog ──────────────────────────────────────────────────────────

function loadTokensManifest(settings) {
  if (settings.tokensManifest) return settings.tokensManifest;
  if (settings.tokensManifestPath) return readJson(settings.tokensManifestPath);
  // The token authority is @stapel/tokens — a real dependency of this plugin.
  try {
    return require("@stapel/tokens/manifest.json");
  } catch {
    /* fall through to workspace discovery */
  }
  const root = workspaceRoot(HERE);
  if (root) {
    const m = readJson(join(root, "packages", "tokens", "manifest.json"));
    if (m) return m;
  }
  return null;
}

function buildTokenCatalog(manifest) {
  // A HOST token manifest (`tokens.manifest.json`, what the `tailwind` preset
  // points at) lists every variable its generated stylesheets declare: every
  // `--stapel-<name>` there is a real name, host roles included.
  if (Array.isArray(manifest?.cssVars)) {
    const declared = new Set(
      manifest.cssVars.filter((v) => v.startsWith("--stapel-")).map((v) => v.slice("--stapel-".length))
    );
    const ramps = new Set(Array.isArray(manifest.ramps) ? manifest.ramps : []);
    return {
      core: declared,
      component: new Set(),
      ramps,
      responsive: new Set(),
      all: declared,
      hasToken: (name) => declared.has(name),
      hasRamp: (name) => ramps.has(name),
      loaded: declared.size > 0,
    };
  }
  const t = manifest?.tokens ?? {};
  const core = new Set(t.core ?? []);
  const component = new Set(t.component ?? []);
  const ramps = new Set(manifest?.ramps?.names ?? []);
  // Scale roles that change with the viewport (`page-gutter`). They are the
  // one scale namespace with no prefix on the wire, so a rule policing colour
  // roles by name needs the catalog to say they are scales.
  const responsive = new Set(t.scales?.responsive ?? []);
  const all = new Set([...core, ...component]);
  return {
    core,
    component,
    ramps,
    responsive,
    all,
    /** true if `name` is a known L2 core or L3 component token */
    hasToken: (name) => all.has(name),
    /** true if `name` is a known L1 raw ramp (e.g. "gray", "brand") */
    hasRamp: (name) => ramps.has(name),
    loaded: all.size > 0 || ramps.size > 0,
  };
}

let _tokenCatalogDefault;
export function loadTokenCatalog(settings = {}) {
  const overridden =
    settings.tokensManifest || settings.tokensManifestPath;
  if (overridden) return buildTokenCatalog(loadTokensManifest(settings));
  if (!_tokenCatalogDefault) {
    _tokenCatalogDefault = buildTokenCatalog(loadTokensManifest(settings));
  }
  return _tokenCatalogDefault;
}

// ── i18n key registry ────────────────────────────────────────────────────────

function discoverWorkspaceI18nKeys(from) {
  const root = workspaceRoot(from);
  if (!root) return [];
  const pkgsDir = join(root, "packages");
  if (!existsSync(pkgsDir)) return [];
  const out = [];
  let entries = [];
  try {
    entries = readdirSync(pkgsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);
  } catch {
    return [];
  }
  for (const name of entries) {
    const manifest = readJson(join(pkgsDir, name, "manifest.json"));
    if (manifest && Array.isArray(manifest.i18nKeys)) {
      out.push(manifest);
    }
  }
  return out;
}

function buildI18nRegistry(manifests, extraKeys) {
  const keys = new Set(extraKeys ?? []);
  for (const m of manifests) {
    for (const k of m.i18nKeys ?? []) keys.add(k);
  }
  // Managed namespaces = the top-level segment of every known key. The
  // existence rule only fires inside a MANAGED namespace (false-positive
  // policy, §2.2): an unknown key under a namespace nobody manages is treated
  // as an app-local key, not a typo.
  const namespaces = new Set();
  for (const k of keys) {
    const dot = k.indexOf(".");
    if (dot > 0) namespaces.add(k.slice(0, dot));
  }
  return {
    keys,
    namespaces,
    has: (k) => keys.has(k),
    manages: (k) => {
      const dot = k.indexOf(".");
      return dot > 0 && namespaces.has(k.slice(0, dot));
    },
    loaded: keys.size > 0,
  };
}

let _i18nDefault;
export function loadI18nRegistry(settings = {}) {
  if (settings.i18nKeys) {
    return buildI18nRegistry([], settings.i18nKeys);
  }
  if (settings.i18nManifests) {
    return buildI18nRegistry(settings.i18nManifests, settings.extraI18nKeys);
  }
  if (!_i18nDefault) {
    _i18nDefault = buildI18nRegistry(
      discoverWorkspaceI18nKeys(process.cwd ? process.cwd() : HERE),
      undefined
    );
  }
  return _i18nDefault;
}

// ── analytics event registry (events.json / manifest.events) ─────────────────
//
// The known-event lint (G4) reads the SAME generated projection the report (G5)
// reads: the `events` section of each package manifest.json (defineEvent call
// sites → `defined`, flows.json funnels → `flows`). A missing manifest / events
// section degrades the rule to a no-op (empty catalog), never a crash — exactly
// like the token and i18n loaders above (§2.1: one source, all projections).

/** Strip the `<step>` / `*` placeholder tail off a flow event pattern. */
function flowBaseOf(eventPattern) {
  return String(eventPattern)
    .replace(/\.<step>$/, "")
    .replace(/\.\*$/, "");
}

/** The app projection's schema versions this plugin reads (`stapel-events gen` writes `schema`). */
export const EVENTS_SCHEMAS = [1];

/**
 * One events document, normalised to the manifest shape. Two shapes exist:
 * - a package manifest's `events` section, `{ events: { defined: [...], flows: [...] } }`;
 * - the app projection the `stapel-events` bin of `@stapel/analytics` writes,
 *   `{ schema: 1, events: [{ name, description, props, kind, flow?, file }] }`.
 * Anything else is null (never guessed).
 */
export function normalizeEventsDoc(doc) {
  if (!doc || typeof doc !== "object") return null;
  if (Array.isArray(doc.events)) {
    if (!EVENTS_SCHEMAS.includes(doc.schema)) return null;
    return {
      events: {
        defined: doc.events
          .filter((e) => e && typeof e.name === "string")
          .map((e) => ({ name: e.name, kind: e.kind === "mark" ? "mark" : "event" })),
        flows: [],
      },
    };
  }
  if (doc.events && typeof doc.events === "object") return doc;
  return null;
}

/**
 * An events document from disk (either shape) → `{ doc, unsupported }`: `doc`
 * normalised or null; `unsupported` the `schema` of an app projection this
 * plugin version does not read (so the caller can say so), else null.
 */
function readEventsFile(path) {
  const raw = readJson(path);
  const doc = normalizeEventsDoc(raw);
  const unsupported = !doc && raw && Array.isArray(raw.events) ? raw.schema ?? "(none)" : null;
  return { doc, unsupported };
}

/** `mtime:size` of a file, or "-" when it is absent: a cache key that moves when the file is rewritten. */
function fileStamp(path) {
  try {
    const st = statSync(path);
    return `${st.mtimeMs}:${st.size}`;
  } catch {
    return "-";
  }
}

/**
 * The files discovery reads from `cwd`, cached per working directory (the
 * listing; each file's content is keyed by its stamp): the workspace's
 * `packages/*\/manifest.json`, the app's `events.json` next to its
 * package.json (`stapel-events gen` writes it there by default; listed even
 * before it exists), and the installed `@stapel/*` manifests, whose events an
 * app may track too (read only when the app projection exists).
 */
const _eventSourcesByCwd = new Map();
function discoverEventSources(cwd) {
  if (_eventSourcesByCwd.has(cwd)) return _eventSourcesByCwd.get(cwd);
  const workspace = [];
  const root = workspaceRoot(cwd);
  if (root) {
    const pkgsDir = join(root, "packages");
    try {
      for (const d of readdirSync(pkgsDir, { withFileTypes: true })) if (d.isDirectory()) workspace.push(join(pkgsDir, d.name, "manifest.json"));
    } catch {
      /* no packages */
    }
  }
  const appDir = findUp("package.json", cwd);
  const app = appDir ? join(appDir, "events.json") : null;
  const installed = [];
  if (appDir) {
    const scope = join(appDir, "node_modules", "@stapel");
    try {
      for (const name of readdirSync(scope)) installed.push(join(scope, name, "manifest.json"));
    } catch {
      /* nothing installed */
    }
  }
  const sources = { workspace, app, installed };
  _eventSourcesByCwd.set(cwd, sources);
  return sources;
}

function buildEventsCatalog(manifests, extraNames) {
  const defined = new Set(extraNames ?? []);
  const flowBases = new Set();
  /** name -> "event" | "mark", when a document says. */
  const kinds = new Map();
  for (const raw of manifests) {
    const m = normalizeEventsDoc(raw) ?? raw;
    const ev = m?.events;
    if (!ev || Array.isArray(ev)) continue;
    for (const d of ev.defined ?? []) {
      if (!d || !d.name) continue;
      defined.add(d.name);
      if (d.kind === "mark" || d.kind === "event") kinds.set(d.name, d.kind);
    }
    for (const f of ev.flows ?? []) {
      if (f && f.event) flowBases.add(flowBaseOf(f.event));
      if (f && f.flow) flowBases.add(`flow.${f.flow}`);
    }
  }
  const isKnown = (name) => {
    if (defined.has(name)) return true;
    for (const base of flowBases) {
      if (name === base || name.startsWith(base + ".")) return true;
    }
    return false;
  };
  return {
    defined,
    flowBases,
    /**
     * A name is known if it is a declared event, OR it is a flow event under a
     * known funnel base (`flow.<id>.<step>`) — flow steps are open-ended, so we
     * match by prefix rather than enumerating every step.
     */
    isKnown,
    /** "event" | "mark" when the catalog records the declaration's kind, else undefined. */
    kindOf: (name) => kinds.get(name),
    loaded: defined.size > 0 || flowBases.size > 0,
    /** App projections that were found but carry a schema this plugin does not read: [{ path, schema }]. */
    unsupported: [],
    /** Names of `settings.eventNames` the documents already have (the setting is redundant for them). */
    redundantEventNames: [],
  };
}

/** Documents of `paths` → `{ docs, unsupported: [{ path, schema }] }`. */
function readEventFiles(paths) {
  const docs = [];
  const unsupported = [];
  for (const path of paths) {
    const { doc, unsupported: schema } = readEventsFile(path);
    if (doc) docs.push(doc);
    else if (schema !== null) unsupported.push({ path, schema });
  }
  return { docs, unsupported };
}

/** The built catalog per source key, with the stamp of every file it read: `key -> { stamp, catalog }`. */
const _eventsCatalogCache = new Map();

/** A catalog of `docs` with `settings.eventNames` added (see loadEventsCatalog). */
function catalogOf(docs, unsupported, settings) {
  const extra = settings.extraEventNames ?? [];
  const names = settings.eventNames ?? [];
  const fromDocs = buildEventsCatalog(docs, extra);
  let catalog = fromDocs;
  if (names.length > 0) {
    catalog = buildEventsCatalog(docs, [...extra, ...names]);
    if (fromDocs.loaded) catalog.redundantEventNames = names.filter((n) => fromDocs.isKnown(n));
  }
  catalog.unsupported = unsupported;
  return catalog;
}

/**
 * The events catalog. Its documents, by precedence: `settings.eventsManifests`
 * (documents of either shape); `settings.eventsCatalog` (a path or a list of
 * paths to `events.json` files of either shape, relative to the working
 * directory); else discovery (discoverEventSources). A file is re-read when
 * its mtime or size changes, so a long-running editor ESLint server sees a
 * regenerated catalog.
 *
 * `settings.eventNames` only ADDS names: the documents win for kinds (a mark
 * stays a mark). Without any document the names alone are the catalog (they
 * carry no kinds). `extraEventNames` adds names the same way.
 */
export function loadEventsCatalog(settings = {}) {
  if (settings.eventsManifests) return catalogOf(settings.eventsManifests, [], settings);
  const cwd = process.cwd ? process.cwd() : HERE;
  let key;
  let read;
  if (settings.eventsCatalog) {
    const paths = (Array.isArray(settings.eventsCatalog) ? settings.eventsCatalog : [settings.eventsCatalog]).map((p) => resolve(cwd, p));
    key = `files\0${paths.join("\0")}`;
    read = { paths, run: () => readEventFiles(paths) };
  } else {
    const { workspace, app, installed } = discoverEventSources(cwd);
    const paths = [...workspace, ...(app ? [app, ...installed] : [])];
    key = `discover\0${cwd}`;
    read = {
      paths,
      run: () => {
        const ws = readEventFiles(workspace);
        const own = readEventFiles(app ? [app] : []);
        // The installed manifests count for an app that has its own projection.
        const deps = own.docs.length > 0 ? readEventFiles(installed) : { docs: [], unsupported: [] };
        return { docs: [...ws.docs, ...own.docs, ...deps.docs], unsupported: [...ws.unsupported, ...own.unsupported] };
      },
    };
  }
  const names = [...(settings.eventNames ?? []), "\0", ...(settings.extraEventNames ?? [])].join("\0");
  const stamp = `${read.paths.map(fileStamp).join("\0")}\0\0${names}`;
  const hit = _eventsCatalogCache.get(key);
  if (hit && hit.stamp === stamp) return hit.catalog;
  const { docs, unsupported } = read.run();
  const catalog = catalogOf(docs, unsupported, settings);
  _eventsCatalogCache.set(key, { stamp, catalog });
  return catalog;
}

// ── installed @stapel/analytics ──────────────────────────────────────────────

const _analyticsVersionByCwd = new Map();
/**
 * The version of `@stapel/analytics` the linted project has installed (read
 * once per working directory from `node_modules/@stapel/analytics/package.json`
 * up from it), or null. `settings.analyticsVersion` overrides it.
 */
export function installedAnalyticsVersion(settings = {}, cwd = process.cwd ? process.cwd() : HERE) {
  if (typeof settings.analyticsVersion === "string") return settings.analyticsVersion;
  if (!_analyticsVersionByCwd.has(cwd)) {
    const manifest = join("node_modules", "@stapel", "analytics", "package.json");
    const dir = findUp(manifest, cwd);
    const version = dir ? readJson(join(dir, manifest))?.version : null;
    _analyticsVersionByCwd.set(cwd, typeof version === "string" ? version : null);
  }
  return _analyticsVersionByCwd.get(cwd);
}

/** True when semver `version` is at least `min` (a prerelease of `min` is below it); false for null. */
export function versionAtLeast(version, min) {
  const parse = (v) => {
    const m = /^(\d+)\.(\d+)\.(\d+)(-.+)?$/.exec(String(v).trim());
    return m ? [Number(m[1]), Number(m[2]), Number(m[3]), m[4] ? 0 : 1] : null;
  };
  const a = version == null ? null : parse(version);
  const b = parse(min);
  if (!a || !b) return false;
  for (let i = 0; i < 4; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return true;
}

// ── operation-path catalog (manifest.operations) ─────────────────────────────
//
// The no-string-paths lint reads the SAME generated projection the code and the
// llms.txt read: the `operations` section of each package manifest.json (schema
// operationId → { method, path }). A path an agent hand-writes is authoritative
// only if it matches a catalogued operation — so the rule can name the op to
// call instead. A missing manifest / operations section degrades the data to an
// empty catalog (the rule still flags the syntactic `client.<verb>("/…")` shape,
// never crashes) — exactly like the token / i18n / events loaders above (§2.1).

function discoverWorkspaceOperationManifests(from) {
  const root = workspaceRoot(from);
  if (!root) return [];
  const pkgsDir = join(root, "packages");
  if (!existsSync(pkgsDir)) return [];
  const out = [];
  let entries = [];
  try {
    entries = readdirSync(pkgsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);
  } catch {
    return [];
  }
  for (const name of entries) {
    const manifest = readJson(join(pkgsDir, name, "manifest.json"));
    if (manifest && manifest.operations) out.push(manifest);
  }
  return out;
}

function buildOperationCatalog(manifests, extraPaths) {
  // path → { pkg, operation } for the exact-match lookup + a set of paths for
  // template-prefix matching (`\`${base}/me/\`` shares the trailing segments).
  const byPath = new Map();
  for (const p of extraPaths ?? []) if (p) byPath.set(p, { pkg: null, operation: null });
  for (const m of manifests) {
    const pkg = m.package ?? null;
    for (const [id, op] of Object.entries(m.operations ?? {})) {
      if (op && typeof op.path === "string" && !byPath.has(op.path)) {
        byPath.set(op.path, { pkg, operation: id });
      }
    }
  }
  const paths = [...byPath.keys()];
  /**
   * The catalogued operation for a path string, by exact match or — for a
   * client-relative literal like `/me/` under a `/auth/api` base URL — by
   * trailing-segment suffix. Returns { pkg, operation } or null.
   */
  const resolve = (str) => {
    // A meaningful path has a segment beyond the leading slash — never resolve a
    // bare "/" (every catalogued path ends with one, so it would match all).
    if (typeof str !== "string" || str.length < 2 || !/[A-Za-z0-9]/.test(str)) {
      return null;
    }
    const exact = byPath.get(str);
    if (exact) return exact;
    // Suffix match aligns at a segment boundary because `str` starts with "/".
    for (const p of paths) if (str.startsWith("/") && p.endsWith(str)) return byPath.get(p);
    return null;
  };
  return {
    byPath,
    paths,
    resolve,
    /** Exact catalogued operation for a literal path string, else null. */
    lookup: (str) => byPath.get(str) ?? null,
    /** True if `str` is (or ends with) a catalogued operation path. */
    matches: (str) => resolve(str) !== null,
    loaded: byPath.size > 0,
  };
}

let _operationCatalogDefault;
export function loadOperationCatalog(settings = {}) {
  if (settings.operationPaths) {
    return buildOperationCatalog([], settings.operationPaths);
  }
  if (settings.operationsManifests) {
    return buildOperationCatalog(settings.operationsManifests, settings.extraOperationPaths);
  }
  if (!_operationCatalogDefault) {
    _operationCatalogDefault = buildOperationCatalog(
      discoverWorkspaceOperationManifests(process.cwd ? process.cwd() : HERE),
      undefined
    );
  }
  return _operationCatalogDefault;
}

// ── reserved backend-path catalog (reserved-paths.json) ──────────────────────
//
// no-reserved-backend-route reads the SAME projection stapel-tools' project
// generator emits at the workspace root: a flat array of path PREFIXES a
// backend module reserves under its own slug (`/<mod>/api/…`,
// `/<mod>/swagger…`), plus the project-wide infra prefixes nginx enforces
// (`/admin`, `/staticfiles`, `/media` — §57 canon, compose_templates.NGINX_CONF).
// Schema: `{ "reservedPathPrefixes": string[] }`. A bare module ROOT
// (`/<mod>`) must never appear in the list — roots belong to the frontend SPA
// by convention; only sub-path reservations are catalogued. A missing/
// unreadable file degrades the rule to a no-op (empty catalog, never a
// crash) — exactly like the token/i18n/events/operation loaders above (§2.1).

function discoverReservedPathsFile(from) {
  const root = workspaceRoot(from);
  if (root) {
    const p = join(root, "reserved-paths.json");
    if (existsSync(p)) return p;
  }
  const local = join(from, "reserved-paths.json");
  if (existsSync(local)) return local;
  return null;
}

function buildReservedPathCatalog(prefixes) {
  const list = (prefixes ?? []).filter(
    (p) => typeof p === "string" && p.length > 0
  );
  return {
    prefixes: list,
    loaded: list.length > 0,
    /**
     * The reserved prefix a route path falls INTO — equal to it, or past a
     * segment boundary beneath it — else null. A route that merely shares a
     * prefix's leading segment (a bare module root, e.g. "/calendar" against
     * reserved "/calendar/api") does NOT match: roots are the frontend's by
     * canon, only sub-paths are reserved.
     */
    matches: (route) => {
      if (typeof route !== "string" || !route.startsWith("/")) return null;
      for (const p of list) {
        const boundary = p.endsWith("/") ? p : `${p}/`;
        if (route === p || route.startsWith(boundary)) return p;
      }
      return null;
    },
  };
}

let _reservedPathCatalogDefault;
export function loadReservedPathCatalog(settings = {}) {
  if (settings.reservedPaths) {
    return buildReservedPathCatalog(settings.reservedPaths);
  }
  if (settings.reservedPathsFile) {
    // Explicit override → never memoized (mirrors the other loaders: only the
    // zero-config discovered default is cached).
    return buildReservedPathCatalog(
      readJson(settings.reservedPathsFile)?.reservedPathPrefixes
    );
  }
  if (!_reservedPathCatalogDefault) {
    const file = discoverReservedPathsFile(
      process.cwd ? process.cwd() : HERE
    );
    _reservedPathCatalogDefault = buildReservedPathCatalog(
      file ? readJson(file)?.reservedPathPrefixes : undefined
    );
  }
  return _reservedPathCatalogDefault;
}

// ── dimension scales (spacing / radii / type steps) ─────────────────────────
//
// `no-raw-dimensions` needs the NUMBERS behind the scale, not just the token
// names — its autofix rewrites `padding: 16` to `spacing[4]`, which is only
// sound if 4 really is 16 in the live theme. manifest.json carries the colour
// role dictionary and nothing else, so the source here is the theme JSON that
// generates `src/generated/tokens.ts` in the first place: same file, same
// numbers, no third copy of the scale living in a lint rule (§2.1).
function loadThemeScales(settings) {
  if (settings.scales) return settings.scales;
  if (settings.themeFile) return readJson(settings.themeFile)?.scales ?? null;
  try {
    return require("@stapel/tokens/theme.default.json").scales ?? null;
  } catch {
    /* fall through to workspace discovery */
  }
  const root = workspaceRoot(HERE);
  if (root) {
    const theme = readJson(join(root, "packages", "tokens", "theme.default.json"));
    if (theme?.scales) return theme.scales;
  }
  return null;
}

function buildScaleCatalog(scales) {
  // number → step name, for the three scales a dimension can come from.
  const spacing = new Map();
  for (const [step, value] of Object.entries(scales?.spacing ?? {})) {
    if (typeof value === "number" && !spacing.has(value)) spacing.set(value, step);
  }
  const radii = new Map();
  for (const [name, value] of Object.entries(scales?.radii ?? {})) {
    if (typeof value === "number" && !radii.has(value)) radii.set(value, name);
  }
  const fontSize = new Map();
  for (const [name, step] of Object.entries(scales?.fontSize ?? {})) {
    const value = step?.fontSize;
    if (typeof value === "number" && !fontSize.has(value)) fontSize.set(value, name);
  }
  return {
    spacing,
    radii,
    fontSize,
    loaded: spacing.size > 0 || radii.size > 0 || fontSize.size > 0,
  };
}

let _scaleCatalogDefault;
export function loadScaleCatalog(settings = {}) {
  if (settings.scales || settings.themeFile) {
    return buildScaleCatalog(loadThemeScales(settings));
  }
  if (!_scaleCatalogDefault) {
    _scaleCatalogDefault = buildScaleCatalog(loadThemeScales(settings));
  }
  return _scaleCatalogDefault;
}

/** Read `context.settings.stapel` (flat config) with a stable empty default. */
export function stapelSettings(context) {
  return (context.settings && context.settings.stapel) || {};
}

// Test hook: clear memoized defaults so RuleTester cases stay independent.
export function __resetCaches() {
  _tokenCatalogDefault = undefined;
  _i18nDefault = undefined;
  _eventsCatalogCache.clear();
  _eventSourcesByCwd.clear();
  _analyticsVersionByCwd.clear();
  _operationCatalogDefault = undefined;
  _reservedPathCatalogDefault = undefined;
  _scaleCatalogDefault = undefined;
}

export { resolve as _resolve };
