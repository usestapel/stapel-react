// The lint ratchet: a committed, counted baseline of findings that can only
// shrink. Same semantics as stapel-kmp's `lint-baseline.txt`
// (tools/lint/rules/.../cli/Baseline.kt):
//
//   - a key is (rule, file, subject, suppressed) — never the line, so moving
//     code changes nothing; a count per key, so a second occurrence of a held
//     finding is new;
//   - `file` is relative to the directory of the baseline file, so the run's
//     working directory changes nothing;
//   - `subject` is what the finding is about, from the rule's report data
//     (lib/subjects.js), never from the message wording;
//   - a finding silenced by an `eslint-disable` comment is still a finding: it
//     is held in its own bucket (`suppressed: true`), so a disable comment
//     cannot add a finding the baseline does not hold;
//   - a finding beyond what the baseline holds for its key fails (the newest
//     by line when a key is partly held); in a diff-aware run so does a
//     finding the change WROTE (`unpairedAdded`: on an added line, paired with
//     no finding of the same key on the removed lines of its hunk), even when
//     the key's count holds — a swap, one finding fixed and another written;
//   - a baseline entry that occurs fewer times than held fails too, until the
//     file is rewritten (`--update`): a fixed finding must shrink the file;
//   - `--update` only shrinks or restates (a moved file's entries included,
//     and findings a rule re-keyed by renaming its message id, SUBJECT_RENAMES);
//     growing needs `--accept-new`, which prints every added key.
//
// `schema` is the subject vocabulary's version (SUBJECT_FORMAT). A baseline of
// an older schema is compared by (rule, file, suppressed) totals only, until
// `--update` rewrites it to the current keys.
import { readFileSync } from "node:fs";
import { SUBJECT_FORMAT } from "./subjects.js";

/** The version of this plugin, stamped into every baseline it writes (`writtenBy`). */
export const PLUGIN_VERSION = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;

export const SCHEMA = SUBJECT_FORMAT;
/** Schemas `parse` reads: the current one, and the ones `--update` migrates from. */
export const LEGACY_SCHEMAS = [1];
export const NOTE =
  "Stapel lint baseline (a ratchet): findings this project carried when the gate landed. New findings fail stapel-lint-ratchet; so does an entry that no longer occurs. Never edit by hand: fix the code, then shrink this file with stapel-lint-ratchet --update (growing it takes --accept-new; a CI gate --no-growth-vs <ref> refuses growth without --allow-growth).";

export const keyString = (k) => `${k.rule}\t${k.file}\t${k.subject}\t${k.suppressed ? "s" : ""}`;
/** The coarse key of a legacy comparison: (rule, file, suppressed), subject "*". */
export const coarse = (k) => ({ rule: k.rule, file: k.file, subject: "*", ...(k.suppressed ? { suppressed: true } : {}), ...(k.line !== undefined ? { line: k.line } : {}) });

const compareKeys = (a, b) =>
  a.file < b.file ? -1 : a.file > b.file ? 1 : a.rule < b.rule ? -1 : a.rule > b.rule ? 1 : a.subject < b.subject ? -1 : a.subject > b.subject ? 1 : (a.suppressed ? 1 : 0) - (b.suppressed ? 1 : 0);

/** Counted entries of `findings` ([{ rule, file, subject, suppressed?, line }]). */
export function entriesOf(findings) {
  const counts = new Map();
  for (const f of findings) {
    const k = keyString(f);
    const entry = counts.get(k) ?? { rule: f.rule, file: f.file, subject: f.subject, ...(f.suppressed ? { suppressed: true } : {}), count: 0 };
    entry.count += 1;
    counts.set(k, entry);
  }
  return [...counts.values()];
}

/**
 * Message-id renames: a rule release that re-keys existing findings (same
 * file, same subject value, another message id). Append-only; `since` is the
 * @stapel/eslint-plugin version that renamed. A baseline entry `<from>:<value>`
 * that no longer occurs, next to as many new `<to>:<value>` findings of the
 * same rule, file and bucket, is the same finding restated: a plain check
 * holds it (and says to run --update once), --update rewrites it without
 * --accept-new, and the no-growth gate does not count it as growth.
 *
 * The window is bounded twice. In time: a baseline records how many entries
 * of this table its writer knew (`renamesApplied`, next to `writtenBy`, the
 * plugin version; absent = older than every rename), and only the renames
 * after that position apply to it (openRenames) — the first --update after
 * the upgrade closes the window. In space: a finding on a line the change
 * added (diff-aware runs) is never a rename, since a rename changes no line.
 * The position, not the version number, is the bound: between a merge and
 * the release train the package version still names the previous release.
 */
