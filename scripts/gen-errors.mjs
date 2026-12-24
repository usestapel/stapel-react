#!/usr/bin/env node
// AUTO-GEN driver for a pair's backend error map (frontend-core-architecture
// §2.5, §4c). Emits the machine-facing projection of the backend module's error
// registry: every `error.<status>.<code>` key it can raise, its `{param}`
// interpolation slots, an English fallback, and its declared remediation.
//
// WHY: a `StapelApiError.code` is already an i18n key, but if the pair ships no
// en fallback for it the host renders the RAW KEY (review found 43 stapel-auth
// keys — qr_*, oauth_failed, email_taken, refresh_invalid, … — with no
// fallback). Generating the bundle from the registry makes coverage total by
// construction, and the drift gate (`pnpm gen:errors:check`) turns a NEW backend
// key into a red diff instead of a silent raw key at runtime.
//
// SOURCE: the backend's CANONICAL codegen artifact `errors.json` — emitted by
// stapel-auth alongside schema.json/flows.json (task `error-remediation`) and
// committed at `stapel-auth/docs/errors.json`. It is a byte-stable JSON array of
// `{ code, status, params, remediation, en }`, already sorted by `code`, and is
// the SUPERSET of every key the pair can surface (auth registry + cross-cutting
// stapel-core verification + captcha/network/common/field families). This driver
// no longer parses Python sources or re-derives remediation/en heuristically:
// the backend now declares all of it, so we consume the artifact verbatim.
//
// LOCALES (i18n-shipping.md §1, wave 1): the backend ships per-locale catalogs
// `translations/errors.<lang>.json` (flat `{code: text}`) BESIDE the canonical
// `docs/errors.json`. For every discovered (or ERRORS_LOCALES-listed) locale
// this driver ADDITIONALLY emits `errors.<lang>.gen.ts` — a per-locale bundle a
// host imports from the pair's `./i18n/<lang>` subpath, so a locale never
// bloats the main entry. The en outputs stay byte-identical. The generator is
// itself a gate: it fails if a catalog misses a registry code or breaks a
// `{param}` slot, so a stale backend catalog is a red gen:errors:check, not a
// silent English gap.
//
//   AUTH_ERRORS_JSON     backend errors.json path        (default ../stapel-auth/docs/errors.json)
//   ERRORS_OUT           output dir                      (default packages/auth-react/src/i18n/generated)
//   ERRORS_CONST         registry const name             (default "AUTH_ERRORS")
//   ERRORS_TYPE_PREFIX   generated type-name prefix      (default "Auth")
//   ERRORS_LOCALES       locale bundles to emit          (default "auto": discover
//                        translations/errors.<lang>.json beside the backend's
//                        docs/; "none" disables; or a comma list, e.g. "ru,es" —
//                        listed locales are REQUIRED, a missing catalog fails)
//   ERRORS_CATALOG_DIR   locale catalog dir override     (default <backend>/translations)
//   ERRORS_MERGE_CATALOG_DIRS
//                        comma list of EXTRA catalog dirs merged UNDER the
//                        module's own (the general form of the stapel-core
//                        merge, for a registry that inherits a SIBLING
//                        module's keys — e.g. stapel-auth's stapel_gdpr keys,
//                        whose texts live in stapel-gdpr/translations)
//   ERRORS_LOCALE_EXEMPT_OWNERS
//                        comma list of registry OWNERS whose keys a locale
//                        catalog is not required to carry (default: none).
//                        See "KEYS A MODULE OWNS vs KEYS IT MERELY RAISES".
//
//   node scripts/gen-errors.mjs        # generate
//   pnpm gen:errors                    # generate (root script)
//   pnpm gen:errors:check              # drift gate (fails on divergence)
import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");

// Sibling backends live one directory up by default. `SIBLING_ROOT` re-points
// that at a set of PINNED worktrees (`scripts/pin-siblings.mjs`) so a local
// regen reads exactly what CI checks against, instead of whatever the sibling
// checkouts happen to be sitting on — the drift that put commit 3a6211a in
// this repo's history.
const SIBLING_ROOT = process.env.SIBLING_ROOT ?? "..";


const SOURCE = resolve(
  ROOT,
  process.env.AUTH_ERRORS_JSON ?? `${SIBLING_ROOT}/stapel-auth/docs/errors.json`
);
const OUT_DIR =
  process.env.ERRORS_OUT ??
  resolve(ROOT, "packages/auth-react/src/i18n/generated");
const CONST = process.env.ERRORS_CONST ?? "AUTH_ERRORS";
const TYPE_PREFIX = process.env.ERRORS_TYPE_PREFIX ?? "Auth";

