// The lint ratchet: a committed, counted baseline of findings that can only
// shrink. Same semantics as stapel-kmp's `lint-baseline.txt`
// (tools/lint/rules/.../cli/Baseline.kt):
//
//   - a key is (rule, file, subject) — never the line, so moving code changes
//     nothing; a count per key, so a second occurrence of a held finding is new;
//   - a finding beyond what the baseline holds for its key fails (the newest
//     by line when a key is partly held);
//   - a baseline entry that occurs fewer times than held fails too, until the
//     file is rewritten (`--update`): a fixed finding must shrink the file.
//
// `subject` is what the finding is about, read from the message: its first
// "quoted" or `backticked` segment cut to 40 characters (the prop name, the
// literal, the callee), else the rule's messageId.

export const SCHEMA = 1;
export const NOTE =
  "Stapel lint baseline (a ratchet): findings this project carried when the gate landed. New findings fail stapel-lint-ratchet; so does an entry that no longer occurs. Never edit by hand: fix the code, then shrink this file with stapel-lint-ratchet --update.";

const QUOTED = /"([^"]*)"|`([^`]*)`/;

/** The subject of an ESLint message. */
export function subjectOf(message) {
  const m = QUOTED.exec(message.message ?? "");
  const raw = m ? (m[1] ?? m[2]) : message.messageId ?? String(message.message ?? "").slice(0, 40);
  return raw.replace(/\s+/g, " ").trim().slice(0, 40);
}

export const keyString = (k) => `${k.rule}\t${k.file}\t${k.subject}`;

const compareKeys = (a, b) =>
  a.file < b.file ? -1 : a.file > b.file ? 1 : a.rule < b.rule ? -1 : a.rule > b.rule ? 1 : a.subject < b.subject ? -1 : a.subject > b.subject ? 1 : 0;

/** Baseline text for `findings` ([{ rule, file, subject, line }]), sorted and stable. */
export function render(findings) {
  const counts = new Map();
  for (const f of findings) {
    const k = keyString(f);
    const entry = counts.get(k) ?? { rule: f.rule, file: f.file, subject: f.subject, count: 0 };
    entry.count += 1;
    counts.set(k, entry);
  }
  const entries = [...counts.values()].sort(compareKeys);
  return JSON.stringify({ schema: SCHEMA, note: NOTE, findings: entries }, null, 2) + "\n";
}

/** Parses baseline text → Map(keyString → { rule, file, subject, count }). Throws on a malformed file. */
export function parse(text, path = "lint-baseline.json") {
  const data = JSON.parse(text);
  if (data.schema !== SCHEMA || !Array.isArray(data.findings))
    throw new Error(`${path}: not a stapel lint baseline (schema ${SCHEMA}, findings[])`);
  const out = new Map();
  for (const e of data.findings) {
    if (typeof e.rule !== "string" || typeof e.file !== "string" || typeof e.subject !== "string" || !Number.isInteger(e.count) || e.count < 1)
      throw new Error(`${path}: malformed entry ${JSON.stringify(e)}`);
    out.set(keyString(e), e);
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

/** Per rule: { rule, now, was }. */
export function perRule(findings, baseline) {
  const rows = new Map();
  const row = (rule) => rows.get(rule) ?? rows.set(rule, { rule, now: 0, was: 0 }).get(rule);
  for (const f of findings) row(f.rule).now += 1;
  for (const e of baseline.values()) row(e.rule).was += e.count;
  return [...rows.values()].sort((a, b) => (a.rule < b.rule ? -1 : 1));
}