export const SUBJECT_RENAMES = [
  // A local handler that only forwards a non-counting parameter (or a member of
  // an object prop) was rawHandler; it is forwardedRaw since 0.22.0.
  { since: "0.22.0", rule: "stapel/interaction-through-seam", from: "rawHandler", to: "forwardedRaw" },
];

/**
 * Pairs shrunk entries with grown ones a rename in `aliases` restates (same
 * rule, file and bucket; subject `<from>:<value>` → `<to>:<value>`), as many
 * as both counts hold. → { renames: [{ rule, file, from, to, suppressed?, count, since }], grown, shrunk } (what is left).
 */
export function pairRenames(grown, shrunk, aliases = SUBJECT_RENAMES, ineligible = new Map()) {
  // A grown count the change wrote on an added line (diff-aware) never pairs.
  const locked = new Map(ineligible);
  const g = grown.map((e) => {
    const k = keyString(e);
    const lock = Math.min(e.count, locked.get(k) ?? 0);
    if (lock > 0) locked.set(k, (locked.get(k) ?? 0) - lock);
    return { ...e, lock };
  });
  const s = shrunk.map((e) => ({ ...e }));
  const renames = [];
  for (const old of s) {
    for (const a of aliases) {
      if (old.count === 0) break;
      if (old.rule !== a.rule || !old.subject.startsWith(`${a.from}:`)) continue;
      const subject = `${a.to}:${old.subject.slice(a.from.length + 1)}`;
      const to = g.find((e) => e.count - e.lock > 0 && e.rule === old.rule && e.file === old.file && Boolean(e.suppressed) === Boolean(old.suppressed) && e.subject === subject);
      if (!to) continue;
      const count = Math.min(old.count, to.count - to.lock);
      renames.push({ rule: old.rule, file: old.file, from: old.subject, to: subject, ...(old.suppressed ? { suppressed: true } : {}), count, since: a.since });
      old.count -= count;
      to.count -= count;
    }
  }
  const strip = (e) => {
    const out = { ...e };
    delete out.lock;
    return out;
  };
  return { renames, grown: g.filter((e) => e.count > 0).map(strip), shrunk: s.filter((e) => e.count > 0) };
}

/** The renames still open for a baseline whose writer knew the first `renamesApplied` of them. */
export const openRenames = (renamesApplied = 0) => SUBJECT_RENAMES.slice(renamesApplied);

/** Map(keyString → entry) of counted entries, merging equal keys. */
export function entryMap(entries) {
  const out = new Map();
  for (const e of entries) {
    const k = keyString(e);
    const held = out.get(k);
    if (held) held.count += e.count;
    else out.set(k, { ...e });
  }
  return out;
}

/** Baseline text: the counted `findings` plus the `kept` entries (outside this run's scope), sorted and stable. */
export function render(findings, kept = []) {
  const entries = [...entryMap([...entriesOf(findings), ...kept]).values()].sort(compareKeys);
  return (
    JSON.stringify(
      { schema: SCHEMA, note: NOTE, writtenBy: `@stapel/eslint-plugin@${PLUGIN_VERSION}`, renamesApplied: SUBJECT_RENAMES.length, findings: entries },
      null,
      2
    ) + "\n"
  );
}

/**
 * Parses baseline text → { schema, entries: Map(keyString → { rule, file, subject, suppressed?, count }),
 * writtenBy (string | null), renamesApplied (0 when absent: older than every rename) }.
 * Throws on a malformed file or an unknown schema.
 */
export function parse(text, path = "lint-baseline.json") {
  const data = JSON.parse(text);
  if ((data.schema !== SCHEMA && !LEGACY_SCHEMAS.includes(data.schema)) || !Array.isArray(data.findings))
    throw new Error(`${path}: not a stapel lint baseline (schema ${[...LEGACY_SCHEMAS, SCHEMA].join(" or ")}, findings[])`);
  if (data.renamesApplied !== undefined && (!Number.isInteger(data.renamesApplied) || data.renamesApplied < 0))
    throw new Error(`${path}: malformed renamesApplied ${JSON.stringify(data.renamesApplied)}`);
  const entries = new Map();
  for (const e of data.findings) {
    if (
      typeof e.rule !== "string" ||
      typeof e.file !== "string" ||
      typeof e.subject !== "string" ||
      !Number.isInteger(e.count) ||
      e.count < 1 ||
      (e.suppressed !== undefined && e.suppressed !== true)
    )
      throw new Error(`${path}: malformed entry ${JSON.stringify(e)}`);
    const k = keyString(e);
    if (entries.has(k)) throw new Error(`${path}: duplicate entry ${JSON.stringify(e)}`);
    entries.set(k, e);
  }
  return { schema: data.schema, entries, writtenBy: typeof data.writtenBy === "string" ? data.writtenBy : null, renamesApplied: data.renamesApplied ?? 0 };
}

