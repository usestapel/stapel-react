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
// tables (lib/interactions.js), its leaf principle, its forwarded-parameter
// exemption and its decorative-handler exemption. Free-text opt-outs
// (`data-analytics="none"` + a reason) are gone: the four closed reasons of
// `ix.untracked` are the only way to record nothing.
//
// The checks, each with its own message:
//   rawHandler          a counting handler written as an attribute
//   optOut              a data-analytics / data-analytics-reason attribute
//   hookRaw             a gesture / dnd / hotkey hook given raw handlers
//   rawListener         addEventListener(<user event>) outside listenerFiles
//   overflow            a scroll container (overflow-auto / -scroll) with no ix.scroll
//   badReason           ix.untracked with a reason outside the four
//   twoCounting         two handlers in one ix(…) call
//   propsReadsInput     an ix props function reading an input value
//   textFieldNeedsField a text field's onChange through ix(…), not ix.field
//   doubleCount         a form's submit through ix and its submit button's onClick too;
//                       a switch / checkbox with onChange and onClick both through ix
//
// Docs and blind spots: docs/rules/interaction-through-seam.md.
import { stapelSettings } from "../lib/data.js";
import { matchesAny } from "../lib/glob.js";
import { attrName, attrStringValue, jsxElementName, normalizedFilename } from "../lib/jsx.js";
import {
  COMPONENT_PROPS,
  GLOBAL_PROPS,
  HOOK_HANDLERS,
  HOTKEY_HOOKS,
  SEAM_COMPONENT_PROPS,
  STREAM_PROPS,
  componentRow,
  createClassifier,
  isDecorativeHandler,
  isTextField,
} from "../lib/interactions.js";
import { UNTRACKED_REASONS, handlersArg, objectKeys, optionsArg, seamResolver } from "../lib/seam.js";

const ID = "stapel/interaction-through-seam";

export const DEFAULT_LISTENER_FILES = ["**/analytics/**", "**/hooks/use*.{ts,tsx}"];

/** DOM event names `addEventListener` must not bind outside the seam. */
const USER_EVENT_RE =
  /^(?:click|dblclick|auxclick|contextmenu|pointer\w+|mouse(?:down|up)|touch\w+|key\w+|wheel|scroll|drag\w*|drop)$/;

const OVERFLOW_CLASS_RE = /^(?:.*:)?!?overflow-(?:x-|y-)?(?:auto|scroll)!?$/;
const OVERFLOW_STYLE_KEYS = new Set(["overflow", "overflowX", "overflowY"]);

