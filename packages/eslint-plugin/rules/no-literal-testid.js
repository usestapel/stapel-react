// stapel/no-literal-testid — a test id comes from the interaction seam, never
// from a literal. The seam derives it from the declared event or mark
// (`name`, or `name#key`), emits it only while the provider's `testIds`
// switch is on, and a scenario test locates by the same declaration. A
// literal `data-testid="save"` is an id nothing declares, that ships to
// production, and that no scenario step can name.
//
// Reported, outside test files:
//   - a `data-testid` attribute whose value is a string or template literal
//     (also inside a conditional or `??` / `||`);
//   - a `data-testid` key with such a value in an object literal;
//   - a `testId` / `dataTestId` / `data-test-id` / `data-test` attribute or
//     key with such a value.
// Accepted values: anything taken from a seam call — the documented wrapper
// for components that do not forward a spread id (antd Calendar, Slider,
// Popconfirm):
//   const { "data-testid": id, ...h } = ix(volumeSet, { onChangeComplete });
//   <div data-testid={id}><Slider {...h} /></div>
// — a forwarded parameter (`data-testid={props.testId}`), `testId(def, key)`,
// and every other computed value (it cannot be read; see the docs). A
// same-file `const TID = "save"` behind the value is a literal.
import { isTestPath, projectPath } from "../lib/jsx.js";
import { seamResolver } from "../lib/seam.js";

const NAMES = new Set(["data-testid", "testId", "dataTestId", "data-test-id", "data-test"]);

/** The literal parts of an expression that could become the id. */
function literalOf(expr) {
  if (!expr) return null;
  if (expr.type === "Literal" && typeof expr.value === "string") return expr;
  if (expr.type === "TemplateLiteral") return expr;
  if (expr.type === "ConditionalExpression") return literalOf(expr.consequent) ?? literalOf(expr.alternate);
  if (expr.type === "LogicalExpression") return literalOf(expr.right) ?? literalOf(expr.left);
  if (expr.type === "TSAsExpression" || expr.type === "TSSatisfiesExpression") return literalOf(expr.expression);
  return null;
}

export default {
  meta: {
    type: "problem",
    subject: ["name", "id"],
    docs: {
      description:
        "Disallow literal test ids: data-testid comes from the interaction seam (ix, ix.mark), derived from a declared event or mark.",
    },
    schema: [],
    messages: {
      literal:
        '"{{name}}" is a literal ({{value}}). Test ids come from the seam: {...ix(event, handlers)} or {...ix.mark(mark, key)}. For a component that drops a spread id, put the seam\'s id on a wrapper: const { "data-testid": id, ...h } = ix(…); <div data-testid={id}>…</div>. stapel/no-literal-testid',
    },
  },
  create(context) {
    if (isTestPath(projectPath(context))) return {};
    const seam = seamResolver(context);
    const source = context.sourceCode;

    /** `const TID = "save"` behind an identifier → that literal. */
    function constLiteral(expr) {
      if (expr?.type !== "Identifier") return null;
      const def = seam.variableOf(expr)?.defs[0];
      if (def?.type !== "Variable" || def.parent?.kind !== "const" || def.node.id.type !== "Identifier") return null;
      return literalOf(def.node.init);
    }

    function check(name, valueExpr, node) {
      if (seam.value(valueExpr)) return;
      const lit = literalOf(valueExpr) ?? constLiteral(valueExpr);
      if (!lit) return;
      // `id`: the literal's own value (a template's text with `${…}` kept), the ratchet's subject.
      const id = lit.type === "Literal" ? String(lit.value) : source.getText(lit).slice(1, -1);
      context.report({ node, messageId: "literal", data: { name, value: source.getText(lit).slice(0, 40), id } });
    }

    return {
      JSXAttribute(node) {
        const name = node.name?.type === "JSXIdentifier" ? node.name.name : null;
        if (!name || !NAMES.has(name) || !node.value) return;
        const v = node.value;
        check(name, v.type === "JSXExpressionContainer" ? v.expression : v, node);
      },
      Property(node) {
        if (node.parent?.type !== "ObjectExpression" || node.computed) return;
        const k = node.key.type === "Identifier" ? node.key.name : node.key.type === "Literal" ? String(node.key.value) : null;
        if (!k || !NAMES.has(k)) return;
        check(k, node.value, node);
      },
    };
  },
};
