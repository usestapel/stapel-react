// What a finding is ABOUT, for the lint ratchet (bin/stapel-lint-ratchet.js),
// taken from the rule's report data — never from the message wording, so
// rephrasing a message does not reshuffle every consumer's baseline.
//
// The ratchet arms a process-wide collector before it runs ESLint in the same
// process. Every rule of this plugin is wrapped (index.js) so that, while the
// collector is armed, each report also records its subject under
// (file, rule, line, column, messageId) — the coordinates ESLint puts on the
// message. Unarmed (a plain `eslint` run, an editor), the wrapper is a no-op.
//
// Subject (format 2, SUBJECT_FORMAT): `<messageId>:<value>`, where value is
// taken from `meta.subject` — a data key, a list of data keys joined with `|`,
// or a map messageId → either — or else the first string data value;
// `<messageId>` alone when the report has no data. A subject names WHAT the
// finding is about (the element and its handler, the literal, the colour), never
// where it is, so it is stable under line shifts. Values are whitespace-
// normalised; a value longer than SUBJECT_MAX keeps its head and a hash of the
// whole, so two long texts that share a prefix are two keys.
import { createHash } from "node:crypto";
import { normalizedFilename } from "./jsx.js";

/** The subject vocabulary's version; the baseline's `schema` follows it (lib/ratchet.js). */
export const SUBJECT_FORMAT = 2;
const SUBJECT_MAX = 60;

const SINK = Symbol.for("stapel.lint.collector");

/** Arms (and returns) a fresh collector for one ratchet run. */
export function armCollector() {
  const c = { subjects: new Map(), e2eFiles: new Set(), inert: new Map(), notices: new Map() };
  globalThis[SINK] = c;
  return c;
}

/** The armed collector, or null. */
export function collector() {
  return globalThis[SINK] ?? null;
}

export function disarmCollector() {
  globalThis[SINK] = null;
}

/** The e2e rules note every file their scope matched (a gate must see its subject). */
export function noteE2eFile(context) {
  const c = collector();
  if (c) c.e2eFiles.add(normalizedFilename(context));
}

/**
 * A rule that needs project data to mean anything (an events catalog, a token
 * manifest, …) and found none says so: the ratchet prints it once per rule
 * instead of letting an armed rule check nothing in silence.
 */
export function noteInert(context, rule, reason) {
  const c = collector();
  if (c && !c.inert.has(rule)) c.inert.set(rule, reason);
}

/**
 * A fact about the run that is not a finding (never fails it), printed once
 * by the ratchet: `key` dedupes; `count` adds up across files and `text(n)`
 * renders the total. Unarmed it is a no-op, like noteInert.
 */
export function noteOnce(key, text, count = 1) {
  const c = collector();
  if (!c) return;
  const held = c.notices.get(key);
  if (held) held.count += count;
  else c.notices.set(key, { count, text });
}

export const subjectKey = (file, rule, line, column, messageId) => `${file}\0${rule}\0${line}:${column}\0${messageId ?? ""}`;

/** A subject value: whitespace collapsed; past SUBJECT_MAX its head, `…#` and 8 hex of the whole. */
export function clean(v) {
  const s = String(v).replace(/\s+/g, " ").trim();
  if (s.length <= SUBJECT_MAX) return s;
  const hash = createHash("sha256").update(s).digest("hex").slice(0, 8);
  return `${s.slice(0, SUBJECT_MAX - 12)}…#${hash}`;
}

/** The subject of one report, from its data and the rule's `meta.subject`. */
export function subjectOf(meta, messageId, data) {
  const id = messageId ?? "message";
  if (!data || typeof data !== "object") return id;
  const pick = meta?.subject;
  const keys =
    typeof pick === "string" || Array.isArray(pick) ? pick : pick && typeof pick === "object" && !Array.isArray(pick) ? pick[id] : undefined;
  if (keys !== undefined) {
    const parts = (Array.isArray(keys) ? keys : [keys]).filter((k) => data[k] != null && String(data[k]) !== "").map((k) => clean(data[k]));
    if (parts.length > 0) return `${id}:${parts.join("|")}`;
  }
  for (const v of Object.values(data)) {
    if (typeof v === "string" || typeof v === "number") return `${id}:${clean(v)}`;
  }
  return id;
}

/**
 * The source text of what a finding is anchored to — the JSX opening element
 * around the reported node, else the node itself — whitespace-collapsed, or
 * null for a report by location only. The ratchet pairs a finding across
 * hunks only when this whole text is unchanged: the element itself moved.
 */
function anchorOf(context, node) {
  if (!node || !node.range) return null;
  let anchor = node;
  for (let p = node; p; p = p.parent) {
    if (p.type === "JSXOpeningElement") {
      anchor = p;
      break;
    }
    if (p.type === "JSXElement" || p.type === "JSXFragment" || p.type.endsWith("Statement") || p.type === "Program") break;
  }
  try {
    return context.sourceCode.getText(anchor).replace(/\s+/g, " ").trim();
  } catch {
    return null;
  }
}

function startOf(descriptor) {
  const loc = descriptor.loc ?? descriptor.node?.loc;
  if (!loc) return null;
  const start = loc.start ?? loc;
  if (typeof start.line !== "number" || typeof start.column !== "number") return null;
  return { line: start.line, column: start.column + 1 };
}

/** `rule` with its reports recorded into the armed collector under `name`. */
export function withSubjects(name, rule) {
  return {
    ...rule,
    create(context) {
      const c = collector();
      if (!c) return rule.create(context);
      const file = normalizedFilename(context);
      const report = (descriptor, ...rest) => {
        if (descriptor && typeof descriptor === "object" && !Array.isArray(descriptor)) {
          const at = startOf(descriptor);
          if (at) {
            const k = subjectKey(file, name, at.line, at.column, descriptor.messageId);
            const list = c.subjects.get(k) ?? [];
            list.push({ subject: subjectOf(rule.meta, descriptor.messageId, descriptor.data), anchor: anchorOf(context, descriptor.node) });
            c.subjects.set(k, list);
          }
        }
        return context.report(descriptor, ...rest);
      };
      return rule.create(Object.create(context, { report: { value: report } }));
    },
  };
}
