// stapel/e2e-locator-by-id — a scenario test acts on an element by its seam
// id (`act(page, event, …)`, `page.getByTestId(tid(event, key))`), never by
// its text, role, label, placeholder, title or a CSS selector. Copy changes
// with the language and the designer; the id is the declared event, the same
// one the scenario step names, and acting through it is what proves the event
// was recorded.
//
// Reported: `getByText`, `getByRole`, `getByLabel`, `getByPlaceholder`,
// `getByTitle`, `getByAltText` and `locator(<string>)` when the chain — or a
// `const` initialised from it in the same function — receives an action
// (`click`, `dblclick`, `fill`, `type`, `press`, `pressSequentially`, `check`,
// `uncheck`, `hover`, `tap`, `dragTo`, `selectOption`, `setInputFiles`,
// `focus`). Asserting on such a locator (inside `expect(…)`) is allowed:
// reading the text a person sees is the point of an assertion.
//
// Scope: `**/e2e/**`, `*.e2e.*`, `**/playwright/**`, `**/tests-e2e/**`
// (option `include`). Blind spots: docs/rules/e2e-locator-by-id.md.
import { INCLUDE_SCHEMA, inE2eScope } from "../lib/e2e.js";

const BY_COPY = new Set(["getByText", "getByRole", "getByLabel", "getByPlaceholder", "getByTitle", "getByAltText"]);
const ACTIONS = new Set([
  "click", "dblclick", "fill", "type", "press", "pressSequentially", "check", "uncheck",
  "hover", "tap", "dragTo", "selectOption", "setInputFiles", "focus",
]);

function methodName(call) {
  const c = call.callee;
  return c.type === "MemberExpression" && !c.computed && c.property.type === "Identifier" ? c.property.name : null;
}

/** The action a chain starting at `node` ends in, or null. */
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
      description: "In end-to-end tests, act on elements by their seam test id, never by text, role, label or CSS.",
    },
    schema: [INCLUDE_SCHEMA],
    messages: {
      byCopy:
        '"{{method}}" locates by copy or CSS and then receives .{{action}}(). Act through the seam id: act(page, event, { key }) or page.getByTestId(tid(event, key)). Asserting on text inside expect(…) is fine. stapel/e2e-locator-by-id',
    },
  },
  create(context) {
    if (!inE2eScope(context)) return {};
    const source = context.sourceCode;
    return {
      CallExpression(node) {
        const name = methodName(node);
        if (!name) return;
        if (name === "locator") {
          const a = node.arguments[0];
          if (!a || !(a.type === "Literal" && typeof a.value === "string") && a.type !== "TemplateLiteral") return;
        } else if (!BY_COPY.has(name)) return;
        let action = actionOf(node);
        if (!action) {
          const top = chainTop(node);
          let holder = top.parent;
          if (holder?.type === "AwaitExpression") holder = holder.parent;
          if (holder?.type === "VariableDeclarator" && holder.id.type === "Identifier") {
            for (const v of source.getDeclaredVariables(holder)) {
              for (const ref of v.references) {
                if (ref.identifier === holder.id) continue;
                action = actionOf(ref.identifier);
                if (action) break;
              }
            }
          }
        }
        if (action) context.report({ node: node.callee.property, messageId: "byCopy", data: { method: name, action } });
      },
    };
  },
};
