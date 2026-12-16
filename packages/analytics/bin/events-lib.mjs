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

// ── defineEvent extraction (TypeScript AST) ─────────────────────────────────

function literalText(node) {
  return node && ts.isStringLiteralLike(node) ? node.text : null;
}

/** Read an object literal's string-valued property, else null. */
function stringProp(objLiteral, key) {
  for (const p of objLiteral.properties) {
    if (
      ts.isPropertyAssignment(p) &&
      (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) &&
      p.name.text === key
    ) {
      return literalText(p.initializer);
    }
  }
  return null;
}

/** Find an object-literal property's initializer node (any kind), else null. */
function propInitializer(objLiteral, key) {
  for (const p of objLiteral.properties) {
    if (
      ts.isPropertyAssignment(p) &&
      (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) &&
      p.name.text === key
    ) {
      return p.initializer;
    }
  }
  return null;
}

/** Parse a `prop.<builder>(...)` call into a PropSpec projection, else null. */
function parsePropSpec(callExpr) {
  if (!ts.isCallExpression(callExpr)) return null;
  const callee = callExpr.expression;
  if (!ts.isPropertyAccessExpression(callee)) return null;
  if (!ts.isIdentifier(callee.expression) || callee.expression.text !== "prop") {
    return null;
  }
  const builder = callee.name.text;
  const args = callExpr.arguments;
  if (builder === "oneOf") {
    const optionsNode = args[0];
    const description = literalText(args[1]);
    if (!optionsNode || !ts.isArrayLiteralExpression(optionsNode)) return null;
    const options = optionsNode.elements.map(literalText).filter((v) => v !== null);
    return { type: "string", description: description ?? "", options };
  }
  if (builder === "string" || builder === "number" || builder === "boolean") {
    return { type: builder, description: literalText(args[0]) ?? "" };
  }
  return null;
}

/** Parse the `props: { ... }` object literal into a name→PropSpec map. */
function parseProps(propsNode) {
  const out = {};
  if (!propsNode || !ts.isObjectLiteralExpression(propsNode)) return out;
  for (const p of propsNode.properties) {
    if (!ts.isPropertyAssignment(p)) continue;
    const key =
      ts.isIdentifier(p.name) || ts.isStringLiteral(p.name) ? p.name.text : null;
    if (key === null) continue;
    const spec = parsePropSpec(p.initializer);
    if (spec) out[key] = spec;
  }
  return out;
}

const DECLARERS = { defineEvent: "event", defineMark: "mark" };

/** A prop spec is literal when its builder and every argument are literals. */
function literalPropSpec(node) {
  const spec = parsePropSpec(node);
  if (spec === null) return null;
  const args = node.arguments;
  const literal =
    spec.options !== undefined
      ? ts.isArrayLiteralExpression(args[0]) &&
        args[0].elements.every((e) => ts.isStringLiteralLike(e)) &&
        literalText(args[1]) !== null
      : literalText(args[0]) !== null;
  return literal ? spec : null;
}

/**
 * Extract every `defineEvent({ ... })` and `defineMark({ ... })` declaration
 * from one source file, and every declaration the extractor cannot read
 * statically. Returns `{ declarations, problems }`: declarations are
 * `{ name, description, props, kind: "event" | "mark", flow?, source:{file,line} }`
 * sorted by name; problems are `{ file, line, message }`. `fileName` is
 * recorded verbatim (pass a repo-relative path for stable output).
 */
export function extractDeclarations(sourceText, fileName) {
  const sf = ts.createSourceFile(
    fileName,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    fileName.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
  const declarations = [];
  const problems = [];
  const visit = (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      Object.hasOwn(DECLARERS, node.expression.text)
    ) {
      const callee = node.expression.text;
      const kind = DECLARERS[callee];
      const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
      const fail = (message) =>
        problems.push({ file: fileName, line: line + 1, message: `${callee}: ${message}` });
      const arg = node.arguments[0];
      if (node.arguments.length !== 1 || !ts.isObjectLiteralExpression(arg)) {
        fail("the argument must be one object literal");
      } else if (arg.properties.some((p) => !ts.isPropertyAssignment(p))) {
        fail("spread, shorthand and method members are not literal");
      } else {
        const name = stringProp(arg, "name");
        const description = stringProp(arg, "description");
        const flowNode = propInitializer(arg, "flow");
        const flow = stringProp(arg, "flow");
        const propsNode = propInitializer(arg, "props");
        if (name === null) fail("`name` must be a string literal");
        else if (description === null) fail(`"${name}": \`description\` must be a string literal`);
        else if (flowNode !== null && flow === null) fail(`"${name}": \`flow\` must be a string literal`);
        else if (kind === "mark" && propsNode !== null) fail(`"${name}": a mark declares no props`);
        else if (propsNode !== null && !ts.isObjectLiteralExpression(propsNode)) {
          fail(`"${name}": \`props\` must be an object literal`);
        } else {
          const bad = propsNode
            ? propsNode.properties.filter(
                (p) => !ts.isPropertyAssignment(p) || literalPropSpec(p.initializer) === null
              )
            : [];
          if (bad.length > 0) {
            fail(`"${name}": every prop must be prop.<type>("literal description")`);
          } else {
            declarations.push({
              name,
              description,
              props: parseProps(propsNode),
              kind,
              ...(flow !== null ? { flow } : {}),
              source: { file: fileName, line: line + 1 },
            });
          }
        }
      }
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

/**
 * The app projection `stapel-events` writes, the schema stapel-tools and
 * stapel-kmp share: `{ events: [{ name, description, props, kind, flow?, file, line }] }`
 * sorted by name.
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
      line: d.source.line,
    }));
  return { events };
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