/** Reads of these inside a props function are user input. */
const INPUT_READS = new Set(["value", "target", "currentTarget", "clipboardData", "dataTransfer", "textContent", "innerText"]);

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
    messages: {
      rawHandler: `"{{prop}}" ({{kind}}) on <{{el}}> is a raw handler: it records no analytics event and carries no test id. Write {{fix}}. ${ID}`,
      optOut: `"{{attr}}" is not an outcome any more: record nothing through ix.untracked(mark, reason, handlers) with reason "typing" | "stream" | "passthrough" | "overflow", or a flow step through ix.flow(mark, handlers). ${ID}`,
      hookRaw: `"{{callee}}" binds "{{prop}}" ({{kind}}) raw. Pass ix.handlers(event, { {{prop}}: handler }) as the options (or its member for a positional handler). ${ID}`,
      rawListener: `addEventListener("{{event}}") binds a user event outside the seam. Use a JSX handler through ix, or move the listener into a hook file (option listenerFiles). ${ID}`,
      overflow: `"{{cls}}" makes <{{el}}> a scroll container that records nothing. Spread {...ix.scroll(event)} on it, or {...ix.untracked(mark, "overflow", {})} when its scrolling is not worth recording. ${ID}`,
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
    const filename = normalizedFilename(context);
    const listenerFiles = opts.listenerFiles ?? settings.listenerFiles ?? DEFAULT_LISTENER_FILES;
    const listenerAllowed = matchesAny(filename, listenerFiles);
    const streams = opts.streams !== false;
    const checkOverflow = opts.overflow !== false;
    const seam = seamResolver(context);
    const source = context.sourceCode;

    const extra = Object.fromEntries(Object.entries(opts.extraProps ?? {}).map(([k, v]) => [k, { kind: v }]));
    const ignore = new Set(opts.ignoreProps ?? []);
    const componentTable = { ...COMPONENT_PROPS };
    for (const [name, row] of Object.entries(SEAM_COMPONENT_PROPS))
      componentTable[name] = { ...(componentTable[name] ?? {}), ...row };
    for (const [name, row] of Object.entries(opts.components ?? {}))
      componentTable[name] = { ...(componentTable[name] ?? {}), ...row };
    const classifyBase = createClassifier({ globalProps: GLOBAL_PROPS, extra, ignore, componentTable });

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

    function isForwardedParam(expr) {
      let id = expr;
      while (id && id.type === "MemberExpression" && !id.computed) id = id.object;
      if (!id || id.type !== "Identifier") return false;
      const v = seam.variableOf(id);
      return Boolean(v && v.defs.length > 0 && v.defs.every((d) => d.type === "Parameter"));
    }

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

    /** Handler names a seam call passes, from its literal handlers object. */
    function handlerNames(s) {
      if (s.method === "scroll") return ["onScroll"];
      return [...objectKeys(handlersArg(s)).keys()];
    }

    function untrackedReason(s) {
      const r = s.node.arguments[1];
      return r && r.type === "Literal" && typeof r.value === "string" ? r.value : null;
    }

    /** `tracked(e, p, h)` exactly → the autofix text, or null. */
    function trackedFix(attr, prop, opening) {
      const v = attr.value;
      if (!v || v.type !== "JSXExpressionContainer") return null;
      const c = v.expression;
      if (c.type !== "CallExpression" || c.callee.type !== "Identifier" || c.callee.name !== "tracked") return null;
      if (c.arguments.length !== 3 || c.arguments.some((a) => a.type === "SpreadElement")) return null;
      // Only when an `ix` is in scope: the fix must not introduce an unbound name.
      const scope = source.getScope(opening);
      let s = scope;
      let bound = false;
      while (s && !bound) {
        const variable = s.set.get("ix");
        if (variable && variable.defs.length > 0) bound = true;
        s = s.upper;
      }
      if (!bound) return null;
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
      if (s.method === "") {
        const h = handlersArg(s);
        if (h && h.type === "ObjectExpression") {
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
      }
      // A props function must not read user input.
      const o = optionsArg(s);
      const props = objectKeys(o).get("props");
      const fn = props?.value;
      if (fn && (fn.type === "ArrowFunctionExpression" || fn.type === "FunctionExpression")) checkPropsFunction(fn);
    }

    function checkPropsFunction(fn) {
      const seen = new Set();
      const visit = (node) => {
        if (!node || typeof node.type !== "string" || seen.has(node)) return;
        seen.add(node);
        if (node.type === "MemberExpression") {
          const name = node.computed
            ? node.property.type === "Literal" ? String(node.property.value) : null
            : node.property.name;
          if (name && INPUT_READS.has(name)) {
            context.report({ node: node.property, messageId: "propsReadsInput", data: { read: name } });
            return;
          }
        }
        if (node.type === "ObjectPattern") {
          for (const p of node.properties) {
            if (p.type !== "Property" || p.computed) continue;
            const k = p.key.type === "Identifier" ? p.key.name : null;
            if (k && INPUT_READS.has(k)) context.report({ node: p.key, messageId: "propsReadsInput", data: { read: k } });
          }
        }
        for (const key of Object.keys(node)) {
          if (key === "parent") continue;
          const child = node[key];
          if (Array.isArray(child)) child.forEach(visit);
          else if (child && typeof child.type === "string") visit(child);
        }
      };
      fn.params.forEach(visit);
      visit(fn.body);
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

    return {
      JSXOpeningElement(node) {
        const el = jsxElementName(node);
        if (!el) return;
        const spreads = spreadsOf(node);

        for (const attr of node.attributes) {
          const name = attrName(attr);
          if (!name) continue;
          if (name === "data-analytics" || name === "data-analytics-reason") {
            context.report({ node: attr, messageId: "optOut", data: { attr: name } });
            continue;
          }
          if (attr.value == null) continue;
          const info = classify(el, name, node.attributes);
          if (!info) continue;
          const v = attr.value;
          const fn = v.type === "JSXExpressionContainer" ? v.expression : null;
          if (fn && fn.type === "JSXEmptyExpression") continue;
          if (fn && (fn.type === "Literal" || (fn.type === "Identifier" && fn.name === "undefined"))) continue;
          // Forwarded to one of the repo's own components: the leaf carries the event.
          const ownComponent = /^[A-Z]/.test(el) && componentRow(el, componentTable) === null;
          if (ownComponent && fn && isForwardedParam(fn)) continue;
          if (isDecorativeHandler(fn)) continue;
          // A value taken from a seam call (`h.onClick` of `const h = ix(…)`).
          if (fn && seam.value(fn)) continue;
          const fixText = trackedFix(attr, name, node);
          context.report({
            node: attr,
            messageId: "rawHandler",
            data: { prop: name, kind: info.kind, el, fix: suggestion(info.kind, name) },
            ...(fixText ? { fix: (fixer) => fixer.replaceText(attr, fixText) } : {}),
          });
        }

        // A text field's onChange through ix(…) records keystrokes.
        if (spreads.length > 0) {
          for (const s of spreads) {
            if (s.method !== "") continue;
            const names = handlerNames(s);
            for (const prop of ["onChange", "onInput"]) {
              if (names.includes(prop) && isTextField(el, node.attributes))
                context.report({ node: s.node, messageId: "textFieldNeedsField", data: { prop, el } });
            }
          }
          // A switch / checkbox counted through onChange and onClick both.
          if (SWITCHES.has(el)) {
            const counted = spreads.filter((s) => s.method === "" || s.method === "handlers").flatMap(handlerNames);
            if (counted.includes("onChange") && counted.includes("onClick"))
              context.report({ node, messageId: "doubleCount", data: { prop: "onClick", el, other: "its onChange" } });
          }
        }

        if (checkOverflow) {
          const cls = overflowOf(node);
          if (
            cls &&
            !spreads.some((s) => s.method === "scroll" || (s.method === "untracked" && untrackedReason(s) === "overflow"))
          )
            context.report({ node, messageId: "overflow", data: { cls, el } });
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

      CallExpression(node) {
        const s = seam.call(node);
        if (s) {
          checkSeamCall(s);
          return;
        }
        const callee = node.callee;
        // addEventListener("click", …)
        if (
          callee.type === "MemberExpression" &&
          !callee.computed &&
          callee.property.name === "addEventListener" &&
          !listenerAllowed
        ) {
          const ev = node.arguments[0];
          if (ev && ev.type === "Literal" && typeof ev.value === "string" && USER_EVENT_RE.test(ev.value))
            context.report({ node, messageId: "rawListener", data: { event: ev.value } });
          return;
        }
        if (callee.type !== "Identifier") return;
        if (Object.hasOwn(HOOK_HANDLERS, callee.name)) {
          const arg = node.arguments[0];
          if (!arg || arg.type !== "ObjectExpression") return; // ix.handlers(…) or a variable
          const names = HOOK_HANDLERS[callee.name];
          for (const p of arg.properties) {
            if (p.type !== "Property" || p.computed) continue;
            const key = p.key.type === "Identifier" ? p.key.name : p.key.type === "Literal" ? String(p.key.value) : null;
            if (!key || !names.includes(key) || ignore.has(key)) continue;
            const v = p.value;
            if (v.type === "Literal" || (v.type === "Identifier" && v.name === "undefined")) continue;
            if (seam.value(v) || isDecorativeHandler(v)) continue;
            context.report({
              node: v,
              messageId: "hookRaw",
              data: { callee: callee.name, prop: key, kind: GLOBAL_PROPS[key]?.kind ?? "gesture" },
            });
          }
        } else if (Object.hasOwn(HOTKEY_HOOKS, callee.name)) {
          const handler = node.arguments[HOTKEY_HOOKS[callee.name]];
          if (!handler || handler.type === "Literal" || handler.type === "ObjectExpression") return;
          if (seam.value(handler) || isDecorativeHandler(handler)) return;
          context.report({ node: handler, messageId: "hookRaw", data: { callee: callee.name, prop: "handler", kind: "keyboard" } });
        }
      },
    };
  },
};