const OUT_TS = resolve(OUT_DIR, "errors.gen.ts");
const OUT_JSON = resolve(OUT_DIR, "errors.json");

// Locale catalogs live beside the canonical artifact in the backend repo:
// <backend>/docs/errors.json  ↔  <backend>/translations/errors.<lang>.json.
const CATALOG_DIR =
  process.env.ERRORS_CATALOG_DIR ??
  resolve(dirname(SOURCE), "..", "translations");
const LOCALES_MODE = process.env.ERRORS_LOCALES ?? "auto";
// CORE-OWNED KEYS LIVE IN CORE'S CATALOG, NOT THE MODULE'S.
//
// Until stapel-core 0.22 the coverage gate took its canon from the whole
// in-process registry, so every module had to keep verbatim copies of the ~41
// cross-cutting keys core owns. Core ships and merges them itself now, and
// stapel-workspaces 0.23.0 pruned its copies — which broke THIS generator,
// because it still demanded every registry code from the module's own file.
// The module's catalog stopped being the whole answer; the merge below is the
// same one the backend loader performs at runtime, so what a client bundles is
// what a server would have rendered.
// Resolved the way every other gen:* driver finds a sibling — under
// SIBLING_ROOT — with the registry-relative path as a fallback. The old
// SOURCE-relative guess broke on the runner, where stapel-auth is checked out
// under .errors-source/ and stapel-core under .other-source/: the core catalog
// was silently not found and 42 cross-cutting codes vanished from ru/es.
const coreCatalogCandidates = [
  process.env.ERRORS_CORE_CATALOG_DIR,
  resolve(SIBLING_ROOT, "stapel-core", "django", "translations"),
  resolve(dirname(SOURCE), "..", "..", "stapel-core", "django", "translations"),
].filter(Boolean);
const CORE_CATALOG_DIR = coreCatalogCandidates.find((d) => existsSync(d)) ?? coreCatalogCandidates[0];

// CORE IS NOT THE ONLY FOREIGN OWNER.
//
// A module whose registry inherits keys from a SIBLING module (not just core)
// has the same problem one layer over: stapel-auth 0.25.0 registers as a GDPR
// data owner, so its errors.json carries 15 `stapel_gdpr`-owned keys whose
// locale texts live in stapel-gdpr/translations — auth's own catalog never had
// them and never should. `ERRORS_MERGE_CATALOG_DIRS` (comma-separated dirs) is
// the general form of the core merge: every listed catalog is merged UNDER the
// module's own, in order, exactly as the backend loader merges the catalogs of
// every installed app at runtime. What a client bundles stays what a server
// would have rendered.
//
// This is NOT the same tool as LOCALE_EXEMPT_OWNERS: exempt an owner that ships
// no catalog at all; merge one that does.
const EXTRA_CATALOG_DIRS = (process.env.ERRORS_MERGE_CATALOG_DIRS ?? "")
  .split(",")
  .map((d) => d.trim())
  .filter(Boolean)
  .map((d) => resolve(ROOT, d));

// KEYS A MODULE OWNS vs KEYS IT MERELY RAISES.
//
// The core merge above solves this for ONE owner. It is not the only one: a
// module that imports an L1 library inherits that library's error keys into
// its registry, and stapel-forms is the first case where the library
// (`stapel_attributes`) ships English with `register_service_errors` but no
// `translations/` directory at all — so its 12 keys can never appear in ANY
// locale catalog, and demanding them made the ru/es bundles unbuildable while
// the module's own catalog was perfectly correct.
//
// Exempting an owner means: its keys are NOT required in a locale catalog, and
// any that are absent are simply left out of that locale's bundle (the bundle
// type widens to Partial so the omission is visible to TypeScript rather than
// silently defaulting). The en bundle is unaffected — English comes from the
// registry artifact, which is authoritative for every owner. The pair then
// supplies its own authored strings for those keys in its `./i18n/<lang>`
// module, layered over the generated bundle, until upstream ships catalogs.
//
// This is deliberately opt-in per pair: a module that DOES own a key and
// dropped it from its catalog must still go red.
const LOCALE_EXEMPT_OWNERS = new Set(
  (process.env.ERRORS_LOCALE_EXEMPT_OWNERS ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean)
);

const HEADER = `// AUTO-GENERATED by scripts/gen-errors.mjs — do not edit by hand.
// Source: stapel-auth canonical errors.json (backend codegen artifact).
// Regenerate: pnpm gen:errors   ·   Drift gate: pnpm gen:errors:check
`;

