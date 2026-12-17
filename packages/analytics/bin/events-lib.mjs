// The static extractor behind `stapel-events` (this package's bin) and the
// monorepo's gen-events.mjs. Two sources feed a registry, both STATIC — no
// app code runs:
//
//   1. defineEvent() / defineMark() call sites → declarations with literal
//      name / description / per-prop meta and `kind: "event" | "mark"`,
//      read from the TypeScript AST. A declaration the AST cannot read is a
//      problem, never silently skipped by `stapel-events`.
//   2. flows.json (monorepo pairs only)        → the auto-instrumented
//      `flow.<id>.<step>` funnels a pair's machines emit with a `phase` prop.
//
// Everything is deterministic and byte-stable for the drift gates.
import ts from "typescript";

/** FlowStepPhase in @stapel/core — the closed set a funnel step reports. */
export const FLOW_PHASES = ["started", "completed", "failed"];

// ── declaration extraction (TypeScript AST) ────────────────────────────────

/** The id pattern of `prop.id` (mirrors ID_PATTERN in src/defineEvent.ts). */
export const ID_PATTERN = "^[A-Za-z0-9_-]{1,64}$";

const DECLARERS = { defineEvent: "event", defineMark: "mark" };

/** Strip `( … )`, `… as const`, `… satisfies T`, `<T>…` and `…!` around an expression. */
export function unwrap(node) {
  let current = node;
  for (;;) {
    if (!current) return current;
    if (
      ts.isParenthesizedExpression(current) ||
      ts.isAsExpression(current) ||
      ts.isTypeAssertionExpression(current) ||
      ts.isNonNullExpression(current) ||
      (ts.isSatisfiesExpression && ts.isSatisfiesExpression(current))
    ) {
      current = current.expression;
    } else {
      return current;
    }
  }
}

function literalText(node) {
  const n = unwrap(node);
  return n && ts.isStringLiteralLike(n) ? n.text : null;
}

function propName(p) {
  return p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) ? p.name.text : null;
}

/** Find an object-literal property's initializer node (unwrapped), else null. */
function propInitializer(objLiteral, key) {
  for (const p of objLiteral.properties) {
    if (ts.isPropertyAssignment(p) && propName(p) === key) return unwrap(p.initializer);
  }
  return null;
}

/** Read an object literal's string-valued property, else null. */
function stringProp(objLiteral, key) {
  return literalText(propInitializer(objLiteral, key));
}

/** `prop.<builder>` or `<ns>.prop.<builder>`: the builder name, else null. */
function builderOf(callee) {
  if (!ts.isPropertyAccessExpression(callee)) return null;
  const target = callee.expression;
  const isProp =
    (ts.isIdentifier(target) && target.text === "prop") ||
    (ts.isPropertyAccessExpression(target) && target.name.text === "prop");
  return isProp ? callee.name.text : null;
}

/** Parse a literal `prop.<builder>(...)` call into a PropSpec projection, else null. */
function parsePropSpec(node) {
  const callExpr = unwrap(node);
  if (!callExpr || !ts.isCallExpression(callExpr)) return null;
  const builder = builderOf(callExpr.expression);
  const args = callExpr.arguments;
  if (builder === "optional") {
    // prop.optional(prop.<type>(…)): the inner spec, marked optional (absent = required).
    const inner = args.length === 1 ? parsePropSpec(args[0]) : null;
    return inner === null || inner.optional ? null : { ...inner, optional: true };
  }
  if (builder === "oneOf") {
    const optionsNode = unwrap(args[0]);
    const description = literalText(args[1]);
    if (!optionsNode || !ts.isArrayLiteralExpression(optionsNode) || description === null) return null;
    const options = optionsNode.elements.map(literalText);
    if (options.some((o) => o === null)) return null;
    return { type: "string", description, options };
  }
  const description = literalText(args[0]);
  if (description === null) return null;
  if (builder === "id") return { type: "string", description, pattern: ID_PATTERN };
  if (builder === "string" || builder === "number" || builder === "boolean") {
    return { type: builder, description };
  }
  return null;
}

/** Parse a literal `props: { ... }` object into name → PropSpec, or null when not literal. */
function parseProps(propsNode) {
  const out = {};
  if (!propsNode) return out;
  if (!ts.isObjectLiteralExpression(propsNode)) return null;
  for (const p of propsNode.properties) {
    const key = ts.isPropertyAssignment(p) ? propName(p) : null;
    const spec = key === null ? null : parsePropSpec(p.initializer);
    if (spec === null) return null;
    out[key] = spec;
  }
  return out;
}

