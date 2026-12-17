// stapel/e2e-locator-by-id — a scenario test acts on an element by its seam
// id (`act(page, event, …)`, `page.getByTestId(tid(event, key))`), never by
// its text, role, label, placeholder, title, coordinates or a CSS selector.
// Copy changes with the language and the designer; the id is the declared
// event, the same one the scenario step names, and acting through it is what
// proves the event was recorded.
//
// Reported:
//   byCopy       `getByText`, `getByRole`, `getByLabel`, `getByPlaceholder`,
//                `getByTitle`, `getByAltText`, `locator(<string>)` and
//                `filter({ hasText | hasNotText | has })` when the chain — or
//                a variable assigned from it in the same scope — receives an
//                action (ACTIONS). A later locator in the chain is the one
//                that acts: `getByRole("dialog").getByTestId(id).click()`
//                scopes by role and acts by id, and passes.
//   selector     a page-level action with a selector string:
//                `page.click("text=Save")`, `page.fill("#email", v)`.
//   literalId    `getByTestId("<literal>")`: an id nothing declares; use the
//                seam's helper `tid(event, key)` (or `act`).
//   coordinates  `page.mouse.click(x, y)` / `dblclick`.
// Asserting on a copy locator (inside `expect(…)`) is allowed: reading the
// text a person sees is the point of an assertion.
//
// Scope: `**/e2e/**`, `**/tests/**/*.spec.*`, `*.e2e.*`, `**/playwright/**`,
// `**/tests-e2e/**` (option `include`). Blind spots: docs/rules/e2e-locator-by-id.md.
import { INCLUDE_SCHEMA, inE2eScope } from "../lib/e2e.js";

const BY_COPY = new Set(["getByText", "getByRole", "getByLabel", "getByPlaceholder", "getByTitle", "getByAltText"]);
const LOCATORS = new Set([...BY_COPY, "getByTestId", "locator", "frameLocator"]);
const ACTIONS = new Set([
  "click", "dblclick", "fill", "type", "press", "pressSequentially", "check", "uncheck",
  "hover", "tap", "dragTo", "selectOption", "setInputFiles", "focus", "dispatchEvent", "clear", "selectText",
]);
/** Locator actions that never take a string first: a string there is a page-level selector. */
const NO_STRING_ACTIONS = new Set(["click", "dblclick", "check", "uncheck", "hover", "tap", "focus", "clear", "selectText"]);
const COPY_FILTER_KEYS = new Set(["hasText", "hasNotText", "has", "hasNot"]);

function methodName(call) {
  const c = call.callee;
  return c.type === "MemberExpression" && !c.computed && c.property.type === "Identifier" ? c.property.name : null;
}

const isStringish = (a) => Boolean(a) && ((a.type === "Literal" && typeof a.value === "string") || a.type === "TemplateLiteral");

/** True when `filter(…)` narrows by copy. */
function filtersByCopy(call) {
  const o = call.arguments[0];
  return (
    o?.type === "ObjectExpression" &&
    o.properties.some(
      (p) => p.type === "Property" && !p.computed && p.key.type === "Identifier" && COPY_FILTER_KEYS.has(p.key.name)
    )
  );
}

/** The action a chain starting at `node` ends in, or null; null too when a later locator takes over. */
function actionOf(node) {
  let cur = node;
  for (;;) {
    let parent = cur.parent;
    if (parent?.type === "AwaitExpression" || parent?.type === "TSNonNullExpression") {
      cur = parent;
      parent = cur.parent;
    }
    if (!parent || parent.type !== "MemberExpression" || parent.object !== cur) return null;
    const call = parent.parent;
    if (!call || call.type !== "CallExpression" || call.callee !== parent) return null;
    const name = parent.property.type === "Identifier" ? parent.property.name : null;
    if (name && ACTIONS.has(name)) return name;
    if (name && LOCATORS.has(name)) return null;
    if (name === "filter" && filtersByCopy(call)) return null;
    cur = call;
  }
}

/** The outermost call of the locator chain that starts at `node`. */
function chainTop(node) {
  let cur = node;
  for (;;) {
    const parent = cur.parent;
    if (parent?.type !== "MemberExpression" || parent.object !== cur) return cur;
    const call = parent.parent;
    if (call?.type !== "CallExpression" || call.callee !== parent) return cur;
    const name = parent.property.type === "Identifier" ? parent.property.name : null;
    if (name && ACTIONS.has(name)) return cur;
    cur = call;
  }
}