// The remediation vocabulary is declared by the backend; we assert every
// consumed value stays within the finite set the host UX branches on so a new
// backend value can't slip in unnoticed.
const REMEDIATIONS = new Set([
  "retry",
  "wait_and_retry",
  "reauthenticate",
  "verify",
  "fix_input",
  "contact_support",
  "bug",
]);

/** Extract `{name}` interpolation slots, de-duplicated, in first-seen order. */
function paramsOf(en) {
  const seen = [];
  for (const m of en.matchAll(/\{(\w+)\}/g)) {
    if (!seen.includes(m[1])) seen.push(m[1]);
  }
  return seen;
}

function normalize(raw) {
  if (!Array.isArray(raw))
    throw new Error(`errors.json must be a JSON array, got ${typeof raw}`);
  const entries = raw.map((e) => {
    if (!e || typeof e.code !== "string" || typeof e.en !== "string")
      throw new Error(`bad error entry: ${JSON.stringify(e)}`);
    if (!REMEDIATIONS.has(e.remediation))
      throw new Error(
        `error ${e.code}: unknown remediation "${e.remediation}" (expected one of ${[...REMEDIATIONS].join(", ")})`
      );
    const params = Array.isArray(e.params) ? e.params : paramsOf(e.en);
    return {
      code: e.code,
      status: Number(e.status ?? Number.parseInt(e.code.split(".")[1], 10)),
      params,
      remediation: e.remediation,
      en: e.en,
      // Retained for LOCALE_EXEMPT_OWNERS only. Every emitted artifact picks
      // its fields explicitly, so carrying this changes no output.
      owner: typeof e.owner === "string" ? e.owner : undefined,
    };
  });
  // Stable order = sort by code, so regeneration is byte-identical (the backend
  // artifact is already sorted, but we don't rely on it).
  return entries.sort((a, b) => a.code.localeCompare(b.code));
}

/** Locales to emit: explicit list (required), auto-discovered, or none. */
async function resolveLocales() {
  if (LOCALES_MODE === "none") return [];
  if (LOCALES_MODE !== "auto")
    return LOCALES_MODE.split(",").map((l) => l.trim()).filter(Boolean);
  let names;
  try {
    names = await readdir(CATALOG_DIR);
  } catch {
    return []; // no translations/ dir — backend hasn't shipped catalogs yet
  }
  return names
    .map((n) => /^errors\.([A-Za-z-]+)\.json$/.exec(n)?.[1])
    .filter(Boolean)
    .sort();
}

/**
 * A locale's catalog as the RUNTIME sees it: core's cross-cutting keys under
 * the module's own, module wins on a collision (a module may deliberately
 * reword a key it owns; it may not silently shadow one it does not).
 *
 * Core's catalog missing entirely is not fatal BY ITSELF — a checkout without
 * the sibling still generates, it just carries whatever the module itself has,
 * which is exactly the pre-0.23 shape. It becomes fatal only if keys are then
 * missing, and in that case the caller must say WHICH of the two causes it was:
 * a stale backend catalog, or a sibling that was never checked out. The first
 * cut of this merge swallowed the difference and CI blamed the module for
 * pruning keys core had simply not been fetched to supply.
 */
async function mergedCatalog(locale, moduleCatalog) {
  const path = resolve(CORE_CATALOG_DIR, `errors.${locale}.json`);
  let core = {};
  let coreFound = false;
  try {
    core = JSON.parse(await readFile(path, "utf8"));
    coreFound = true;
  } catch {
    core = {};
  }
  // Sibling owners' catalogs (ERRORS_MERGE_CATALOG_DIRS), same rule as core:
  // under the module's own, later dirs winning over earlier ones. A listed dir
  // that carries no catalog for this locale is not fatal by itself — a missing
  // key is, and the message below names both possible causes.
  let siblings = {};
  const siblingsMissing = [];
  for (const dir of EXTRA_CATALOG_DIRS) {
    const p = resolve(dir, `errors.${locale}.json`);
    try {
      siblings = { ...siblings, ...JSON.parse(await readFile(p, "utf8")) };
    } catch {
      siblingsMissing.push(p);
    }
  }
  return {
    catalog: { ...core, ...siblings, ...moduleCatalog },
    coreFound,
    corePath: path,
    siblingsMissing,
  };
}

/**
 * Validate a locale catalog against the registry and render its bundle module.
 * Fails loudly on a missing code or a broken `{param}` slot — the frontend twin
 * of the backend's `check_translation_catalogs` gate.
 */
