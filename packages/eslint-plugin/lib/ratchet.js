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
//     by line when a key is partly held);
//   - a baseline entry that occurs fewer times than held fails too, until the
//     file is rewritten (`--update`): a fixed finding must shrink the file;
//   - `--update` only shrinks or restates; growing needs `--accept-new`,
//     which prints every added key.

export const SCHEMA = 1;
export const NOTE =
  "Stapel lint baseline (a ratchet): findings this project carried when the gate landed. New findings fail stapel-lint-ratchet; so does an entry that no longer occurs. Never edit by hand: fix the code, then shrink this file with stapel-lint-ratchet --update (growing it takes --accept-new).";

export const keyString = (k) => `${k.rule}\t${k.file}\t${k.subject}\t${k.suppressed ? "s" : ""}`;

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

/** Baseline text: the counted `findings` plus the `kept` entries (outside this run's scope), sorted and stable. */
export function render(findings, kept = []) {
  const entries = [...entriesOf(findings), ...kept].sort(compareKeys);
  return JSON.stringify({ schema: SCHEMA, note: NOTE, findings: entries }, null, 2) + "\n";
}

/** Parses baseline text → Map(keyString → { rule, file, subject, suppressed?, count }). Throws on a malformed file. */
export function parse(text, path = "lint-baseline.json") {
  const data = JSON.parse(text);
  if (data.schema !== SCHEMA || !Array.isArray(data.findings))
    throw new Error(`${path}: not a stapel lint baseline (schema ${SCHEMA}, findings[])`);
  const out = new Map();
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
    if (out.has(k)) throw new Error(`${path}: duplicate entry ${JSON.stringify(e)}`);
    out.set(k, e);
  }
  return out;
}

/** → { fresh: finding[], stale: [{ ...key, count }] } */
export function compare(findings, baseline) {
  const byKey = new Map();
  for (const f of findings) {
    const k = keyString(f);
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(f);
  }
  const fresh = [];
  for (const [k, list] of byKey) {
    const held = baseline.get(k)?.count ?? 0;
    fresh.push(...list.sort((a, b) => a.line - b.line).slice(held));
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
