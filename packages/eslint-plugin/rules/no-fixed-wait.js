// stapel/no-fixed-wait — an end-to-end test waits for a condition, never for
// a number of milliseconds. A fixed wait is either too short on a loaded CI
// runner (a flake) or too long everywhere else (a slow suite), and it hides
// the condition the test actually depends on.
//
// Reported: `*.waitForTimeout(…)`; `new Promise((r) => setTimeout(r, …))`
// (also `setTimeout(() => r(), …)`); a call of `sleep` / `delay` / `wait`
// with a number literal; `setTimeout` imported from `node:timers/promises`
// (any local name, or `timers.setTimeout` of a namespace import). Wait on a locator (`expect(…).toBeVisible()`), a
// response (`page.waitForResponse`) or the seam's settle (`act`'s
// `settleMs`) instead.
//
// Scope: as e2e-locator-by-id (option `include`).
import { INCLUDE_SCHEMA, inE2eScope } from "../lib/e2e.js";

const SLEEPS = new Set(["sleep", "delay", "wait"]);
const TIMERS_PROMISES = new Set(["timers/promises", "node:timers/promises"]);

function callsParam(fn, name) {
  if (!fn) return false;
  if (fn.type === "Identifier") return fn.name === name;
  if (fn.type !== "ArrowFunctionExpression" && fn.type !== "FunctionExpression") return false;
  const body = fn.body.type === "BlockStatement" ? fn.body.body.map((s) => s.expression).filter(Boolean) : [fn.body];
  return body.some((e) => e.type === "CallExpression" && e.callee.type === "Identifier" && e.callee.name === name);
}

export default {
  meta: {
    type: "problem",
    docs: { description: "In end-to-end tests, wait for a condition, never for a fixed time." },
    schema: [INCLUDE_SCHEMA],
    messages: {
      fixed:
        '"{{what}}" is a fixed wait. Wait for the condition instead: a locator assertion, page.waitForResponse, or the settle of act(…). stapel/no-fixed-wait',
    },
  },
  create(context) {
    if (!inE2eScope(context)) return {};
    // Local names of `setTimeout` from timers/promises, and namespace imports of it.
    const promiseTimers = new Set();
    const timerNamespaces = new Set();
    return {
      ImportDeclaration(node) {
        if (!TIMERS_PROMISES.has(node.source.value)) return;
        for (const s of node.specifiers) {
          if (s.type === "ImportNamespaceSpecifier" || s.type === "ImportDefaultSpecifier") timerNamespaces.add(s.local.name);
          else if (s.type === "ImportSpecifier") {
            const imported = s.imported.type === "Identifier" ? s.imported.name : String(s.imported.value);
            if (imported === "setTimeout") promiseTimers.add(s.local.name);
          }
        }
      },
      CallExpression(node) {
        const c = node.callee;
        if (
          (c.type === "Identifier" && promiseTimers.has(c.name)) ||
          (c.type === "MemberExpression" &&
            !c.computed &&
            c.object.type === "Identifier" &&
            timerNamespaces.has(c.object.name) &&
            c.property.name === "setTimeout")
        ) {
          context.report({ node, messageId: "fixed", data: { what: "setTimeout (timers/promises)" } });
          return;
        }
        if (c.type === "MemberExpression" && !c.computed && c.property.name === "waitForTimeout") {
          context.report({ node, messageId: "fixed", data: { what: "waitForTimeout" } });
          return;
        }
        if (
          c.type === "Identifier" &&
          SLEEPS.has(c.name) &&
          node.arguments.length === 1 &&
          node.arguments[0].type === "Literal" &&
          typeof node.arguments[0].value === "number"
        )
          context.report({ node, messageId: "fixed", data: { what: c.name } });
      },
      NewExpression(node) {
        if (node.callee.type !== "Identifier" || node.callee.name !== "Promise") return;
        const exec = node.arguments[0];
        if (!exec || (exec.type !== "ArrowFunctionExpression" && exec.type !== "FunctionExpression")) return;
        const resolve = exec.params[0];
        if (!resolve || resolve.type !== "Identifier") return;
        const body = exec.body.type === "BlockStatement" ? exec.body.body.map((s) => s.expression).filter(Boolean) : [exec.body];
        const sleeps = body.some(
          (e) =>
            e.type === "CallExpression" &&
            e.callee.type === "Identifier" &&
            e.callee.name === "setTimeout" &&
            callsParam(e.arguments[0], resolve.name)
        );
        if (sleeps) context.report({ node, messageId: "fixed", data: { what: "setTimeout" } });
      },
    };
  },
};
