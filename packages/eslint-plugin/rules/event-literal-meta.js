// stapel/event-literal-meta — frontend-guardrails §3.1. defineEvent() must be
// called with a LITERAL object so the static extractor (gen:events, ts-morph/
// AST) can project it into events.json — the single source the lint (G4) and
// the report (G5) read. A dynamic definition is not "wrong" at runtime; it is
// INVISIBLE to the registry and reports, so the whole typed-analytics layer
// silently loses that event. This rule keeps definitions statically
// extractable: the argument is an object literal, `name`/`description` are
// string literals, and every prop is built with a prop.* builder.
import { stapelSettings } from "../lib/data.js";

const DEFAULT_DEFINERS = ["defineEvent"];
const DEFAULT_PROP_BUILDER = "prop"; // prop.string/number/boolean/oneOf

const CATALOG =
  "gen:events extracts events.json from these literals — keep it static or the event never reaches the registry/reports.";

function isStringLiteral(node) {
  return node && node.type === "Literal" && typeof node.value === "string";
}

function objProp(objExpr, key) {
  for (const p of objExpr.properties) {
    if (
      p.type === "Property" &&
      !p.computed &&
      ((p.key.type === "Identifier" && p.key.name === key) ||
        (p.key.type === "Literal" && p.key.value === key))
    )
      return p;
  }
  return null;
}

/** True if `node` is a `prop.<builder>(...)` call. */
function isPropBuilderCall(node, builderName) {
  return (
    node &&
    node.type === "CallExpression" &&
    node.callee.type === "MemberExpression" &&
    !node.callee.computed &&
    node.callee.object.type === "Identifier" &&
    node.callee.object.name === builderName &&
    node.callee.property.type === "Identifier"
  );
}