/** Local name → kind ("event" | "mark") of every declarer binding; the bare names count too. */
export function declarerBindings(sf) {
  const local = new Map(Object.entries(DECLARERS));
  for (const statement of sf.statements) {
    if (!ts.isImportDeclaration(statement) || !statement.importClause) continue;
    const bindings = statement.importClause.namedBindings;
    if (bindings && ts.isNamedImports(bindings)) {
      for (const el of bindings.elements) {
        const imported = (el.propertyName ?? el.name).text;
        if (Object.hasOwn(DECLARERS, imported)) local.set(el.name.text, DECLARERS[imported]);
      }
    }
  }
  return local;
}

/** The kind of a declarer call (`de(…)`, `ns.defineMark(…)`), else null. */
export function declarerCallKind(node, local) {
  if (!ts.isCallExpression(node)) return null;
  const callee = node.expression;
  if (ts.isIdentifier(callee) && local.has(callee.text)) return local.get(callee.text);
  if (ts.isPropertyAccessExpression(callee) && Object.hasOwn(DECLARERS, callee.name.text)) {
    return DECLARERS[callee.name.text];
  }
  return null;
}

export function scriptKindOf(fileName) {
  if (/\.tsx$/.test(fileName)) return ts.ScriptKind.TSX;
  if (/\.jsx$/.test(fileName)) return ts.ScriptKind.JSX;
  if (/\.[cm]?js$/.test(fileName)) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

/** Positions where a declarer's name is not a use: its own import/export, a type query. */
function isNeutralReference(node) {
  const parent = node.parent;
  return (
    ts.isImportSpecifier(parent) ||
    ts.isImportClause(parent) ||
    ts.isExportSpecifier(parent) ||
    ts.isTypeQueryNode(parent) ||
    ts.isQualifiedName(parent) ||
    ((ts.isFunctionDeclaration(parent) || ts.isVariableDeclaration(parent)) && parent.name === node) ||
    (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
    (ts.isPropertyAssignment(parent) && parent.name === node)
  );
}

const CANONICAL = { event: "defineEvent", mark: "defineMark" };

/**
 * A declarer exported under another name (`export { defineEvent as de } from
 * "@stapel/analytics"`, `export { de }` of an imported alias): the files that
 * import it from that barrel would call an unknown name, and their
 * declarations would be silently missed. Under its own name a re-export is
 * resolved like the package's export. Returns the problem, else null.
 */
function renamedReExport(specifier, local) {
  const declaration = specifier.parent?.parent;
  if (specifier.isTypeOnly || (declaration && ts.isExportDeclaration(declaration) && declaration.isTypeOnly)) {
    return null;
  }
  const referenced = (specifier.propertyName ?? specifier.name).text;
  const fromModule = declaration && ts.isExportDeclaration(declaration) && declaration.moduleSpecifier;
  const kind = fromModule ? (Object.hasOwn(DECLARERS, referenced) ? DECLARERS[referenced] : undefined) : local.get(referenced);
  if (kind === undefined) return null;
  const exported = specifier.name.text;
  const canonical = CANONICAL[kind];
  if (exported === canonical) return null;
  return (
    `${canonical} re-exported as ${exported}: declarations made through the new name are invisible to ` +
    `stapel-events; re-export it as ${canonical} or import it from @stapel/analytics`
  );
}

/**
 * Extract every `defineEvent({ ... })` and `defineMark({ ... })` declaration
 * from one source file (.ts, .tsx, .js, .jsx, .mjs, .cjs), and every place the
 * extractor cannot read statically. Declarers are resolved from import
 * bindings: an alias (`import { defineEvent as de }`), a namespace
 * (`ns.defineEvent(...)`) and the bare names all count. A declarer used any
 * other way than a direct call (assigned, passed, wrapped, re-exported under
 * another name) is a problem, because the declarations behind it would be
 * invisible.
 *
 * Returns `{ declarations, problems }`: declarations are
 * `{ name, description, props, kind: "event" | "mark", flow?, source:{file,line} }`
 * sorted by name; problems are `{ file, line, message }`.
 */
export { ts };

export function extractDeclarations(sourceText, fileName) {
  const sf = ts.createSourceFile(
    fileName,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    scriptKindOf(fileName)
  );
  const declarations = [];
  const problems = [];
  const lineOf = (node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;

  const local = declarerBindings(sf);

  const declare = (node, kind, callee) => {
    const line = lineOf(node);
    const fail = (message) => problems.push({ file: fileName, line, message: `${callee}: ${message}` });
    const arg = unwrap(node.arguments[0]);
    if (node.arguments.length !== 1 || !arg || !ts.isObjectLiteralExpression(arg)) {
      fail("the argument must be one object literal");
      return;
    }
    if (arg.properties.some((p) => !ts.isPropertyAssignment(p))) {
      fail("spread, shorthand and method members are not literal");
      return;
    }
    const name = stringProp(arg, "name");
    const description = stringProp(arg, "description");
    const flowNode = propInitializer(arg, "flow");
    const flow = stringProp(arg, "flow");
    const propsNode = propInitializer(arg, "props");
    if (name === null) return fail("`name` must be a string literal");
    if (description === null) return fail(`"${name}": \`description\` must be a string literal`);
    if (flowNode !== null && flow === null) return fail(`"${name}": \`flow\` must be a string literal`);
    if (kind === "mark" && propsNode !== null) return fail(`"${name}": a mark declares no props`);
    const props = parseProps(propsNode);
    if (props === null) {
      return fail(`"${name}": \`props\` must be an object literal of prop.<type>("literal description")`);
    }
    if (Object.hasOwn(props, "kind")) return fail(`"${name}": the prop name "kind" is reserved`);
    declarations.push({
      name,
      description,
      props,
      kind,
      ...(flow !== null ? { flow } : {}),
      source: { file: fileName, line },
    });
  };

  const visit = (node) => {
    if (ts.isExportSpecifier(node)) {
      const problem = renamedReExport(node, local);
      if (problem !== null) problems.push({ file: fileName, line: lineOf(node), message: problem });
    }
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (ts.isIdentifier(callee) && local.has(callee.text)) {
        declare(node, local.get(callee.text), callee.text);
      } else if (ts.isPropertyAccessExpression(callee) && Object.hasOwn(DECLARERS, callee.name.text)) {
        declare(node, DECLARERS[callee.name.text], callee.getText(sf));
      }
    } else if (ts.isIdentifier(node) && local.has(node.text) && !isNeutralReference(node)) {
      const parent = node.parent;
      if (!(ts.isCallExpression(parent) && parent.expression === node)) {
        problems.push({
          file: fileName,
          line: lineOf(node),
          message: `${node.text}: a declarer must be called directly; aliasing, passing or wrapping it hides declarations`,
        });
      }
    } else if (
      ts.isPropertyAccessExpression(node) &&
      Object.hasOwn(DECLARERS, node.name.text) &&
      !(ts.isCallExpression(node.parent) && node.parent.expression === node)
    ) {
      problems.push({
        file: fileName,
        line: lineOf(node),
        message: `${node.getText(sf)}: a declarer must be called directly; aliasing, passing or wrapping it hides declarations`,
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  declarations.sort((a, b) => a.name.localeCompare(b.name));
  return { declarations, problems };
}

/**
 * The declarations of one source file (events and marks), sorted by name; a
 * declaration that is not statically readable is skipped (see
 * {@link extractDeclarations} for the problems).
 */
export function extractDefinedEvents(sourceText, fileName) {
  return extractDeclarations(sourceText, fileName).declarations;
}

/** The grammar of event and mark names (interaction canon §2.1). */
export const NAME_RE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2,5}$/;

/**
 * Name problems across all declarations of an app: grammar, a name declared
 * twice, a mark and an event sharing a name.
 */
export function nameProblems(declarations) {
  const problems = [];
  const seen = new Map();
  for (const d of declarations) {
    const at = { file: d.source.file, line: d.source.line };
    if (!NAME_RE.test(d.name)) {
      problems.push({ ...at, message: `"${d.name}" does not match ${NAME_RE.source}` });
    }
    const first = seen.get(d.name);
    if (first !== undefined) {
      problems.push({
        ...at,
        message: `"${d.name}" is already declared at ${first.source.file}:${first.source.line}`,
      });
    } else {
      seen.set(d.name, d);
    }
  }
  return problems;
}

/** Version of the app projection's schema. */
export const APP_EVENTS_SCHEMA = 1;

/**
 * The app projection `stapel-events` writes, the schema stapel-tools and
 * stapel-kmp share: `{ schema: 1, events: [{ name, description, props, kind, flow?, file }] }`
 * sorted by name. `file` is the declaring file relative to the projection's
 * own directory, so the output does not depend on the working directory; no
 * line numbers, so moving a declaration inside its file changes nothing.
 */
export function appEventsJson(declarations) {
  const events = [...declarations]
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .map((d) => ({
      name: d.name,
      description: d.description,
      props: d.props,
      kind: d.kind,
      ...(d.flow !== undefined ? { flow: d.flow } : {}),
      file: d.source.file,
    }));
  return { schema: APP_EVENTS_SCHEMA, events };
}

// ── flow funnel projection (flows.json) ─────────────────────────────────────

/**
 * Project flows.json into the auto-instrumented funnel catalog: one entry per
 * flow, documenting the `flow.<id>.<step>` family, its `phase` prop, and the
 * flow's documented steps. The precise machine step NAMES (idle/requesting/…)
 * are a machine-internal detail; the canonical, drift-gated projection is at
 * flow granularity (report-time enrichment is a G5 concern).
 */
export function flowFunnels(flows) {
  return flows
    .map((f) => ({
      flow: f.id,
      event: `flow.${f.id}.<step>`,
      titleKey: f.titleKey,
      descriptionKey: f.descriptionKey,
      props: {
        phase: {
          type: "string",
          description: "Transition phase of the funnel step",
          options: FLOW_PHASES,
        },
      },
      steps: (f.steps ?? []).map((s) => ({
        order: s.order,
        kind: s.kind,
        noteKey: s.noteKey,
      })),
      source: "flows.json",
    }))
    .sort((a, b) => a.flow.localeCompare(b.flow));
}

// ── assembly + projections ──────────────────────────────────────────────────

export function buildEventsJson({ pkg, defined, funnels }) {
  return {
    $generated:
      "by scripts/gen-events.mjs — do not edit; drift-gated (pnpm gen:events:check)",
    package: pkg.name,
    version: pkg.version,
    defined,
    flows: funnels,
  };
}

/** Compact `events` section for a pair's manifest.json. */
export function manifestEvents(eventsJson) {
  return {
    defined: eventsJson.defined.map((e) => ({
      name: e.name,
      description: e.description,
      props: Object.fromEntries(
        Object.entries(e.props).map(([k, s]) => [
          k,
          s.options ? `${s.type}(${s.options.join("|")})` : s.type,
        ])
      ),
      kind: e.kind ?? "event",
      ...(e.flow ? { flow: e.flow } : {}),
    })),
    flows: eventsJson.flows.map((f) => ({
      flow: f.flow,
      event: f.event,
      steps: f.steps.length,
    })),
  };
}

/** llms.txt lines for the events surface (canonical defineEvent + tracked). */
export function renderLlmsEvents(eventsJson) {
  const L = [];
  L.push("## Analytics events (typed; defineEvent → events.json, drift-gated)");
  if (eventsJson.defined.length > 0) {
    for (const e of eventsJson.defined) {
      const props = Object.keys(e.props).join(", ");
      const mark = e.kind === "mark" ? " (mark)" : "";
      L.push(`- ${e.name}${mark}: ${e.description}${props ? ` {${props}}` : ""}`);
    }
  } else {
    L.push(
      "- (no app defineEvent() in this pair — its analytic events are the"
    );
    L.push("  auto-instrumented flow funnels below)");
  }
  L.push("");
  L.push("## Flow funnels (auto-instrumented: flow.<id>.<step> {phase})");
  for (const f of eventsJson.flows) {
    L.push(`- ${f.event} — ${f.steps.length} documented step(s)`);
  }
  L.push("");
  L.push("```tsx");
  L.push("// Declared identity + the interaction seam (the one right way).");
  L.push("const planSelected = defineEvent({");
  L.push('  name: "pricing.plan.selected",');
  L.push('  description: "User picked a plan",');
  L.push('  props: { plan: prop.oneOf(["free", "pro", "team"], "Plan code") },');
  L.push("});");
  L.push("const ix = useInteraction();");
  L.push("<Button {...ix(planSelected, { onClick: startCheckout }, { key: plan, props: { plan } })} />");
  L.push("// A click that STEPS a flow machine is already instrumented: tag it with");
  L.push("// ix.flow(mark, { onClick }) instead; ix(…) on top double-counts.");
  L.push("```");
  return L;
}
