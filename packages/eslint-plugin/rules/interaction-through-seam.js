// stapel/interaction-through-seam — owner rule 4: everything that reacts to a
// person (click, tap, long press, drag, swipe, key, scroll, typing, pointer
// motion) goes through the interaction seam of @stapel/analytics, which
// records the event and attaches the test id in one place:
//
//   const ix = useInteraction();
//   <Button {...ix(opened, { onClick: open }, { key: id })} />
//   <Input {...ix.field(edited, { onChange })} />
//   <div {...ix.untracked(board, "stream", { onPointerMove })} />
//   <div className="overflow-y-auto" {...ix.scroll(listScrolled)} />
//   useSwipeable(ix.handlers(rowSwiped, { onSwipedLeft: archive }))
//
// Supersedes interaction-needs-event in the `canon` preset and reuses its
// tables (lib/interactions.js) and its decorative-handler exemption. The leaf
// principle: an act is counted exactly once, where a handler that is NOT a
// forwarded parameter first meets JSX. A forwarded parameter is exempt when its
// own prop name counts on a component (`({ onClick }) => <button
// onClick={onClick} />`): its caller (`<MyButton onClick={save} />`) is the
// place that goes through the seam. Any other name (`({ action }) => <button
// onClick={action} />`) leaves every caller unchecked: reported at the leaf.
// Free-text opt-outs
// (`data-analytics="none"` + a reason) are gone: the four closed reasons of
// `ix.untracked` are the only way to record nothing.
//
// The checks, each with its own message:
//   rawHandler          a counting handler written as an attribute, inside an
//                       object prop (`menu={{ onClick }}`), in an inline or
//                       same-file object spread, or in createElement /
//                       cloneElement props
//   forwardedRaw        the same, with a forwarded parameter whose name does
//                       not count at the caller (rename to onX or count here),
//                       or that is not a direct prop (`search.onChange`)
//   forwardedOtherEvent a counting prop forwarded from another event (a hover
//                       or scroll handed to the caller's onClick)
//   rawLink             a link (`<a href>`, `<Link to>`) with no seam spread
//   optOut              a data-analytics / data-analytics-reason attribute
//   hookRaw             a gesture / dnd / hotkey hook given raw handlers
//   rawListener         addEventListener(<user event>) or `el.onclick = …`
//                       outside listenerFiles
//   overflow            a scroll container (overflow-auto / -scroll) with no ix.scroll,
//                       no forwarded or seam onScroll and no closed opt-out
//   passthroughUnwired  ix.untracked(…, "passthrough") on such a container
//                       whose JSX renders no wired inner scroller
//   badReason           ix.untracked with a reason outside the four
//   twoCounting         two handlers in one ix(…) call
//   propsReadsInput     an ix props function reading an input value
//   propsNotInline      an ix props function passed by name (unreadable here)
//   textFieldNeedsField a text field's onChange through ix(…), not ix.field
//   doubleCount         one act counted twice: two counting ix spreads on one
//                       element; a form's submit and its submit button; a
//                       switch's onChange and onClick; a caller's ix and the
//                       same file's leaf component that wraps that prop in ix
//
// Docs and blind spots: docs/rules/interaction-through-seam.md.
import { installedAnalyticsVersion, stapelSettings, versionAtLeast } from "../lib/data.js";
import { matchesAny } from "../lib/glob.js";
import { attrName, attrStringValue, jsxElementName, projectPath } from "../lib/jsx.js";
import {
  COMPONENT_PROPS,
  GLOBAL_PROPS,
  HOOK_HANDLERS,
  HOTKEY_HOOKS,
  IMPORTED_HOOKS,
  OBJECT_PROP_HANDLERS,
  SEAM_COMPONENT_PROPS,
  SEAM_GLOBAL_PROPS,
  STREAM_PROPS,
  componentRow,
  createClassifier,
  isDecorativeHandler,
  isTextField,
} from "../lib/interactions.js";
import { UNTRACKED_REASONS, handlersArg, objectKeys, optionsArg, seamResolver } from "../lib/seam.js";

const ID = "stapel/interaction-through-seam";

/**
 * The first @stapel/analytics release whose `ix.scroll` takes
 * `{ anchor: "end" }` (depth measured from the bottom). The overflow message
 * names the option only when the linted project has at least this version.
 */
export const ANCHOR_END_SINCE = "0.4.0";

/**
 * Files allowed to bind user events with addEventListener / `el.onX =`: none
 * by default. A project names its own seam files (option or
 * `settings.stapel.listenerFiles`); a directory-wide default would exempt
 * every app hook.
 */
export const DEFAULT_LISTENER_FILES = [];

/** DOM event names `addEventListener` must not bind outside the seam. */
const USER_EVENT_RE =
  /^(?:click|dblclick|auxclick|contextmenu|pointer\w+|mouse(?:down|up)|touch\w+|key\w+|wheel|scroll|drag\w*|drop)$/;

const OVERFLOW_CLASS_RE = /^(?:.*:)?!?overflow-(?:x-|y-)?(?:auto|scroll)!?$/;
const OVERFLOW_STYLE_KEYS = new Set(["overflow", "overflowX", "overflowY"]);

/** Reads of these inside a props function are user input, whatever the object. */
const INPUT_READS = new Set(["value", "target", "currentTarget", "clipboardData", "dataTransfer", "textContent", "innerText"]);
/** …and these when read off the handler's own arguments (the event). */
const EVENT_READS = new Set(["key", "code", "nativeEvent", "data"]);
/** Calls and constructors that read what a person typed or selected. */
const INPUT_CALLS = new Set(["getSelection", "FormData"]);

/** Wrappers whose function argument is still the component itself. */
const COMPONENT_WRAPPERS = new Set(["memo", "forwardRef", "observer", "React.memo", "React.forwardRef"]);

const LINK_RE = /^(?:a|Link|NavLink|(?:.+\.)Link)$/;

/** `on<event>` DOM properties assigned directly: `el.onclick = f`. */
const DOM_HANDLER_PROP_RE = /^on([a-z]+)$/;

/** Kinds that are not one deliberate act: a forward between one of these and another kind is another event. */
const CONTINUOUS_KINDS = new Set(["stream", "scroll"]);

const FORMS = new Set(["form", "Form"]);
const SUBMIT_BUTTONS = new Set(["button", "Button"]);
const SWITCHES = new Set(["Switch", "Checkbox", "Checkbox.Group", "Radio", "Radio.Group"]);

/** What to write instead, by kind. */
function suggestion(kind, prop) {
  if (kind === "typing") return `{...ix.field(event, { ${prop} })} (or ix.untracked(mark, "typing", { ${prop} }))`;
  if (kind === "stream") return `{...ix.untracked(mark, "stream", { ${prop} })}`;
  if (kind === "scroll" && prop === "onScroll") return `{...ix.scroll(event)} (or ix.untracked(mark, "passthrough" | "stream", { onScroll }))`;
  return `{...ix(event, { ${prop}: handler })}`;
}