export default {
  meta: {
    type: "problem",
    docs: {
      description: "In end-to-end tests, act on elements by their seam test id, never by text, role, label, coordinates or CSS.",
    },
    schema: [INCLUDE_SCHEMA],
    subject: { byCopy: ["method", "target"], selector: ["method", "target"], literalId: "target", coordinates: "method" },
    messages: {
      byCopy:
        '"{{method}}" locates by copy or CSS and then receives .{{action}}(). Act through the seam id: act(page, event, { key }) or page.getByTestId(tid(event, key)). Asserting on text inside expect(…) is fine. stapel/e2e-locator-by-id',
      selector:
        '"{{method}}" acts on the selector "{{selector}}". Act through the seam id: act(page, event, { key }) or page.getByTestId(tid(event, key)). stapel/e2e-locator-by-id',
      literalId:
        'getByTestId("{{id}}") names an id nothing declares. Derive it from the declaration: page.getByTestId(tid(event, key)), or act(page, event, { key }). stapel/e2e-locator-by-id',
      coordinates:
        '"mouse.{{method}}" acts on coordinates, not on an element. Act through the seam id: act(page, event, { key }). stapel/e2e-locator-by-id',
    },
  },
  create(context) {
    if (!inE2eScope(context)) return {};
    const source = context.sourceCode;

    function variableOf(id) {
      let scope = source.getScope(id);
      while (scope) {
        const v = scope.set.get(id.name);
        if (v) return v;
        scope = scope.upper;
      }
      return null;
    }

    /** A same-file `const x = "…"` behind an identifier → its literal, else the node. */
    function resolveString(node) {
      if (node?.type !== "Identifier") return node;
      const def = variableOf(node)?.defs[0];
      if (def?.type === "Variable" && def.parent?.kind === "const" && isStringish(def.node.init)) return def.node.init;
      return node;
    }

    /** The action a locator stored in a variable receives, through its references. */
    function actionThroughVariable(top) {
      let holder = top.parent;
      if (holder?.type === "AwaitExpression") holder = holder.parent;
      let variable = null;
      let declaring = null;
      if (holder?.type === "VariableDeclarator" && holder.id.type === "Identifier" && holder.init) {
        variable = source.getDeclaredVariables(holder)[0];
        declaring = holder.id;
      } else if (holder?.type === "AssignmentExpression" && holder.right && holder.left.type === "Identifier") {
        variable = variableOf(holder.left);
        declaring = holder.left;
      }
      if (!variable) return null;
      for (const ref of variable.references) {
        if (ref.identifier === declaring || ref.isWrite()) continue;
        const action = actionOf(ref.identifier);
        if (action) return action;
      }
      return null;
    }

    return {
      CallExpression(node) {
        const name = methodName(node);
        if (!name) return;
        const obj = node.callee.object;

        // page.mouse.click(x, y)
        if ((name === "click" || name === "dblclick") && obj.type === "MemberExpression" && !obj.computed && obj.property.name === "mouse") {
          context.report({ node: node.callee.property, messageId: "coordinates", data: { method: name } });
          return;
        }

        // page.click("text=Save"), page.fill("#email", v)
        if (ACTIONS.has(name)) {
          const first = resolveString(node.arguments[0]);
          const second = node.arguments[1];
          const pageLevel =
            isStringish(first) &&
            (NO_STRING_ACTIONS.has(name) || (second !== undefined && second.type !== "ObjectExpression" && second.type !== "SpreadElement"));
          if (pageLevel) {
            const selector = first.type === "Literal" ? first.value : source.getText(first);
            context.report({
              node: node.callee.property,
              messageId: "selector",
              data: { method: name, selector: String(selector).slice(0, 40), target: String(selector) },
            });
          }
          return;
        }

        if (name === "getByTestId") {
          const arg = resolveString(node.arguments[0]);
          if (isStringish(arg))
            context.report({
              node: node.arguments[0],
              messageId: "literalId",
              data: {
                id: (arg.type === "Literal" ? arg.value : source.getText(arg)).slice(0, 40),
                target: arg.type === "Literal" ? String(arg.value) : source.getText(arg),
              },
            });
          return;
        }

        if (name === "locator") {
          if (!isStringish(resolveString(node.arguments[0]))) return;
        } else if (name === "filter") {
          if (!filtersByCopy(node)) return;
        } else if (!BY_COPY.has(name)) return;

        const action = actionOf(node) ?? actionThroughVariable(chainTop(node));
        if (action) {
          // The ratchet's subject: the copy or selector the locator reads (lib/subjects.js).
          const first = node.arguments[0] ? resolveString(node.arguments[0]) : null;
          const target = first ? (first.type === "Literal" ? String(first.value) : source.getText(first)) : "";
          context.report({ node: node.callee.property, messageId: "byCopy", data: { method: name, action, target } });
        }
      },
    };
  },
};