export default {
  meta: {
    type: "problem",
    docs: {
      description:
        "Require defineEvent() to be called with a literal object (literal name/description, prop.* builders) so the event registry stays statically extractable.",
    },
    schema: [
      {
        type: "object",
        properties: {
          definers: { type: "array", items: { type: "string" } },
          propBuilder: { type: "string" },
          // The interaction-seam checks (on in `canon`): defineMark is a
          // declarer too, a declarer is only ever called directly (never
          // aliased into a variable, passed as a value or re-exported under
          // another name), `name` is required, the prop name `kind` is
          // reserved (the seam puts the interaction kind there), and a mark
          // declares no props.
          seam: { type: "boolean" },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      notObject:
        "defineEvent() needs a literal object argument, got a dynamic value. " +
        CATALOG +
        " §3.1 stapel/event-literal-meta",
      dynamicName:
        'defineEvent `name` must be a string literal (e.g. "pricing.plan.selected"), not a computed value. ' +
        CATALOG +
        " §3.1 stapel/event-literal-meta",
      missingDescription:
        "defineEvent `description` must be a string literal — it is the registry/report copy for this event. " +
        CATALOG +
        " §3.1 stapel/event-literal-meta",
      dynamicProps:
        "defineEvent `props` must be a literal object of prop.* builders. " +
        CATALOG +
        " §3.1 stapel/event-literal-meta",
      indirect:
        '"{{name}}" used other than as a direct call. The static extractor (stapel-events) reads only direct calls of a declarer: call it, do not alias, pass or re-export it under another name. §3.1 stapel/event-literal-meta',
      missingName:
        '"{{name}}" needs a literal `name`. ' + CATALOG + " §3.1 stapel/event-literal-meta",
      reservedKind:
        '"kind" is a reserved prop name: the interaction seam sends the interaction kind under it. Rename the prop. §3.1 stapel/event-literal-meta',
      markProps:
        '"defineMark" declares no props: a mark records nothing, it only names an element for tests. Use defineEvent for something that records. §3.1 stapel/event-literal-meta',
      dynamicProp:
        'defineEvent prop "{{prop}}" must use a prop.* builder (e.g. prop.oneOf(["a","b"], "…")), not a dynamic value — otherwise the extractor cannot read its meta. ' +
        CATALOG +
        " §3.1 stapel/event-literal-meta",
    },
  },
  create(context) {
    const settings = stapelSettings(context);
    const definers = new Set(
      context.options[0]?.definers ?? settings.eventDefiners ?? DEFAULT_DEFINERS
    );
    const builder = context.options[0]?.propBuilder ?? DEFAULT_PROP_BUILDER;
    const seam = context.options[0]?.seam === true;
    if (seam) definers.add("defineMark");
    const isMark = (callee) =>
      (callee.type === "Identifier" && (callee.name === "defineMark" || markAliases.has(callee.name))) ||
      (callee.type === "MemberExpression" && !callee.computed && callee.property.name === "defineMark");
    const markAliases = new Set();
    const declarerNames = new Set(definers);

    function isDefiner(callee) {
      if (callee.type === "Identifier") return definers.has(callee.name);
      if (
        callee.type === "MemberExpression" &&
        !callee.computed &&
        callee.property.type === "Identifier"
      )
        return definers.has(callee.property.name);
      return false;
    }

    return {
      ImportSpecifier(node) {
        if (!seam) return;
        const imported = node.imported.type === "Identifier" ? node.imported.name : String(node.imported.value);
        if (!declarerNames.has(imported) || node.local.name === imported) return;
        definers.add(node.local.name);
        if (imported === "defineMark") markAliases.add(node.local.name);
      },
      ExportSpecifier(node) {
        if (!seam) return;
        const local = node.local.type === "Identifier" ? node.local.name : String(node.local.value);
        const exported = node.exported.type === "Identifier" ? node.exported.name : String(node.exported.value);
        if ((declarerNames.has(local) || definers.has(local)) && exported !== local)
          context.report({ node, messageId: "indirect", data: { name: local } });
      },
      Identifier(node) {
        if (!seam || !definers.has(node.name)) return;
        const parent = node.parent;
        if (!parent) return;
        if (parent.type === "CallExpression" && parent.callee === node) return;
        if (parent.type === "MemberExpression" && parent.property === node && !parent.computed) {
          if (parent.parent?.type === "CallExpression" && parent.parent.callee === parent) return;
        }
        if (
          parent.type === "ImportSpecifier" ||
          parent.type === "ImportDefaultSpecifier" ||
          parent.type === "ImportNamespaceSpecifier" ||
          parent.type === "ExportSpecifier"
        )
          return;
        if (parent.type === "Property" && parent.key === node && !parent.computed && !parent.shorthand) return;
        if (parent.type === "MemberExpression" && parent.property === node && !parent.computed) return;
        if (parent.type.startsWith("TS")) return; // typeof defineEvent, type positions
        // A declaration of a local with the same name is a shadow, not a use.
        if ((parent.type === "VariableDeclarator" || parent.type === "FunctionDeclaration") && parent.id === node) return;
        context.report({ node, messageId: "indirect", data: { name: node.name } });
      },
      CallExpression(node) {
        if (!isDefiner(node.callee)) return;
        const arg = node.arguments[0];
        if (!arg || arg.type !== "ObjectExpression") {
          context.report({ node: arg ?? node, messageId: "notObject" });
          return;
        }

        const nameProp = objProp(arg, "name");
        if (seam && !nameProp) {
          const callee = node.callee.type === "Identifier" ? node.callee.name : node.callee.property.name;
          context.report({ node: arg, messageId: "missingName", data: { name: callee } });
        }
        if (seam && isMark(node.callee) && objProp(arg, "props")) {
          context.report({ node: objProp(arg, "props"), messageId: "markProps" });
        }
        if (nameProp && !isStringLiteral(nameProp.value)) {
          context.report({ node: nameProp.value, messageId: "dynamicName" });
        }

        const descProp = objProp(arg, "description");
        if (descProp && !isStringLiteral(descProp.value)) {
          context.report({ node: descProp.value, messageId: "missingDescription" });
        }

        const propsProp = objProp(arg, "props");
        if (propsProp) {
          const propsVal = propsProp.value;
          if (propsVal.type !== "ObjectExpression") {
            context.report({ node: propsVal, messageId: "dynamicProps" });
          } else {
            for (const p of propsVal.properties) {
              if (p.type !== "Property" || p.computed) {
                context.report({ node: p, messageId: "dynamicProps" });
                continue;
              }
              if (seam && ((p.key.type === "Identifier" && p.key.name === "kind") || (p.key.type === "Literal" && p.key.value === "kind"))) {
                context.report({ node: p.key, messageId: "reservedKind" });
              }
              if (!isPropBuilderCall(p.value, builder)) {
                const key =
                  p.key.type === "Identifier"
                    ? p.key.name
                    : p.key.type === "Literal"
                      ? String(p.key.value)
                      : "?";
                context.report({
                  node: p.value,
                  messageId: "dynamicProp",
                  data: { prop: key },
                });
              }
            }
          }
        }
      },
    };
  },
};
