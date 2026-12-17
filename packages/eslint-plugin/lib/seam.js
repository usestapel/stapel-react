// The interaction seam of @stapel/analytics as the rules see it: which
// expressions are calls of `ix` (the binding of `useInteraction()`) and of its
// methods, and which values come from such a call. Shared by
// `interaction-through-seam` and `no-literal-testid`.
//
// Call shapes (fixed by @stapel/analytics):
//   ix(event, handlers, opts?)            one counting handler
//   ix.handlers(event, handlers, opts?)   several, for hook options objects
//   ix.field(event, handlers?, opts?)     a text field; one `edit` on blur
//   ix.flow(mark, handlers, opts?)        the flow machine records
//   ix.untracked(mark, reason, handlers)  reason: one of UNTRACKED_REASONS
//   ix.scroll(event, opts?)               a scroll container
//   ix.mark(mark, key?)                   a test id, no handlers
import { stapelSettings } from "./data.js";

export const UNTRACKED_REASONS = ["typing", "stream", "passthrough", "overflow"];
export const SEAM_METHODS = new Set(["handlers", "field", "flow", "untracked", "scroll", "mark"]);
export const DEFAULT_HOOKS = ["useInteraction"];
export const DEFAULT_NAMES = ["ix"];

const asList = (v, fallback) => (v == null ? fallback : Array.isArray(v) ? v : [v]);

/**
 * A resolver bound to one rule context.
 * - `call(expr)` → `{ method, node }` when `expr` is a seam call (`method` is
 *   "" for `ix(…)` itself), else null.
 * - `isRoot(id)` → the identifier is the seam (see below).
 * - `value(expr)` → the same for a value that comes from a seam call: the call
 *   itself, a same-file `const` initialised by one (also a destructured part or
 *   the rest of it), or a member of either. `key` names the destructured or
 *   accessed property when there is one.
 */
export function seamResolver(context) {
  const settings = stapelSettings(context);
  const hooks = new Set(asList(settings.interactionHook, DEFAULT_HOOKS));
  const names = new Set(asList(settings.interactionNames, DEFAULT_NAMES));
  const source = context.sourceCode;

  function lookup(name, node) {
    let scope = source.getScope(node);
    while (scope) {
      const v = scope.set.get(name);
      if (v) return v;
      scope = scope.upper;
    }
    return null;
  }

  const variableOf = (id) => lookup(id.name, id);

  function isHookCall(expr) {
    if (!expr || expr.type !== "CallExpression") return false;
    const c = expr.callee;
    if (c.type === "Identifier") return hooks.has(c.name);
    return c.type === "MemberExpression" && !c.computed && hooks.has(c.property.name);
  }

  /** A variable initialised by `useInteraction()` (`const ix = useInteraction()`). */
  const isHookBinding = (v) => {
    const def = v?.defs[0];
    return Boolean(def && def.type === "Variable" && def.node.id.type === "Identifier" && isHookCall(def.node.init));
  };

  /**
   * The seam's root: a binding initialised by the hook, or — the seam handed
   * down as a prop — a name of `interactionNames` destructured from the first
   * parameter (`function Row({ ix })`). A bare name is never enough: a
   * `.map((item, ix) => …)` index or a local `const ix = (e, h) => h` is not
   * the seam.
   */
  function isRoot(id) {
    if (id.type !== "Identifier") return false;
    const v = variableOf(id);
    if (isHookBinding(v)) return true;
    const def = v?.defs[0];
    if (!def || def.type !== "Parameter" || !names.has(id.name)) return false;
    const p = def.name.parent;
    return Boolean(
      p?.type === "Property" && p.value === def.name && p.parent?.type === "ObjectPattern" && def.node.params?.[0] === p.parent
    );
  }

  /** True when `name`, seen from `node`, is a hook-initialised seam binding (the autofix's test). */
  const hookBindingInScope = (name, node) => isHookBinding(lookup(name, node));

  function call(expr) {
    if (!expr || expr.type !== "CallExpression") return null;
    const c = expr.callee;
    if (c.type === "Identifier" && isRoot(c)) return { method: "", node: expr };
    if (
      c.type === "MemberExpression" &&
      !c.computed &&
      c.property.type === "Identifier" &&
      SEAM_METHODS.has(c.property.name) &&
      isRoot(c.object)
    )
      return { method: c.property.name, node: expr };
    return null;
  }

  function propertyKey(p) {
    if (p.computed) return p.key.type === "Literal" ? String(p.key.value) : null;
    return p.key.type === "Identifier" ? p.key.name : p.key.type === "Literal" ? String(p.key.value) : null;
  }

  function value(expr, depth = 0) {
    if (!expr || depth > 3) return null;
    const direct = call(expr);
    if (direct) return direct;
    if (expr.type === "MemberExpression") {
      const inner = value(expr.object, depth + 1);
      if (!inner) return null;
      const key = expr.computed
        ? expr.property.type === "Literal" ? String(expr.property.value) : null
        : expr.property.name;
      return { ...inner, key };
    }
    if (expr.type !== "Identifier") return null;
    const v = variableOf(expr);
    const def = v?.defs[0];
    if (!def || def.type !== "Variable" || !def.node.init) return null;
    const init = value(def.node.init, depth + 1);
    if (!init) return null;
    const id = def.node.id;
    if (id.type === "Identifier") return init;
    if (id.type === "ObjectPattern") {
      for (const p of id.properties) {
        if (p.type === "RestElement" && p.argument.type === "Identifier" && p.argument.name === expr.name)
          return { ...init, key: null, rest: true };
        if (p.type === "Property") {
          const target = p.value.type === "AssignmentPattern" ? p.value.left : p.value;
          if (target.type === "Identifier" && target.name === expr.name) return { ...init, key: propertyKey(p) };
        }
      }
    }
    return null;
  }

  return { call, value, variableOf, isRoot, hookBindingInScope };
}

/** `{ name → Property }` of an object literal's static keys. */
export function objectKeys(obj) {
  const out = new Map();
  if (!obj || obj.type !== "ObjectExpression") return out;
  for (const p of obj.properties) {
    if (p.type !== "Property" || p.computed) continue;
    const k = p.key.type === "Identifier" ? p.key.name : p.key.type === "Literal" ? String(p.key.value) : null;
    if (k) out.set(k, p);
  }
  return out;
}

/** The handlers argument of a seam call, by method. */
export function handlersArg(seam) {
  const args = seam.node.arguments;
  if (seam.method === "untracked") return args[2];
  if (seam.method === "scroll" || seam.method === "mark") return null;
  return args[1];
}

/** The options argument of a seam call, by method. */
export function optionsArg(seam) {
  const args = seam.node.arguments;
  if (seam.method === "untracked") return args[3];
  if (seam.method === "scroll") return args[1];
  if (seam.method === "mark") return null;
  return args[2];
}