export default {
  meta: {
    type: "problem",
    fixable: "code",
    docs: {
      description:
        "Every user-reactive handler goes through the interaction seam (ix, ix.handlers, ix.field, ix.flow, ix.untracked, ix.scroll), which records the analytics event and carries the test id.",
    },
    schema: [
      {
        type: "object",
        properties: {
          listenerFiles: { type: "array", items: { type: "string" } },
          streams: { type: "boolean" },
          overflow: { type: "boolean" },
          extraProps: { type: "object", additionalProperties: { type: "string" } },
          components: {
            type: "object",
            additionalProperties: { type: "object", additionalProperties: { type: "string" } },
          },
          ignoreProps: { type: "array", items: { type: "string" } },
        },
        additionalProperties: false,
      },
    ],
    subject: {
      rawHandler: ["el", "prop"],
      forwardedRaw: ["el", "prop"],
      forwardedOtherEvent: ["el", "prop"],
      rawLink: ["el", "attr"],
      doubleCount: ["el", "prop"],
      hookRaw: ["callee", "prop"],
      textFieldNeedsField: ["el", "prop"],
      overflow: ["el", "cls"],
      passthroughUnwired: ["el", "cls"],
      twoCounting: "second",
    },
    messages: {
      rawHandler: `"{{prop}}" ({{kind}}) on <{{el}}> is a raw handler: it records no analytics event and carries no test id. Write {{fix}}. ${ID}`,
      forwardedRaw: `"{{param}}" of <{{comp}}> reaches "{{prop}}" ({{kind}}) on <{{el}}> raw, and a caller's "{{param}}" is never checked: it is not a counting handler name, so this act is counted nowhere. Rename the prop to a counting name (onClick, onPress, onSubmit, …) so every caller goes through the seam, or count it here: {{fix}}. ${ID}`,
      forwardedOtherEvent: `"{{prop}}" ({{kind}}) on <{{el}}> hands the act to "{{param}}" of <{{comp}}>, which its caller counts as {{otherKind}}: the caller's event would record another act than this one. Forward the prop of the same event (or a counting name of its own), or count it here: {{fix}}. ${ID}`,
      optOut: `"{{attr}}" is not an outcome any more: record nothing through ix.untracked(mark, reason, handlers) with reason "typing" | "stream" | "passthrough" | "overflow", or a flow step through ix.flow(mark, handlers). ${ID}`,
      hookRaw: `"{{callee}}" binds "{{prop}}" ({{kind}}) raw. Hand it a handler from the seam: ix.handlers(event, { … }) for an options object, its member (ix.handlers(event, { onX: fn }).onX) for a positional handler, ix.untracked(mark, "stream", …) for a per-move stream. ${ID}`,
      rawListener: `addEventListener("{{event}}") binds a user event outside the seam. Use a JSX handler through ix, or name the project's seam files in option listenerFiles. ${ID}`,
      rawDomHandler: `"{{event}}" assigned on a DOM node binds a user event outside the seam. Use a JSX handler through ix, or name the project's seam files in option listenerFiles. ${ID}`,
      overflow: `"{{cls}}" makes <{{el}}> a scroll container that records nothing. Spread {...ix.scroll(event)} on it{{anchor}}, forward onScroll to the caller, {...ix.untracked(mark, "passthrough", {})} when an inner scroll container it renders is the wired scroller, or {...ix.untracked(mark, "overflow", {})} when its scrolling is not worth recording. ${ID}`,
      passthroughUnwired: `<{{el}}> ("{{cls}}") passes its scroll through, but no element it renders is a wired scroller: put {...ix.scroll(event)} (or a forwarded onScroll) on the inner element that scrolls, or record this one with ix.scroll. ${ID}`,
      rawLink: `<{{el}} {{attr}}> navigates without the seam: which link a person used is an act. Spread {...ix(event, { onClick })} on it (or {...ix.mark(mark)} when the route event is enough). ${ID}`,
      propsNotInline: `"{{name}}" passed as an ix props function by name: what it reads cannot be checked here. Write the props function inline, reading only ids and closed values. ${ID}`,
      badReason: `ix.untracked reason "{{reason}}" is not one of "typing", "stream", "passthrough", "overflow" (a string literal). ${ID}`,
      twoCounting: `"{{second}}" is a second handler in one ix(…) call: ix counts ONE handler and passes the rest through unrecorded. Use one ix call per act, or ix.handlers for distinct acts. ${ID}`,
      propsReadsInput: `"{{read}}" read inside an ix props function: a props function must not read what a person typed, pasted or dropped. Pass ids and closed values known at render time. ${ID}`,
      textFieldNeedsField: `"{{prop}}" of text field <{{el}}> through ix(…) records a keystroke. Use ix.field(event, { {{prop}} }) (one edit when focus leaves) or ix.untracked(mark, "typing", …). ${ID}`,
      doubleCount: `"{{prop}}" on <{{el}}> counts the same act as {{other}}: one act, one ix call. ${ID}`,
    },
  },
  create(context) {
    const settings = stapelSettings(context);
    const opts = context.options[0] ?? {};
    const listenerFiles = opts.listenerFiles ?? settings.listenerFiles ?? DEFAULT_LISTENER_FILES;
    const listenerAllowed = listenerFiles.length > 0 && matchesAny(projectPath(context), listenerFiles);
    const streams = opts.streams !== false;
    const checkOverflow = opts.overflow !== false;
    const seam = seamResolver(context);
    const source = context.sourceCode;
    const analytics = installedAnalyticsVersion(settings);
    const anchorAdvice = versionAtLeast(analytics, ANCHOR_END_SINCE)
      ? ` (ix.scroll(event, { anchor: "end" }) for bottom-anchored live content such as a chat thread)`
      : ` (bottom-anchored live content such as a chat thread the app scrolls to its end: {...ix.untracked(mark, "overflow", {})} until @stapel/analytics ${ANCHOR_END_SINCE}, whose ix.scroll measures it with { anchor: "end" }; installed: ${analytics ?? "none found"})`;

    const extra = Object.fromEntries(Object.entries(opts.extraProps ?? {}).map(([k, v]) => [k, { kind: v }]));
    const ignore = new Set(opts.ignoreProps ?? []);
    const componentTable = { ...COMPONENT_PROPS };
    for (const [name, row] of Object.entries(SEAM_COMPONENT_PROPS))
      componentTable[name] = { ...(componentTable[name] ?? {}), ...row };
    for (const [name, row] of Object.entries(opts.components ?? {}))
      componentTable[name] = { ...(componentTable[name] ?? {}), ...row };
    const classifyBase = createClassifier({
      globalProps: { ...GLOBAL_PROPS, ...SEAM_GLOBAL_PROPS },
      extra,
      ignore,
      componentTable,
    });

    function classify(el, prop, attributes) {
      if (ignore.has(prop)) return null;
      const isDom = /^[a-z]/.test(el);
      const listed = isDom || componentRow(el, componentTable) !== null;
      if ((prop === "onChange" || (prop === "onInput" && isDom)) && listed && isTextField(el, attributes))
        return { kind: "typing" };
      if (prop === "onScroll" && listed) return { kind: "scroll" };
      if (streams && listed && Object.hasOwn(STREAM_PROPS, prop)) return { kind: "stream" };
      return classifyBase(el, prop, attributes);
    }

    // ── imports (third-party hooks are read by where they come from) ────────
    const imported = new Map(); // local name -> { source, name }
    for (const stmt of source.ast.body) {
      if (stmt.type !== "ImportDeclaration") continue;
      for (const spec of stmt.specifiers) {
        const name =
          spec.type === "ImportDefaultSpecifier"
            ? "default"
            : spec.type === "ImportSpecifier"
              ? spec.imported.type === "Identifier" ? spec.imported.name : String(spec.imported.value)
              : null;
        if (name) imported.set(spec.local.name, { source: stmt.source.value, name });
      }
    }

    // ── parameters, components ─────────────────────────────────────────────

    const calleeText = (c) =>
      c.type === "Identifier"
        ? c.name
        : c.type === "MemberExpression" && !c.computed && c.object.type === "Identifier"
          ? `${c.object.name}.${c.property.name}`
          : null;

    /** True when `fn` is a component-like function: not a callback handed to some other call. */
    function isComponentFunction(fn) {
      const p = fn.parent;
      if (p?.type !== "CallExpression" || p.callee === fn) return true;
      const name = calleeText(p.callee);
      return Boolean(name && COMPONENT_WRAPPERS.has(name));
    }

    /** The parameter's function when `id` is (a member of) a parameter of a component-like function. */
    function forwardedParamFunction(expr) {
      let id = expr;
      while (id && id.type === "MemberExpression" && !id.computed) id = id.object;
      if (!id || id.type !== "Identifier") return null;
      const v = seam.variableOf(id);
      if (!v || v.defs.length === 0 || !v.defs.every((d) => d.type === "Parameter")) return null;
      const fn = v.defs[0].node;
      return isComponentFunction(fn) ? fn : null;
    }
    const isForwardedParam = (expr) => forwardedParamFunction(expr) !== null;

    /** The name a component is classified under: its own when capitalised, else a generic one. */
    const componentClassName = (fn) => {
      const name = componentName(fn);
      return name && /^[A-Z]/.test(name) ? name : "Component";
    };

    /**
     * True when the caller of a forwarded parameter is checked: the prop's own
     * name counts on a component (`onClick`, `onPress`, `onSubmit`, …), so
     * `<MyButton onClick={save} />` goes through the seam at the caller. Any
     * other name (`action`, `select`, a leaf-only verb such as `onToggle`) is
     * plumbing at the caller, and the act would be counted nowhere.
     */
    function forwardedIsChecked(expr) {
      return forwardedKind(expr) !== null;
    }

    /** The kind the caller of a forwarded direct prop counts it as, else null (not checked there). */
    function forwardedKind(expr) {
      const fn = forwardedParamFunction(expr);
      const prop = fn && forwardedPropName(expr);
      return (prop && classify(componentClassName(fn), prop, [])?.kind) ?? null;
    }

    /**
     * A checked forward from another event: `onMouseEnter={(e) => onClick?.(e)}`
     * makes the caller's click event record a hover. Hover / move streams and
     * scroll are never the same act as a counting prop of another kind (a key
     * that activates, `onKeyDown` → `onClick`, is the same act). → `{ param,
     * comp, otherKind }`, else null.
     */
    function otherEventForward(kind, value) {
      const target = forwardTarget(value);
      if (!target) return null;
      const otherKind = forwardedKind(target);
      if (otherKind === null || otherKind === kind) return null;
      if (!CONTINUOUS_KINDS.has(kind) && !CONTINUOUS_KINDS.has(otherKind)) return null;
      return { param: forwardedPropName(target), comp: componentName(forwardedParamFunction(target)) ?? "this component", otherKind };
    }

    /** A forwarded parameter whose callers are not checked: `{ param, comp }`, else null. */
    function uncheckedForward(value) {
      const expr = forwardTarget(value);
      if (!expr || forwardedIsChecked(expr)) return null;
      const fn = forwardedParamFunction(expr);
      return { param: forwardedPropName(expr) ?? source.getText(expr).slice(0, 40), comp: componentName(fn) ?? "this component" };
    }

    // ── guarded forwards ───────────────────────────────────────────────────
    //
    // A kit leaf may refuse an act before handing it on: a Button that does
    // nothing while disabled or loading. The act is still counted once, at the
    // caller, because the forwarded prop IS the caller's seam handler; the
    // guard only decides whether it runs. Accepted shapes (nothing else may
    // happen in the handler, so no act of the leaf's own goes uncounted):
    //
    //   onClick={disabled ? undefined : onClick}          (either branch empty)
    //   onClick={(e) => onClick?.(e)}                     (arrow, expression body)
    //   onClick={(e) => !busy && onClick(e)}
    //   const handle = (e) => { if (disabled || loading) return; e.preventDefault(); onClick?.(e); };
    //   const handle = useCallback((e) => { if (!disabled) onClick?.(e); }, [disabled, onClick]);
    //   function handle(e) { if (disabled) return; return onClick?.(e); }
    //
    // Tests and arguments are side-effect free (no calls, assignments,
    // updates, delete, await, new, tagged templates); statements besides the guards are only
    // `preventDefault()` / `stopPropagation()` on the handler's own argument.

    /** No call, new, assignment, update, delete, await, yield, tagged template or nested function inside. */
    function isPure(node) {
      if (!node || typeof node.type !== "string") return true;
      switch (node.type) {
        case "CallExpression":
        case "NewExpression":
        case "AssignmentExpression":
        case "UpdateExpression":
        case "AwaitExpression":
        case "YieldExpression":
        case "ArrowFunctionExpression":
        case "FunctionExpression":
        case "TaggedTemplateExpression":
        case "ImportExpression":
          return false;
        case "UnaryExpression":
          if (node.operator === "delete") return false;
          break;
        default:
          break;
      }
      for (const key of Object.keys(node)) {
        if (key === "parent") continue;
        const child = node[key];
        if (Array.isArray(child)) {
          if (!child.every((c) => isPure(c))) return false;
        } else if (child && typeof child.type === "string" && !isPure(child)) return false;
      }
      return true;
    }

    const isEmptyValue = (n) =>
      !n || n.type === "Literal" || (n.type === "Identifier" && n.name === "undefined");

    /** `f(…)` / `f?.(…)` / `void f(…)` of a forwarded parameter with pure arguments → `f`, else null. */
    function forwardCall(expr) {
      let e = expr;
      if (e?.type === "UnaryExpression" && e.operator === "void") e = e.argument;
      if (e?.type === "ChainExpression") e = e.expression;
      if (e?.type !== "CallExpression") return null;
      let callee = e.callee;
      if (callee.type === "ChainExpression") callee = callee.expression;
      if (!isForwardedParam(callee)) return null;
      return e.arguments.every((a) => isPure(a)) ? callee : null;
    }

    /** `forwardCall`, `test && forwardCall`, `test ? <empty> : forwardCall` → the forwarded callee. */
    function guardedCallExpr(expr) {
      if (!expr) return null;
      const direct = forwardCall(expr);
      if (direct) return direct;
      if (expr.type === "LogicalExpression" && expr.operator === "&&" && isPure(expr.left)) return forwardCall(expr.right);
      if (expr.type === "ConditionalExpression" && isPure(expr.test)) {
        if (isEmptyValue(expr.consequent)) return forwardCall(expr.alternate);
        if (isEmptyValue(expr.alternate)) return forwardCall(expr.consequent);
      }
      return null;
    }

    /** `e.preventDefault()` / `e.stopPropagation()` on a parameter of `fn`. */
    function isPlumbing(stmt, fn) {
      if (stmt.type !== "ExpressionStatement") return false;
      let e = stmt.expression;
      if (e.type === "ChainExpression") e = e.expression;
      if (e.type !== "CallExpression" || e.arguments.length > 0) return false;
      let c = e.callee;
      if (c.type === "ChainExpression") c = c.expression;
      if (c.type !== "MemberExpression" || c.computed || c.object.type !== "Identifier") return false;
      if (!["preventDefault", "stopPropagation"].includes(c.property.name)) return false;
      return fn.params.some((p) => p.type === "Identifier" && p.name === c.object.name);
    }

    /** `if (test) return;` with a pure test and no else. */
    function isGuard(stmt) {
      if (stmt.type !== "IfStatement" || stmt.alternate || !isPure(stmt.test)) return false;
      let c = stmt.consequent;
      if (c.type === "BlockStatement") {
        if (c.body.length !== 1) return false;
        c = c.body[0];
      }
      return c.type === "ReturnStatement" && isEmptyValue(c.argument);
    }

    /** The forwarded callee a guarded handler function hands the act to, else null. */
    function guardedFunctionTarget(fn) {
      const target = guardedFunctionCallee(fn);
      if (!target) return null;
      // The forwarded parameter belongs to a component around the handler,
      // never to the handler itself (`(e) => e.stopPropagation()`).
      const owner = forwardedParamFunction(target);
      for (let p = fn.parent; p; p = p.parent) if (p === owner) return target;
      return null;
    }

    function guardedFunctionCallee(fn) {
      if (!fn || (fn.type !== "ArrowFunctionExpression" && fn.type !== "FunctionExpression" && fn.type !== "FunctionDeclaration")) return null;
      if (fn.async || fn.generator) return null;
      if (!fn.params.every((p) => p.type === "Identifier")) return null;
      if (fn.body.type !== "BlockStatement") return guardedCallExpr(fn.body);
      const body = fn.body.body.filter((st) => !isPlumbing(st, fn));
      if (body.length === 0) return null;
      const last = body[body.length - 1];
      if (!body.slice(0, -1).every(isGuard)) return null;
      if (last.type === "ExpressionStatement") return guardedCallExpr(last.expression);
      if (last.type === "ReturnStatement") return guardedCallExpr(last.argument);
      if (last.type === "IfStatement" && !last.alternate && isPure(last.test)) {
        let c = last.consequent;
        if (c.type === "BlockStatement") {
          if (c.body.length !== 1) return null;
          c = c.body[0];
        }
        if (c.type === "ExpressionStatement") return forwardCall(c.expression);
      }
      return null;
    }

    const isFunctionNode = (n) => n?.type === "ArrowFunctionExpression" || n?.type === "FunctionExpression";

    /** `useCallback(fn, deps)` / `React.useCallback(fn, deps)` → fn. */
    function unwrapCallback(expr) {
      if (expr?.type === "CallExpression" && /^(?:React\.)?useCallback$/.test(calleeText(expr.callee) ?? "")) return expr.arguments[0];
      return expr;
    }

    /**
     * The forwarded parameter a handler value hands the act to: the parameter
     * itself, or a guarded forward (above) written inline or as a same-file
     * `const` / function declaration. null for anything else.
     */
    function forwardTarget(value, depth = 0) {
      if (!value || depth > 2) return null;
      if (isForwardedParam(value)) return value;
      if (value.type === "ConditionalExpression" && isPure(value.test)) {
        if (isEmptyValue(value.consequent)) return forwardTarget(value.alternate, depth + 1);
        if (isEmptyValue(value.alternate)) return forwardTarget(value.consequent, depth + 1);
        return null;
      }
      if (value.type === "Identifier") {
        const def = seam.variableOf(value)?.defs[0];
        if (def?.type === "FunctionName") return guardedFunctionTarget(def.node);
        if (def?.type === "Variable" && def.parent?.kind === "const" && def.node.id.type === "Identifier" && def.node.init) {
          const init = unwrapCallback(def.node.init);
          // `const h = disabled ? undefined : onClick` / `const h = onClick`: the value itself.
          return isFunctionNode(init) ? guardedFunctionTarget(init) : forwardTarget(init, depth + 1);
        }
        return null;
      }
      return guardedFunctionTarget(unwrapCallback(value));
    }

    /** The props pattern of a component function: its first parameter, without a default (`(props = {})`). */
    function propsParam(fn) {
      const p = fn?.params?.[0];
      return p?.type === "AssignmentPattern" ? p.left : p ?? null;
    }

    /**
     * True when `id` is the props object itself: the first parameter
     * (`function Row(props)`), or the rest of its destructuring
     * (`function Row({ id, ...rest })`).
     */
    function isPropsObject(id) {
      const def = seam.variableOf(id)?.defs[0];
      if (def?.type !== "Parameter") return false;
      const top = propsParam(def.node);
      if (top === def.name) return true;
      const rest = def.name.parent;
      return rest?.type === "RestElement" && rest.argument === def.name && rest.parent === top && top.type === "ObjectPattern";
    }

    /**
     * The prop name a forwarded parameter stands for — a DIRECT prop only: a
     * destructured `{ onPress }` (also `{ onPress = noop }`) of the props
     * parameter, or `props.onPress` one level off the props object. A member
     * of a destructured object prop (`search.onChange`), a nested destructuring
     * or a deeper chain is not a prop of this component (its caller hands an
     * object, which nothing checks): null.
     */
    function forwardedPropName(expr) {
      if (expr.type === "MemberExpression") {
        if (expr.computed || expr.property.type !== "Identifier" || expr.object.type !== "Identifier") return null;
        return isPropsObject(expr.object) ? expr.property.name : null;
      }
      if (expr.type !== "Identifier") return null;
      const def = seam.variableOf(expr)?.defs[0];
      if (def?.type !== "Parameter") return null;
      let n = def.name;
      if (n.parent?.type === "AssignmentPattern" && n.parent.left === n) n = n.parent;
      const p = n.parent;
      if (p?.type !== "Property" || p.value !== n || p.computed || p.parent !== propsParam(def.node)) return null;
      return p.key.type === "Identifier" ? p.key.name : p.key.type === "Literal" ? String(p.key.value) : null;
    }

    /** The name of the component a function is (`function Row`, `const Row = memo(() => …)`), or null. */
    function componentName(fn) {
      if (fn.type === "FunctionDeclaration") return fn.id?.name ?? null;
      let p = fn.parent;
      while (p?.type === "CallExpression") p = p.parent;
      if (p?.type === "VariableDeclarator" && p.id.type === "Identifier") return p.id.name;
      return null;
    }

    /** The binding a component function is declared as (`function Row`, `const Row = memo(…)`), or null. */
    function componentVariable(fn) {
      const name = componentName(fn);
      if (!name) return null;
      let decl = fn;
      if (fn.type !== "FunctionDeclaration") {
        decl = fn.parent;
        while (decl?.type === "CallExpression") decl = decl.parent;
      }
      return source.getDeclaredVariables(decl).find((v) => v.name === name) ?? null;
    }

    /** The binding `name` refers to where `node` stands (lexical scope, not the file's names). */
    function bindingAt(name, node) {
      for (let scope = source.getScope(node); scope; scope = scope.upper) {
        const v = scope.set.get(name);
        if (v) return v;
      }
      return null;
    }

    // ── shared value checks ────────────────────────────────────────────────

    /** Why a handler value needs no report: a literal, a forwarded parameter, decorative, from the seam. */
    function exempt(v) {
      if (!v) return true;
      if (v.type === "JSXEmptyExpression") return true;
      if (v.type === "Literal" || (v.type === "Identifier" && v.name === "undefined")) return true;
      const target = forwardTarget(v);
      if (target) return forwardedIsChecked(target);
      if (isDecorativeHandler(v)) return true;
      if (seam.value(v)) return true;
      return false;
    }

    /** A same-file `const x = { … }` behind an identifier → the object, else null. */
    function constObject(expr) {
      if (expr?.type === "ObjectExpression") return expr;
      if (expr?.type !== "Identifier") return null;
      const def = seam.variableOf(expr)?.defs[0];
      if (def?.type === "Variable" && def.parent?.kind === "const" && def.node.id.type === "Identifier" && def.node.init?.type === "ObjectExpression")
        return def.node.init;
      return null;
    }

    /** A same-file `const x = "…"` behind an identifier → its value, else the literal's own, else null. */
    function constString(expr) {
      if (expr?.type === "Literal" && typeof expr.value === "string") return expr.value;
      if (expr?.type !== "Identifier") return null;
      const def = seam.variableOf(expr)?.defs[0];
      if (def?.type === "Variable" && def.parent?.kind === "const" && def.node.init?.type === "Literal" && typeof def.node.init.value === "string")
        return def.node.init.value;
      return null;
    }

    const propKey = (p) =>
      p.type === "Property" && !p.computed
        ? p.key.type === "Identifier" ? p.key.name : p.key.type === "Literal" ? String(p.key.value) : null
        : null;

    /** The seam calls spread on an element: [{ method, node }]. */
    function spreadsOf(opening) {
      const out = [];
      for (const a of opening.attributes) {
        if (a.type !== "JSXSpreadAttribute") continue;
        const s = seam.value(a.argument);
        if (s && !s.key) out.push(s);
      }
      return out;
    }

    /** The handlers object of a seam call: literal, or a same-file const object. */
    const handlersObject = (s) => {
      const h = handlersArg(s);
      return constObject(h) ?? h;
    };

    /** Handler names a seam call passes, from its handlers object. */
    function handlerNames(s) {
      if (s.method === "scroll") return ["onScroll"];
      return [...objectKeys(handlersObject(s)).keys()];
    }

    function untrackedReason(s) {
      const r = s.node.arguments[1];
      return r && r.type === "Literal" && typeof r.value === "string" ? r.value : null;
    }

    /** `tracked(e, p, h)` exactly → the autofix text, or null. */
    function trackedFix(attr, prop, kind, opening) {
      // The fix writes ix(…): wrong for typing (ix.field), streams and scroll.
      if (kind === "typing" || kind === "stream" || kind === "scroll") return null;
      // A generated spread must not silently replace an explicit test id.
      if (opening.attributes.some((a) => attrName(a) === "data-testid")) return null;
      const v = attr.value;
      if (!v || v.type !== "JSXExpressionContainer") return null;
      const c = v.expression;
      if (c.type !== "CallExpression" || c.callee.type !== "Identifier" || c.callee.name !== "tracked") return null;
      if (c.arguments.length !== 3 || c.arguments.some((a) => a.type === "SpreadElement")) return null;
      // Only when the `ix` in scope IS the seam (`const ix = useInteraction()`):
      // a `.map((item, ix) => …)` index or a local fake must not be called.
      if (!seam.hookBindingInScope("ix", opening)) return null;
      const [e, p, h] = c.arguments.map((a) => source.getText(a));
      const empty = c.arguments[1].type === "ObjectExpression" && c.arguments[1].properties.length === 0;
      return `{...ix(${e}, { ${prop}: ${h} }${empty ? "" : `, { props: ${p} }`})}`;
    }

    function staticClassStrings(expr, out) {
      if (!expr) return out;
      switch (expr.type) {
        case "Literal":
          if (typeof expr.value === "string") out.push(expr.value);
          break;
        case "TemplateLiteral":
          for (const q of expr.quasis) out.push(q.value.cooked ?? q.value.raw);
          break;
        case "JSXExpressionContainer":
          staticClassStrings(expr.expression, out);
          break;
        case "CallExpression":
          for (const a of expr.arguments) staticClassStrings(a, out);
          break;
        case "ConditionalExpression":
          staticClassStrings(expr.consequent, out);
          staticClassStrings(expr.alternate, out);
          break;
        case "LogicalExpression":
          staticClassStrings(expr.right, out);
          break;
        case "ArrayExpression":
          for (const e of expr.elements) staticClassStrings(e, out);
          break;
        case "ObjectExpression":
          // clsx / cn object form: the keys are the classes.
          for (const p of expr.properties) {
            const k = propKey(p);
            if (k) out.push(k);
          }
          break;
        default:
          break;
      }
      return out;
    }

    function overflowOf(opening) {
      for (const a of opening.attributes) {
        const name = attrName(a);
        if (name === "className" || name === "class") {
          for (const str of staticClassStrings(a.value, [])) {
            const hit = str.split(/\s+/).find((c) => OVERFLOW_CLASS_RE.test(c));
            if (hit) return hit;
          }
        } else if (name === "style" && a.value?.type === "JSXExpressionContainer") {
          for (const [k, p] of objectKeys(a.value.expression)) {
            if (OVERFLOW_STYLE_KEYS.has(k) && p.value.type === "Literal" && /^(?:auto|scroll)$/.test(String(p.value.value)))
              return `${k}: ${p.value.value}`;
          }
        }
      }
      return null;
    }

    // ── scroll wiring (overflow containers) ─────────────────────────────────

    /** A handler value that hands scroll to the seam: a seam value, or a forward whose caller is checked. */
    function scrollHandlerWired(v) {
      if (!v) return false;
      const sv = seam.value(v);
      if (sv) return sv.method === "scroll";
      const target = forwardTarget(v);
      return Boolean(target && forwardedKind(target) === "scroll");
    }

    /**
     * The element's scroll is recorded somewhere: an `ix.scroll` spread, an
     * `onScroll` from the seam (`onScroll={s.onScroll}`), or an `onScroll`
     * forwarded to the caller (`function ScrollArea({ onScroll }) { return
     * <div className="overflow-auto" onScroll={onScroll} />; }`, whose callers
     * are checked because `onScroll` counts on a component), also inside an
     * `ix.untracked(mark, "passthrough", { onScroll })` spread.
     */
    function scrollWired(opening) {
      for (const a of opening.attributes) {
        if (a.type === "JSXSpreadAttribute") {
          const s = seam.value(a.argument);
          if (!s || s.key) continue;
          if (s.method === "scroll") return true;
          if (s.method === "untracked" && untrackedReason(s) === "passthrough") {
            const p = objectKeys(handlersObject(s)).get("onScroll");
            if (p && scrollHandlerWired(p.value)) return true;
          }
          continue;
        }
        if (attrName(a) !== "onScroll" || a.value?.type !== "JSXExpressionContainer") continue;
        if (scrollHandlerWired(a.value.expression)) return true;
      }
      return false;
    }

    /**
     * An element below `opening` (same JSX tree) that is itself a scroll
     * container (the overflow test above) and whose scroll is wired (see
     * scrollWired). An inner `onScroll` or `ix.scroll` on an element that is
     * not seen to scroll records nothing while the outer one scrolls.
     */
    function innerScrollWired(opening) {
      const element = opening.parent;
      if (element?.type !== "JSXElement") return false;
      const seen = new Set();
      const visit = (node) => {
        if (!node || typeof node.type !== "string" || seen.has(node)) return false;
        seen.add(node);
        if (node.type === "JSXOpeningElement") return overflowOf(node) !== null && scrollWired(node);
        for (const key of Object.keys(node)) {
          if (key === "parent") continue;
          const child = node[key];
          if (Array.isArray(child)) {
            if (child.some(visit)) return true;
          } else if (child && typeof child.type === "string" && visit(child)) return true;
        }
        return false;
      };
      return element.children.some(visit);
    }

    // ── seam calls ─────────────────────────────────────────────────────────

    /** Leaf components of this file that count a forwarded prop through ix: binding -> Set(prop). */
    const leafCounts = new Map();
    /** Caller elements to check against leafCounts at the end: [{ el, props: [[name, node]], at }]. */
    const callers = [];
    /** Forwarded, unchecked props handed to a component: reported unless that component counts the prop. */
    const pendingForwards = [];

    function checkSeamCall(s) {
      if (s.method === "untracked") {
        const reason = untrackedReason(s);
        if (reason === null || !UNTRACKED_REASONS.includes(reason)) {
          const r = s.node.arguments[1];
          context.report({
            node: r ?? s.node,
            messageId: "badReason",
            data: { reason: reason ?? (r ? source.getText(r).slice(0, 40) : "") },
          });
        }
      }
      const h = handlersObject(s);
      if (s.method === "" && h && h.type === "ObjectExpression") {
        const handlers = h.properties.filter(
          (p) =>
            p.type === "Property" &&
            !(p.value.type === "Literal" || (p.value.type === "Identifier" && p.value.name === "undefined"))
        );
        if (handlers.length > 1) {
          const second = handlers[1];
          context.report({
            node: second,
            messageId: "twoCounting",
            data: { second: second.key.type === "Identifier" ? second.key.name : source.getText(second.key) },
          });
        }
      }
      // A leaf that counts a forwarded prop: remembered for the caller check.
      if ((s.method === "" || s.method === "handlers") && h && h.type === "ObjectExpression") {
        for (const p of h.properties) {
          if (p.type !== "Property") continue;
          const fn = forwardedParamFunction(p.value);
          const binding = fn && componentVariable(fn);
          const prop = fn && forwardedPropName(p.value);
          if (binding && prop) {
            if (!leafCounts.has(binding)) leafCounts.set(binding, new Set());
            leafCounts.get(binding).add(prop);
          }
        }
      }
      // A props function must not read user input.
      const o = optionsArg(s);
      const props = objectKeys(o).get("props");
      const fn = props?.value;
      if (fn && (fn.type === "ArrowFunctionExpression" || fn.type === "FunctionExpression")) checkPropsFunction(fn);
      else if (fn && (fn.type === "Identifier" || fn.type === "MemberExpression") && !isStaticProps(fn))
        context.report({ node: fn, messageId: "propsNotInline", data: { name: source.getText(fn).slice(0, 40) } });
    }

    /** True when a props value given by name is a same-file object, not a function. */
    function isStaticProps(expr) {
      if (constObject(expr)) return true;
      if (expr.type !== "Identifier") return false;
      const def = seam.variableOf(expr)?.defs[0];
      if (!def) return false;
      if (def.type === "FunctionName") return false;
      if (def.type === "Variable") {
        const init = def.node.init;
        return Boolean(init && init.type !== "ArrowFunctionExpression" && init.type !== "FunctionExpression" && init.type !== "Identifier");
      }
      return false;
    }

    function checkPropsFunction(fn) {
      const seen = new Set();
      const params = new Set();
      for (const p of fn.params) for (const v of source.getDeclaredVariables(p)) params.add(v);
      for (const v of source.getDeclaredVariables(fn)) params.add(v);
      const rootIsParam = (node) => {
        let id = node;
        while (id && id.type === "MemberExpression") id = id.object;
        if (!id || id.type !== "Identifier") return false;
        const v = seam.variableOf(id);
        return Boolean(v && params.has(v));
      };
      const report = (node, read) => context.report({ node, messageId: "propsReadsInput", data: { read } });
      const visit = (node, inParams) => {
        if (!node || typeof node.type !== "string" || seen.has(node)) return;
        seen.add(node);
        if (node.type === "MemberExpression") {
          const name = node.computed
            ? node.property.type === "Literal" ? String(node.property.value) : null
            : node.property.name;
          if (name && INPUT_READS.has(name)) return report(node.property, name);
          if (name && EVENT_READS.has(name) && rootIsParam(node.object)) return report(node.property, name);
          if (node.computed && name === null && rootIsParam(node.object)) return report(node.property, "[computed]");
        }
        if ((node.type === "CallExpression" || node.type === "NewExpression") && node.callee) {
          const c = node.callee;
          const name = c.type === "Identifier" ? c.name : c.type === "MemberExpression" && !c.computed ? c.property.name : null;
          if (name && INPUT_CALLS.has(name)) return report(c, name);
        }
        if (node.type === "ObjectPattern") {
          for (const p of node.properties) {
            if (p.type !== "Property" || p.computed) continue;
            const k = p.key.type === "Identifier" ? p.key.name : null;
            if (k && (INPUT_READS.has(k) || (inParams && EVENT_READS.has(k))))
              context.report({ node: p.key, messageId: "propsReadsInput", data: { read: k } });
          }
        }
        for (const key of Object.keys(node)) {
          if (key === "parent") continue;
          const child = node[key];
          if (Array.isArray(child)) child.forEach((c) => visit(c, inParams));
          else if (child && typeof child.type === "string") visit(child, inParams);
        }
      };
      fn.params.forEach((p) => visit(p, true));
      visit(fn.body, false);
    }

    /** Submit buttons below a form whose submit goes through ix. */
    function checkFormDoubleCount(element, formProp) {
      const walk = (node) => {
        if (!node) return;
        if (node.type === "JSXElement") {
          const name = jsxElementName(node.openingElement);
          if (name && FORMS.has(name)) return; // a nested form is its own act
          if (name && SUBMIT_BUTTONS.has(name)) {
            const attrs = node.openingElement.attributes;
            const typeAttr = attrs.find((a) => attrName(a) === (name === "Button" ? "htmlType" : "type"));
            const type = typeAttr ? attrStringValue(typeAttr) : name === "button" ? "submit" : undefined;
            if (type === "submit") {
              const counted = spreadsOf(node.openingElement).some(
                (s) => (s.method === "" || s.method === "handlers") && handlerNames(s).includes("onClick")
              );
              if (counted)
                context.report({
                  node: node.openingElement,
                  messageId: "doubleCount",
                  data: { prop: "onClick", el: name, other: `the form's ${formProp}` },
                });
            }
          }
          node.children.forEach(walk);
        } else if (node.type === "JSXFragment") node.children.forEach(walk);
        else if (node.type === "JSXExpressionContainer") walkExpr(node.expression);
      };
      const walkExpr = (e) => {
        if (!e) return;
        if (e.type === "JSXElement" || e.type === "JSXFragment") walk(e);
        else if (e.type === "ConditionalExpression") {
          walkExpr(e.consequent);
          walkExpr(e.alternate);
        } else if (e.type === "LogicalExpression") walkExpr(e.right);
      };
      element.children.forEach(walk);
    }

    // ── element checks ─────────────────────────────────────────────────────

    /** Reports a raw handler `prop` = `value` on element `el` (attribute, object prop, spread or createElement). */
    function checkHandler(el, prop, value, reportNode, attributes, fixFor, shownAs = el) {
      const info = classify(el, prop, attributes);
      if (!info) return false;
      const other = otherEventForward(info.kind, value);
      if (other) {
        context.report({
          node: reportNode,
          messageId: "forwardedOtherEvent",
          data: { ...other, prop, kind: info.kind, el: shownAs, fix: suggestion(info.kind, prop) },
        });
        return true;
      }
      if (exempt(value)) return false;
      const fwd = uncheckedForward(value);
      if (fwd) {
        const descriptor = {
          node: reportNode,
          messageId: "forwardedRaw",
          data: { ...fwd, prop, kind: info.kind, el: shownAs, fix: suggestion(info.kind, prop) },
        };
        // A same-file component that counts this prop itself is the leaf:
        // decided once every component of the file has been read.
        if (/^[A-Z]/.test(el) && shownAs === el) pendingForwards.push({ el, prop, descriptor, at: reportNode });
        else context.report(descriptor);
        return true;
      }
      const fixText = fixFor ? trackedFix(fixFor.attr, prop, info.kind, fixFor.opening) : null;
      context.report({
        node: reportNode,
        messageId: "rawHandler",
        data: { prop, kind: info.kind, el: shownAs, fix: suggestion(info.kind, prop) },
        ...(fixText ? { fix: (fixer) => fixer.replaceText(fixFor.attr, fixText) } : {}),
      });
      return true;
    }

    /** Handlers inside an object a component takes (`menu={{ onClick }}`, `onRow={() => ({ onClick })}`). */
    function checkObjectProp(el, attrNameValue, expr) {
      let obj = expr;
      if (obj && (obj.type === "ArrowFunctionExpression" || obj.type === "FunctionExpression")) {
        obj = obj.body;
        if (obj?.type === "BlockStatement") {
          const ret = obj.body.find((st) => st.type === "ReturnStatement");
          obj = ret?.argument;
        }
      }
      if (!obj || obj.type !== "ObjectExpression") return false;
      const listed = OBJECT_PROP_HANDLERS[attrNameValue] ?? [];
      let reported = false;
      for (const p of obj.properties) {
        const k = propKey(p);
        if (!k || ignore.has(k)) continue;
        const counts = (Object.hasOwn(GLOBAL_PROPS, k) && !GLOBAL_PROPS[k].leaf) || listed.includes(k);
        if (!counts || exempt(p.value)) continue;
        const fwd = uncheckedForward(p.value);
        context.report({
          node: p,
          messageId: fwd ? "forwardedRaw" : "rawHandler",
          data: {
            ...fwd,
            prop: `${attrNameValue}.${k}`,
            kind: GLOBAL_PROPS[k]?.kind ?? "selection",
            el,
            fix: `{ ...ix.handlers(event, { ${k}: handler }) } inside ${attrNameValue}`,
          },
        });
        reported = true;
      }
      return reported;
    }

    /** The props of an inline / same-file object spread, read as attributes. */
    function checkObjectSpread(el, spread, attributes) {
      const obj = constObject(spread.argument);
      if (!obj) return false;
      let reported = false;
      for (const p of obj.properties) {
        const k = propKey(p);
        // An inline object is reported at its property; a same-file const at the spread.
        if (k && checkHandler(el, k, p.value, spread.argument === obj ? p : spread, attributes, null)) reported = true;
      }
      return reported;
    }

    function checkLink(node, el, reportedHandler) {
      if (!LINK_RE.test(el) || reportedHandler) return;
      const attr = node.attributes.find((a) => {
        const n = attrName(a);
        return n === "href" || (el !== "a" && n === "to");
      });
      if (!attr) return;
      if (node.attributes.some((a) => a.type === "JSXSpreadAttribute" && (seam.value(a.argument) || isForwardedParam(a.argument))))
        return;
      context.report({ node, messageId: "rawLink", data: { el, attr: attrName(attr) } });
    }

    function checkHook(node, callee, spec) {
      const report = (v, prop) => {
        if (exempt(v)) return;
        context.report({ node: v, messageId: "hookRaw", data: { callee, prop, kind: spec.kind ?? GLOBAL_PROPS[prop]?.kind ?? "gesture" } });
      };
      const args = node.arguments;
      if (spec.positional !== undefined) {
        const v = args[spec.positional];
        if (v && v.type !== "ObjectExpression") report(v, "handler");
      } else if (spec.last) {
        const v = args[args.length - 1];
        if (v && args.length >= 2 && v.type !== "Literal" && v.type !== "ObjectExpression") report(v, "handler");
      } else {
        let obj = args[0];
        if (spec.spec && obj && (obj.type === "ArrowFunctionExpression" || obj.type === "FunctionExpression")) {
          obj = obj.body?.type === "BlockStatement" ? obj.body.body.find((st) => st.type === "ReturnStatement")?.argument : obj.body;
        }
        if (!obj || obj.type !== "ObjectExpression") return;
        const keys = spec.object ?? spec.spec;
        for (const p of obj.properties) {
          const k = propKey(p);
          if (!k || ignore.has(k)) continue;
          if (keys === "on*" ? /^on[A-Z]/.test(k) : keys.includes(k)) report(p.value, k);
        }
      }
    }

    function listenerEvent(arg) {
      return constString(arg);
    }

    return {
      JSXOpeningElement(node) {
        const el = jsxElementName(node);
        if (!el) return;
        const spreads = spreadsOf(node);
        let reportedHandler = false;

        for (const attr of node.attributes) {
          if (attr.type === "JSXSpreadAttribute") {
            if (!seam.value(attr.argument) && checkObjectSpread(el, attr, node.attributes)) reportedHandler = true;
            continue;
          }
          const name = attrName(attr);
          if (!name) continue;
          if (name === "data-analytics" || name === "data-analytics-reason") {
            context.report({ node: attr, messageId: "optOut", data: { attr: name } });
            continue;
          }
          if (attr.value == null) continue;
          const v = attr.value;
          const expr = v.type === "JSXExpressionContainer" ? v.expression : null;
          if (classify(el, name, node.attributes)) {
            if (checkHandler(el, name, expr ?? v, attr, node.attributes, { attr, opening: node })) reportedHandler = true;
            continue;
          }
          // Handlers inside an object prop of a component.
          if (/^[A-Z]/.test(el) && expr && name !== "style" && checkObjectProp(el, name, expr)) reportedHandler = true;
        }

        checkLink(node, el, reportedHandler);

        const counting = spreads.filter((s) => s.method === "");
        // Two counting ix spreads on one element: two records, two test ids.
        if (counting.length > 1) {
          context.report({ node: counting[1].node, messageId: "doubleCount", data: { prop: "ix(…)", el, other: "another ix(…) spread on it" } });
        } else if (SWITCHES.has(el)) {
          // A switch / checkbox counted through onChange and onClick both.
          const counted = spreads.filter((s) => s.method === "" || s.method === "handlers").flatMap(handlerNames);
          if (counted.includes("onChange") && counted.includes("onClick"))
            context.report({ node, messageId: "doubleCount", data: { prop: "onClick", el, other: "its onChange" } });
        }

        // A text field's onChange through ix(…) records keystrokes.
        for (const s of counting) {
          const names = handlerNames(s);
          for (const prop of ["onChange", "onInput"]) {
            if (names.includes(prop) && isTextField(el, node.attributes))
              context.report({ node: s.node, messageId: "textFieldNeedsField", data: { prop, el } });
          }
        }

        // Caller side of the leaf check: which props reach this element through the seam.
        if (/^[A-Z]/.test(el)) {
          const props = [];
          for (const s of spreads) if (s.method === "" || s.method === "handlers") for (const n of handlerNames(s)) props.push([n, s.node]);
          for (const a of node.attributes) {
            const n = attrName(a);
            const e = a.type === "JSXAttribute" && a.value?.type === "JSXExpressionContainer" ? a.value.expression : null;
            if (n && e && seam.value(e)) props.push([n, a]);
          }
          if (props.length > 0) callers.push({ el, props, at: node });
        }

        if (checkOverflow) {
          const cls = overflowOf(node);
          if (cls && !spreads.some((s) => s.method === "untracked" && untrackedReason(s) === "overflow") && !scrollWired(node)) {
            const passthrough = spreads.some((s) => s.method === "untracked" && untrackedReason(s) === "passthrough");
            if (!passthrough) context.report({ node, messageId: "overflow", data: { cls, el, anchor: anchorAdvice } });
            else if (!innerScrollWired(node)) context.report({ node, messageId: "passthroughUnwired", data: { cls, el } });
          }
        }
      },

      JSXElement(node) {
        const el = jsxElementName(node.openingElement);
        if (!el || !FORMS.has(el)) return;
        const submit = spreadsOf(node.openingElement)
          .filter((s) => s.method === "" || s.method === "handlers")
          .flatMap(handlerNames)
          .find((n) => n === "onFinish" || n === "onSubmit");
        if (submit) checkFormDoubleCount(node, submit);
      },

      AssignmentExpression(node) {
        // el.onclick = f
        const left = node.left;
        if (listenerAllowed || left.type !== "MemberExpression" || left.computed || left.property.type !== "Identifier") return;
        const m = DOM_HANDLER_PROP_RE.exec(left.property.name);
        if (!m || !USER_EVENT_RE.test(m[1])) return;
        const r = node.right;
        if (r.type === "Literal" || (r.type === "Identifier" && r.name === "undefined")) return;
        context.report({ node, messageId: "rawDomHandler", data: { event: left.property.name } });
      },

      CallExpression(node) {
        const s = seam.call(node);
        if (s) {
          checkSeamCall(s);
          return;
        }
        const callee = node.callee;
        // addEventListener("click", …), also through a const name.
        if (callee.type === "MemberExpression" && !callee.computed && callee.property.name === "addEventListener") {
          if (listenerAllowed) return;
          const ev = listenerEvent(node.arguments[0]);
          if (ev !== null && USER_EVENT_RE.test(ev)) context.report({ node, messageId: "rawListener", data: { event: ev } });
          return;
        }
        // createElement("button", { onClick })
        const cname = calleeText(callee);
        if (cname === "createElement" || cname === "React.createElement") {
          const [type, props] = node.arguments;
          const el = type?.type === "Literal" && typeof type.value === "string" ? type.value : type?.type === "Identifier" ? type.name : null;
          const obj = constObject(props);
          if (el && obj) for (const p of obj.properties) {
            const k = propKey(p);
            if (k) checkHandler(el, k, p.value, p, [], null);
          }
          return;
        }
        // cloneElement(child, { onClick }): props added to an element made elsewhere.
        if (cname === "cloneElement" || cname === "React.cloneElement") {
          const [child, props] = node.arguments;
          const obj = constObject(props);
          const shown = `cloneElement(${child ? source.getText(child).slice(0, 30) : ""})`;
          if (obj) for (const p of obj.properties) {
            const k = propKey(p);
            if (k) checkHandler("Component", k, p.value, p, [], null, shown);
          }
          return;
        }
        if (callee.type !== "Identifier") return;
        // Third-party hooks, by their import first.
        const imp = imported.get(callee.name);
        const table = imp && IMPORTED_HOOKS[imp.source];
        if (table) {
          const spec = table[imp.name];
          if (spec) checkHook(node, callee.name, spec);
          return;
        }
        if (Object.hasOwn(HOOK_HANDLERS, callee.name)) {
          checkHook(node, callee.name, { object: HOOK_HANDLERS[callee.name] });
        } else if (Object.hasOwn(HOTKEY_HOOKS, callee.name)) {
          const handler = node.arguments[HOTKEY_HOOKS[callee.name]];
          if (!handler || handler.type === "ObjectExpression") return;
          checkHook(node, callee.name, { positional: HOTKEY_HOOKS[callee.name], kind: "keyboard" });
        }
      },

      "Program:exit"() {
        // The component an element names is the binding in scope there: a
        // nested local component shadowing a top-level one is another leaf.
        for (const { el, prop, descriptor, at } of pendingForwards) {
          if (!leafCounts.get(bindingAt(el, at))?.has(prop)) context.report(descriptor);
        }
        // A caller's ix and the same file's leaf ix on one forwarded prop.
        for (const { el, props, at } of callers) {
          const leaf = leafCounts.get(bindingAt(el, at));
          if (!leaf) continue;
          for (const [prop, at] of props) {
            if (leaf.has(prop))
              context.report({ node: at, messageId: "doubleCount", data: { prop, el, other: `the ix inside <${el}> that wraps its ${prop}` } });
          }
        }
      },
    };
  },
};
