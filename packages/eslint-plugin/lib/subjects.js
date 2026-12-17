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
// Subject: `<messageId>:<value>`, where value is `data[meta.subject]` (a data
// key, or a map messageId → data key) or else the first string data value;
// `<messageId>` alone when the report has no data.
import { normalizedFilename } from "./jsx.js";

const SINK = Symbol.for("stapel.lint.collector");

/** Arms (and returns) a fresh collector for one ratchet run. */
export function armCollector() {
  const c = { subjects: new Map(), e2eFiles: new Set() };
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

export const subjectKey = (file, rule, line, column, messageId) => `${file}\0${rule}\0${line}:${column}\0${messageId ?? ""}`;

const clean = (v) => String(v).replace(/\s+/g, " ").trim().slice(0, 60);

/** The subject of one report, from its data and the rule's `meta.subject`. */
export function subjectOf(meta, messageId, data) {
  const id = messageId ?? "message";
  if (!data || typeof data !== "object") return id;
  const pick = meta?.subject;
  const key = typeof pick === "string" ? pick : pick && typeof pick === "object" ? pick[id] : undefined;
  if (key !== undefined && data[key] != null) return `${id}:${clean(data[key])}`;
  for (const v of Object.values(data)) {
    if (typeof v === "string" || typeof v === "number") return `${id}:${clean(v)}`;
  }
  return id;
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
            list.push(subjectOf(rule.meta, descriptor.messageId, descriptor.data));
            c.subjects.set(k, list);
          }
        }
        return context.report(descriptor, ...rest);
      };
      return rule.create(Object.create(context, { report: { value: report } }));
    },
  };
}
