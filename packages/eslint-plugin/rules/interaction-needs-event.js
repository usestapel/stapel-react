// stapel/interaction-needs-event — frontend-guardrails §3.2 (failure mode F10:
// "analytics as an afterthought — the agent generates interactive UI with no
// events"). Supersedes `clickable-needs-event`, which only knew clicks.
//
// ANY user interaction — press, double-click, context menu, long press, drag
// and drop, swipe/pan/pinch, form submit, a selection control's change or
// toggle, a key bound to an action, a scroll-driven action (load more, pull to
// refresh) — must statically fall into exactly ONE of three outcomes:
//
//   (a) the handler is wrapped — onDrop={tracked(event, props | (e) => props,
//       handler)} (or trackedSubmit(...)); the wrapper name is the static
//       marker. In a hook's options object this is the ONLY outcome.
//   (b) the interaction steps a flow machine — the element is marked
//       data-analytics="flow"; the machine is already auto-instrumented
//       (flow.<id>.<step>), so the funnel emits itself.
//   (c) it is deliberately untracked — data-analytics="none" plus a
//       NON-EMPTY data-analytics-reason="…"; the report (G5) lists it under
//       "explicitly untracked".
//
// WHICH props count is a data table (lib/interactions.js), not branches here.
// The line, with the reasons, is in docs/rules/interaction-needs-event.md.
//
// Everything is checked syntactically (§3.2: "syntactic checkability >
// semantic undecidability"). The check is per-element: one outcome covers all
// of an element's handlers (a tracked onClick covers the same element's
// onDoubleClick — the data-analytics outcomes are per-element anyway).
//
// Decorative/technical handlers are EXEMPT: a handler whose body does nothing
// but call e.stopPropagation() / e.preventDefault() is plumbing, not a user
// act.
//
// `scope` splits the rule for the roll-out: "legacy" is exactly the set
// `clickable-needs-event` shipped (the old id is this rule with scope
// "legacy"), "added" is everything the widening brought in, "all" (default)
// is both.
import { stapelSettings } from "../lib/data.js";
import {
  COMPONENT_ONLY_PROPS,
  COMPONENT_PROPS,
  DOM_CHANGE,
  GLOBAL_PROPS,
  HOOK_HANDLERS,
  HOTKEY_HOOKS,
  componentRow,
} from "../lib/interactions.js";

const DEFAULT_WRAPPERS = ["tracked", "trackedSubmit"];

const DEV_HINT =
  'Choose one: wrap the handler — {{prop}}={tracked(event, props, handler)} (props may be (…args) => props); mark a flow action data-analytics="flow" (the funnel auto-emits); or opt out data-analytics="none" data-analytics-reason="…". Handlers that only call e.stopPropagation()/preventDefault() are exempt.';

function attrName(attr) {
  return attr.type === "JSXAttribute" && attr.name && attr.name.type === "JSXIdentifier"
    ? attr.name.name
    : null;
}

/** Static string value of an attribute, or undefined if dynamic/absent. */
function attrStringValue(attr) {
  const v = attr.value;
  if (v == null) return true; // boolean shorthand `data-analytics`
  if (v.type === "Literal") return v.value;
  if (v.type === "JSXExpressionContainer" && v.expression.type === "Literal")
    return v.expression.value;
  return undefined; // dynamic expression — not statically known
}

/** Dotted JSX element name, or null (namespaced names are not inspected). */
function elementName(nameNode) {
  if (nameNode.type === "JSXIdentifier") return nameNode.name;
  if (nameNode.type === "JSXMemberExpression") {
    const head = elementName(nameNode.object);
    return head ? `${head}.${nameNode.property.name}` : null;
  }
  return null;
}

/** True when `expr` is a call to one of the tracked wrappers. */
function isTrackedCall(expr, wrappers) {
  if (!expr || expr.type !== "CallExpression") return false;
  const callee = expr.callee;
  const name =
    callee.type === "Identifier"
      ? callee.name
      : callee.type === "MemberExpression" &&
          !callee.computed &&
          callee.property.type === "Identifier"
        ? callee.property.name
        : null;
  return Boolean(name && wrappers.has(name));
}

function trackedCallOf(attr, wrappers) {
  const v = attr.value;
  return v && v.type === "JSXExpressionContainer" && isTrackedCall(v.expression, wrappers);
}

/** True if `fn`'s body does nothing but stopPropagation()/preventDefault(). */
function isDecorativeHandler(fn) {
  if (
    !fn ||
    (fn.type !== "ArrowFunctionExpression" && fn.type !== "FunctionExpression")
  )
    return false;
  const isPlumbingCall = (node) =>
    node &&
    node.type === "CallExpression" &&
    node.callee.type === "MemberExpression" &&
    !node.callee.computed &&
    node.callee.property.type === "Identifier" &&
    (node.callee.property.name === "stopPropagation" ||
      node.callee.property.name === "preventDefault");
  const body = fn.body;
  if (body.type === "CallExpression") return isPlumbingCall(body); // implicit return
  if (body.type !== "BlockStatement") return false;
  if (body.body.length === 0) return false;
  return body.body.every(
    (s) => s.type === "ExpressionStatement" && isPlumbingCall(s.expression)
  );
}