/** A legacy baseline's entries folded onto coarse keys. */
export function coarseEntries(entries) {
  return entryMap([...entries.values()].map((e) => ({ ...coarse(e), count: e.count })));
}

/**
 * → { fresh: finding[], stale: [{ ...key, count }] }.
 * `added(finding)` → true when the change wrote the finding (unpairedAdded):
 * such a finding is new whatever its key holds; the held count covers the
 * others (oldest first).
 */
export function compare(findings, baseline, added = () => false) {
  const byKey = new Map();
  for (const f of findings) {
    const k = keyString(f);
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(f);
  }
  const fresh = [];
  for (const [k, list] of byKey) {
    const held = baseline.get(k)?.count ?? 0;
    const onAdded = list.filter((f) => added(f));
    const others = list.filter((f) => !added(f)).sort((a, b) => a.line - b.line);
    fresh.push(...onAdded, ...others.slice(held));
  }
  fresh.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line));
  const stale = [];
  for (const [k, entry] of baseline) {
    const now = byKey.get(k)?.length ?? 0;
    if (now < entry.count) stale.push({ ...entry, count: entry.count - now });
  }
  stale.sort(compareKeys);
  return { fresh, stale };
}

/**
 * Pairs grown entries with shrunk ones of the same (rule, subject, suppressed)
 * under another path — a moved or renamed file. `renames` (Map old → new path,
 * from git) is preferred and matches any count; without it a pair needs the
 * same count and a single candidate (the same base name first).
 * → { moves: [{ from, to, rule, subject, suppressed?, count }], grown, shrunk } (what is left).
 */
export function pairMoves(grown, shrunk, renames = new Map()) {
  const g = grown.map((e) => ({ ...e }));
  const s = shrunk.map((e) => ({ ...e }));
  const moves = [];
  const same = (a, b) => a.rule === b.rule && a.subject === b.subject && Boolean(a.suppressed) === Boolean(b.suppressed) && a.file !== b.file;
  const move = (from, to, count) => {
    moves.push({ from: from.file, to: to.file, rule: from.rule, subject: from.subject, ...(from.suppressed ? { suppressed: true } : {}), count });
    from.count -= count;
    to.count -= count;
  };
  for (const old of s) {
    const target = renames.get(old.file);
    if (!target) continue;
    const to = g.find((e) => e.count > 0 && same(old, e) && e.file === target);
    if (to) move(old, to, Math.min(old.count, to.count));
  }
  const base = (p) => p.slice(p.lastIndexOf("/") + 1);
  for (const old of s) {
    if (old.count === 0) continue;
    const candidates = g.filter((e) => e.count === old.count && same(old, e));
    const byName = candidates.filter((e) => base(e.file) === base(old.file));
    const pick = byName.length === 1 ? byName[0] : candidates.length === 1 ? candidates[0] : null;
    if (pick) move(old, pick, old.count);
  }
  return { moves, grown: g.filter((e) => e.count > 0), shrunk: s.filter((e) => e.count > 0) };
}

/**
 * Growth of `now` (Map of entries) over `was` (Map of entries, same schema);
 * `aliases`: the renames open for `was`; `ineligible`: Map(keyString → count)
 * of grown counts the change wrote on added lines, which never pair as a rename:
 * → { total: { now, was }, rules: [{ rule, now, was }] that grew, keys: entries that grew (net of renames and moves), moves, renames }.
 */
export function growth(now, was, renames = new Map(), { aliases = SUBJECT_RENAMES, ineligible = new Map() } = {}) {
  const sum = (m) => [...m.values()].reduce((n, e) => n + e.count, 0);
  const rules = perRule([...now.values()].flatMap((e) => Array.from({ length: e.count }, () => e)), was).filter((r) => r.now > r.was);
  const grown = [];
  const shrunk = [];
  for (const [k, e] of now) {
    const held = was.get(k)?.count ?? 0;
    if (e.count > held) grown.push({ ...e, count: e.count - held });
  }
  for (const [k, e] of was) {
    const have = now.get(k)?.count ?? 0;
    if (have < e.count) shrunk.push({ ...e, count: e.count - have });
  }
  const restated = pairRenames(grown, shrunk, aliases, ineligible);
  const paired = pairMoves(restated.grown, restated.shrunk, renames);
  return { total: { now: sum(now), was: sum(was) }, rules, keys: paired.grown.sort(compareKeys), moves: paired.moves, renames: restated.renames };
}

/** The bucket a finding or an entry is printed under: the rule, or "<rule> (suppressed)". */
export const bucketOf = (k) => (k.suppressed ? `${k.rule} (suppressed)` : k.rule);