function renderLocaleBundle(entries, locale, catalog, core = {}) {
  // An exempt owner's keys are not REQUIRED here (see LOCALE_EXEMPT_OWNERS);
  // any it happens to supply are still emitted.
  const required = entries.filter(
    (e) => e.owner === undefined || !LOCALE_EXEMPT_OWNERS.has(e.owner)
  );
  const missing = required.filter((e) => !catalog[e.code]);
  if (missing.length)
    throw new Error(
      `errors.${locale}.json misses ${missing.length} registry code(s): ` +
        `${missing.slice(0, 8).map((e) => e.code).join(", ")}` +
        (missing.length > 8 ? ` (+${missing.length - 8})` : "") +
        (core.coreFound === false
          ? // The likely cause, stated instead of guessed at: most of these
            // keys are core-owned, and core's catalog was not on disk to
            // supply them. Blaming the module's file here sends whoever
            // reads this to regenerate a catalog that is already correct.
            ` — and stapel-core's catalog was NOT found at ${core.corePath}, ` +
            `which is where the cross-cutting keys live since 0.23. Check out ` +
            `the sibling (or set ERRORS_CORE_CATALOG_DIR) before blaming this module's file.`
          : core.siblingsMissing?.length
            ? // Same shape one owner over: a merged sibling catalog listed in
              // ERRORS_MERGE_CATALOG_DIRS was not on disk to supply its keys.
              ` — and these merged catalogs were NOT found: ` +
              `${core.siblingsMissing.join(", ")}. Check the sibling checkout ` +
              `(ERRORS_MERGE_CATALOG_DIRS) before blaming this module's file.`
            : ` — regenerate the backend catalog (translate_catalogs --domain errors --lang ${locale})`)
    );
  const carried = entries.filter((e) => catalog[e.code] !== undefined);
  for (const e of carried) {
    // Every slot the English sentence interpolates, and nothing undeclared: a
    // code may declare a param its sentences do not print.
    const got = paramsOf(catalog[e.code]).sort();
    const need = paramsOf(e.en).sort();
    if (need.some((p) => !got.includes(p)) || got.some((p) => !e.params.includes(p)))
      throw new Error(
        `errors.${locale}.json ${e.code}: placeholders [${got}] ≠ canon [${need}] (declared [${e.params}])`
      );
  }
  const suffix = locale[0].toUpperCase() + locale.slice(1).toLowerCase();
  const bundleName = `${TYPE_PREFIX.toLowerCase()}ErrorBundle${suffix}`;
  const lines = carried
    .map((e) => `  ${JSON.stringify(e.code)}: ${JSON.stringify(catalog[e.code])},`)
    .join("\n");

  // Byte-identical to the pre-exemption output when nothing is omitted, so
  // enrolling this feature moves no already-generated pair.
  const omitted = entries.filter((e) => catalog[e.code] === undefined);
  const complete = omitted.length === 0;
  const owners = [...new Set(omitted.map((e) => e.owner ?? "unknown"))].sort();
  const docs = complete
    ? ` * \`${locale}\` texts for every backend error code — complete over the registry by
 * construction (the generator fails on a gap; the Record type fails compilation
 * on drift). Import from the pair's \`./i18n/${locale}\` subpath, NOT the main
 * entry, so the locale stays out of hosts that don't ship it.`
    : ` * \`${locale}\` texts for the backend error codes this catalog carries.
 *
 * PARTIAL, and deliberately typed to say so: ${omitted.length} key(s) owned by
 * ${owners.join(", ")} are absent, because that owner ships no locale catalog
 * (ERRORS_LOCALE_EXEMPT_OWNERS). English for them still comes from the registry
 * artifact via the en bundle; the pair layers its own authored \`${locale}\`
 * strings over this one until upstream ships translations. \`Partial\` is what
 * makes the gap visible to TypeScript instead of a silent English fallback.
 *
 * Import from the pair's \`./i18n/${locale}\` subpath, NOT the main entry, so
 * the locale stays out of hosts that don't ship it.`;
  const bundleType = complete
    ? `Record<${TYPE_PREFIX}ErrorCode, string>`
    : `Partial<Record<${TYPE_PREFIX}ErrorCode, string>>`;

  const body = `${HEADER}// Locale source: backend translations/errors.${locale}.json (locale catalog
// beside the canonical errors.json — i18n-shipping.md §1).
import type { ${TYPE_PREFIX}ErrorCode } from "./errors.gen.js";

/**
${docs}
 */
export const ${bundleName}: ${bundleType} = {
${lines}
};
`;
  return { bundleName, body, file: `errors.${locale}.gen.ts` };
}