/** Static `type` of an <input>: a string, or undefined when dynamic/absent-ly unknown. */
function inputType(attributes) {
  const attr = attributes.find((a) => attrName(a) === "type");
  if (!attr) return "text"; // HTML default
  const v = attrStringValue(attr);
  return typeof v === "string" ? v.toLowerCase() : undefined;
}

export function createInteractionRule({ defaultScope = "all", legacyId = false } = {}) {
  const id = legacyId ? "clickable-needs-event" : "interaction-needs-event";
  return {
    meta: {
      type: "problem",
      ...(legacyId
        ? { deprecated: { message: "Superseded by stapel/interaction-needs-event.", replacedBy: [{ rule: { name: "interaction-needs-event" } }] } }
        : {}),
      docs: {
        description:
          "Require every user-interaction handler (click, drag/drop, gesture, submit, selection change, key action, scroll action) to declare an analytics outcome: tracked() wrapper, data-analytics=\"flow\", or data-analytics=\"none\" with a reason.",
      },
      schema: [
        {
          type: "object",
          properties: {
            scope: { enum: ["all", "legacy", "added"] },
            // Legacy: replaces the global prop set with these (kind "pointer").
            handlers: { type: "array", items: { type: "string" } },
            wrappers: { type: "array", items: { type: "string" } },
            // prop -> kind, valid on every element.
            extraProps: { type: "object", additionalProperties: { type: "string" } },
            // Component name -> { prop -> kind }; merged over the built-in table.
            components: {
              type: "object",
              additionalProperties: { type: "object", additionalProperties: { type: "string" } },
            },
            // Prop names never treated as interactions.
            ignoreProps: { type: "array", items: { type: "string" } },
          },
          additionalProperties: false,
        },
      ],
      messages: {
        needsEvent: `Interactive element: {{prop}} ({{kind}}) has no analytics outcome. ${DEV_HINT} §3.2 stapel/${id}`,
        noneNeedsReason: `data-analytics="none" needs a non-empty data-analytics-reason="…" — the report (G5) lists deliberate opt-outs under "explicitly untracked", so the decision stays visible on review. §3.2 stapel/${id}`,
        hookNeedsEvent:
          "{{callee}}({ {{prop}} }) binds a {{kind}} interaction with no analytics event. A hook options object has no JSX to carry data-analytics, so wrap the handler: {{prop}}: tracked(event, props, handler) — or justify with a described eslint-disable. §3.2 stapel/interaction-needs-event",
      },
    },
    create(context) {
      const settings = stapelSettings(context);
      const opts = context.options[0] ?? {};
      const scope = opts.scope ?? defaultScope;
      const wrappers = new Set(opts.wrappers ?? settings.trackedWrappers ?? DEFAULT_WRAPPERS);
      const legacyHandlers = opts.handlers ?? settings.clickHandlers;
      const globalProps = legacyHandlers
        ? Object.fromEntries(legacyHandlers.map((h) => [h, { kind: "pointer", legacy: true }]))
        : GLOBAL_PROPS;
      const extra = Object.fromEntries(
        Object.entries(opts.extraProps ?? {}).map(([k, v]) => [k, { kind: v }])
      );
      const ignore = new Set(opts.ignoreProps ?? []);
      const componentTable = { ...COMPONENT_PROPS };
      for (const [name, row] of Object.entries(opts.components ?? {}))
        componentTable[name] = { ...(componentTable[name] ?? {}), ...row };
      const inScope = (info) =>
        scope === "all" || (scope === "legacy" ? info.legacy === true : info.legacy !== true);

      /** True when `expr` is a parameter of an enclosing function (or a member of one): a forwarded prop. */
      function isForwardedParam(expr, node) {
        let id = expr;
        while (id && id.type === "MemberExpression" && !id.computed) id = id.object;
        if (!id || id.type !== "Identifier") return false;
        let scope = context.sourceCode.getScope(node);
        while (scope) {
          const v = scope.set.get(id.name);
          if (v) return v.defs.length > 0 && v.defs.every((d) => d.type === "Parameter");
          scope = scope.upper;
        }
        return false;
      }

      /** {kind, legacy} for `prop` on element `el`, or null. */
      function classify(el, prop, attributes) {
        if (ignore.has(prop)) return null;
        const capture = prop.endsWith("Capture");
        const base = capture ? prop.slice(0, -"Capture".length) : prop;
        const mark = (row) =>
          row ? { kind: row.kind, legacy: row.legacy === true && !capture } : null;
        if (extra[base]) return mark(extra[base]);
        const isDom = /^[a-z]/.test(el);
        const row = isDom ? null : componentRow(el, componentTable);
        // Leaf principle: a generic selection/action callback on one of the
        // repo's own components is plumbing; it counts on DOM elements and on
        // components of the explicit table.
        const leafOk = (r) => !r.leaf || isDom || row !== null;
        if (globalProps[base]) return leafOk(globalProps[base]) ? mark(globalProps[base]) : null;
        if (isDom) {
          if (base === "onChange" && el in DOM_CHANGE) {
            if (el === "select") return { kind: "selection", legacy: false };
            const type = inputType(attributes);
            return type !== undefined && DOM_CHANGE.input.has(type)
              ? { kind: "selection", legacy: false }
              : null;
          }
          return null;
        }
        if (COMPONENT_ONLY_PROPS[base])
          return leafOk(COMPONENT_ONLY_PROPS[base]) ? mark(COMPONENT_ONLY_PROPS[base]) : null;
        if (row && Object.hasOwn(row, base)) return { kind: row[base], legacy: false };
        return null;
      }

      function checkHookProperty(callee, prop, kind, valueNode) {
        if (!valueNode) return;
        if (valueNode.type === "Literal" || (valueNode.type === "Identifier" && valueNode.name === "undefined")) return;
        if (isTrackedCall(valueNode, wrappers)) return;
        if (isDecorativeHandler(valueNode)) return;
        context.report({
          node: valueNode,
          messageId: "hookNeedsEvent",
          data: { callee, prop, kind },
        });
      }

      return {
        JSXOpeningElement(node) {
          const el = elementName(node.name);
          if (!el) return;
          const recognised = []; // { attr, prop, info } — every interaction prop
          let dataAnalytics; // undefined = absent; string/true = value; null = dynamic
          let hasReason = false;
          for (const attr of node.attributes) {
            const name = attrName(attr);
            if (!name) continue; // spread attribute — can't inspect
            if (name === "data-analytics") {
              const val = attrStringValue(attr);
              dataAnalytics = val === undefined ? null : val;
            } else if (name === "data-analytics-reason") {
              const val = attrStringValue(attr);
              hasReason = typeof val === "string" && val.trim().length > 0;
            } else if (attr.value != null) {
              const info = classify(el, name, node.attributes);
              if (!info) continue;
              // Merely forwarded to one of the repo's own components: the
              // leaf that finally receives it carries the event.
              const v = attr.value;
              const ownComponent = /^[A-Z]/.test(el) && componentRow(el, componentTable) === null;
              if (
                ownComponent &&
                v.type === "JSXExpressionContainer" &&
                isForwardedParam(v.expression, node)
              )
                continue;
              recognised.push({ attr, prop: name, info });
            }
          }

          const targets = recognised.filter((r) => inScope(r.info));
          if (targets.length === 0) return; // nothing to enforce

          // Dynamic data-analytics value — author took explicit control we
          // can't read statically; don't cry wolf (§3.2 syntactic-only policy).
          if (dataAnalytics === null) return;

          // (b) flow action — the machine auto-emits; satisfied.
          if (dataAnalytics === "flow") return;

          // (c) explicit opt-out — needs a reason.
          if (dataAnalytics === "none") {
            if (!hasReason) context.report({ node, messageId: "noneNeedsReason" });
            return;
          }

          // (a) any recognised handler on the element is a tracked wrapper.
          // (the legacy alias only looks at the handlers it always did)
          if (
            recognised.some(
              (r) => (scope !== "legacy" || r.info.legacy) && trackedCallOf(r.attr, wrappers)
            )
          )
            return;

          // Exempt decorative/technical handlers.
          if (
            targets.every((r) => {
              const v = r.attr.value;
              const fn = v && v.type === "JSXExpressionContainer" ? v.expression : null;
              return isDecorativeHandler(fn);
            })
          )
            return;

          const first = targets[0];
          context.report({
            node,
            messageId: "needsEvent",
            data: { prop: first.prop, kind: first.info.kind },
          });
        },

        CallExpression(node) {
          if (scope === "legacy") return; // hooks are new surface
          const callee = node.callee;
          if (callee.type !== "Identifier") return;
          if (Object.hasOwn(HOOK_HANDLERS, callee.name)) {
            const arg = node.arguments[0];
            if (!arg || arg.type !== "ObjectExpression") return;
            const names = HOOK_HANDLERS[callee.name];
            for (const p of arg.properties) {
              if (p.type !== "Property" || p.computed) continue;
              const key = p.key.type === "Identifier" ? p.key.name : p.key.type === "Literal" ? String(p.key.value) : null;
              if (!key || !names.includes(key) || ignore.has(key)) continue;
              const kind = GLOBAL_PROPS[key]?.kind ?? "gesture";
              checkHookProperty(callee.name, key, kind, p.value);
            }
          } else if (Object.hasOwn(HOTKEY_HOOKS, callee.name)) {
            const handler = node.arguments[HOTKEY_HOOKS[callee.name]];
            if (handler && (handler.type === "ArrowFunctionExpression" || handler.type === "FunctionExpression" || handler.type === "Identifier" || handler.type === "MemberExpression" || handler.type === "CallExpression"))
              checkHookProperty(callee.name, "handler", "keyboard", handler);
          }
        },
      };
    },
  };
}

export default createInteractionRule();