/** Per bucket: { rule, now, was }. */
export function perRule(findings, baseline) {
  const rows = new Map();
  const row = (rule) => rows.get(rule) ?? rows.set(rule, { rule, now: 0, was: 0 }).get(rule);
  for (const f of findings) row(bucketOf(f)).now += 1;
  for (const e of baseline.values()) row(bucketOf(e)).was += e.count;
  return [...rows.values()].sort((a, b) => (a.rule < b.rule ? -1 : 1));
}

/** True when `file` (baseline-relative) lies under one of `roots` (baseline-relative; "" is everything). */
export function inScope(file, roots) {
  return roots.some((r) => r === "" || file === r || file.startsWith(`${r}/`));
}

/**
 * Parses `git diff -U0 -M` output → Map(new path → { from: old path | null, hunks:
 * [{ removed: [{ line, text }], added: [{ line, text }] }] }), old line numbers
 * on the removed side, new ones on the added side, text trimmed.
 */
export function parseHunks(diff) {
  const out = new Map();
  let entry = null;
  let header = false;
  let from = null;
  let hunk = null;
  let oldNext = 0;
  let newNext = 0;
  const unquote = (name) => name.replace(/^"(.*)"$/, "$1");
  for (const raw of diff.split("\n")) {
    if (raw.startsWith("diff --git ")) {
      header = true;
      entry = null;
      from = null;
    } else if (header && raw.startsWith("--- ")) {
      const name = unquote(raw.slice(4));
      from = name === "/dev/null" ? null : name.replace(/^a\//, "");
    } else if (header && raw.startsWith("+++ ")) {
      const name = unquote(raw.slice(4));
      if (name !== "/dev/null") {
        entry = { from, hunks: [] };
        out.set(name.replace(/^b\//, ""), entry);
      }
    } else if (raw.startsWith("@@")) {
      header = false;
      const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw);
      if (m && entry) {
        oldNext = Number(m[1]);
        newNext = Number(m[2]);
        hunk = { removed: [], added: [] };
        entry.hunks.push(hunk);
      } else hunk = null;
    } else if (header || !hunk) {
      // index / mode / rename lines of a file header; a deleted file's hunks
    } else if (raw.startsWith("+")) {
      hunk.added.push({ line: newNext++, text: raw.slice(1).trim() });
    } else if (raw.startsWith("-")) {
      hunk.removed.push({ line: oldNext++, text: raw.slice(1).trim() });
    }
  }
  return out;
}

const pairKey = (f) => `${f.rule}\t${f.subject}\t${f.suppressed ? "s" : ""}`;

/**
 * The findings the change WROTE: of `target` (the file's findings now), those on
 * an added line that no finding of `base` (the file before the change) on a
 * removed line of the same hunk pairs with by key — a touched, re-wrapped or
 * renamed line keeps its findings, a line that brings a new element does not.
 * Left over after the hunks, an added finding still pairs with a removed one of
 * the same key whose ANCHOR is the same — the whole reported element (its JSX
 * opening element, else the node), whitespace-collapsed (lib/subjects.js): the
 * element itself moved elsewhere in the file. One equal line is not enough: a
 * new element may reuse a fixed one's attribute line. → Set of `target` findings.
 */
export function unpairedAdded(target, base, fileDiff) {
  const leftAdded = [];
  const leftRemoved = [];
  for (const h of fileDiff.hunks) {
    const addedText = new Map(h.added.map((a) => [a.line, a.text]));
    const removedText = new Map(h.removed.map((r) => [r.line, r.text]));
    const removed = base.filter((f) => removedText.has(f.line)).map((f) => ({ f, text: removedText.get(f.line) }));
    for (const f of target.filter((t) => addedText.has(t.line)).sort((a, b) => a.line - b.line)) {
      const i = removed.findIndex((r) => pairKey(r.f) === pairKey(f));
      if (i >= 0) removed.splice(i, 1);
      else leftAdded.push({ f, text: addedText.get(f.line) });
    }
    leftRemoved.push(...removed);
  }
  const out = new Set();
  for (const a of leftAdded) {
    const i = leftRemoved.findIndex((r) => pairKey(r.f) === pairKey(a.f) && typeof a.f.anchor === "string" && r.f.anchor === a.f.anchor);
    if (i >= 0) leftRemoved.splice(i, 1);
    else out.add(a.f);
  }
  return out;
}

/** Parses `git diff --name-status -z` output → [{ status, path, from? }] (from: the old path of a rename/copy). */
export function nameStatus(z) {
  const parts = z.split("\0").filter((p) => p !== "");
  const out = [];
  for (let i = 0; i < parts.length; ) {
    const status = parts[i++];
    if (status.startsWith("R") || status.startsWith("C")) {
      const from = parts[i++];
      const path = parts[i++];
      out.push({ status: status[0], from, path });
    } else out.push({ status: status[0], path: parts[i++] });
  }
  return out;
}