async function main() {
  const raw = JSON.parse(await readFile(SOURCE, "utf8"));
  const entries = normalize(raw);
  if (entries.length === 0)
    throw new Error(`no error keys in ${SOURCE}`);

  const specLines = entries
    .map(
      (e) =>
        `  ${JSON.stringify(e.code)}: { status: ${e.status}, params: ${JSON.stringify(
          e.params
        )}, remediation: ${JSON.stringify(e.remediation)}, en: ${JSON.stringify(e.en)} },`
    )
    .join("\n");

  const bundleLines = entries
    .map((e) => `  ${JSON.stringify(e.code)}: ${JSON.stringify(e.en)},`)
    .join("\n");

  const codesLines = entries
    .map((e) => `  ${JSON.stringify(e.code)},`)
    .join("\n");

  const body = `${HEADER}
/**
 * Remediation vocabulary (frontend-core-architecture §2.5). Declared by the
 * backend on the error registry and consumed verbatim from its \`errors.json\`
 * artifact. A host maps it to UX — retryable → "try again"; \`wait_and_retry\` →
 * timer from \`params.retry_after_minutes\`; \`verify\` → the step-up seam;
 * \`fix_input\` → highlight the offending field.
 */
export type Remediation =
  | "retry"
  | "wait_and_retry"
  | "reauthenticate"
  | "verify"
  | "fix_input"
  | "contact_support"
  | "bug";

export interface ${TYPE_PREFIX}ErrorSpec {
  /** HTTP status the backend raises this key with. */
  readonly status: number;
  /** \`{param}\` interpolation slots present in the message. */
  readonly params: readonly string[];
  /** Remediation hint declared by the backend (see {@link Remediation}). */
  readonly remediation: Remediation;
  /** English fallback (source: stapel-auth errors.json). */
  readonly en: string;
}

/**
 * The ${CONST} map — every \`error.*\` key stapel-auth can raise, keyed by its
 * canonical code. The single source of truth behind the en fallback bundle, the
 * remediation lookup, and the manifest \`errors\` block.
 */
export const ${CONST} = {
${specLines}
} as const;

export type ${TYPE_PREFIX}ErrorCode = keyof typeof ${CONST};

/** Every backend error code this module can surface, sorted. */
export const ${TYPE_PREFIX.toUpperCase()}_ERROR_CODES: readonly ${TYPE_PREFIX}ErrorCode[] = [
${codesLines}
];

/**
 * English fallback bundle — one string per backend key, so a \`StapelApiError.code\`
 * never renders as a raw key. Merged UNDER the hand-polished UI copy in
 * {@link authI18nBundleEn} (polish wins; this guarantees coverage).
 */
export const ${TYPE_PREFIX.toLowerCase()}ErrorBundleEn: Record<${TYPE_PREFIX}ErrorCode, string> = {
${bundleLines}
};
`;

  await mkdir(OUT_DIR, { recursive: true });
  await writeFile(OUT_TS, body);
  await writeFile(
    OUT_JSON,
    `${JSON.stringify(
      entries.map((e) => ({
        code: e.code,
        status: e.status,
        params: e.params,
        remediation: e.remediation,
        en: e.en,
      })),
      null,
      2
    )}\n`
  );

  const locales = await resolveLocales();
  for (const locale of locales) {
    const catalogPath = resolve(CATALOG_DIR, `errors.${locale}.json`);
    let catalogRaw;
    try {
      catalogRaw = await readFile(catalogPath, "utf8");
    } catch (e) {
      throw new Error(
        `ERRORS_LOCALES lists "${locale}" but ${catalogPath} is unreadable: ${e.message}`
      );
    }
    const catalog = JSON.parse(catalogRaw);
    if (!catalog || typeof catalog !== "object" || Array.isArray(catalog))
      throw new Error(`${catalogPath} must be a flat {code: text} object`);
    // Core's cross-cutting keys merged UNDER the module's own — see
    // `mergedCatalog`. Without this the generator still demanded every
    // registry code from the module's file, which stopped being true when
    // stapel-workspaces 0.23.0 pruned the copies core now owns.
    const merged = await mergedCatalog(locale, catalog);
    const { body, file } = renderLocaleBundle(
      entries,
      locale,
      merged.catalog,
      merged
    );
    await writeFile(resolve(OUT_DIR, file), body);
    console.error(`gen:errors: ${locale} locale bundle → ${resolve(OUT_DIR, file)}`);
  }

  console.error(
    `gen:errors: ${entries.length} error keys from ${SOURCE}\n            → ${OUT_TS}`
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
