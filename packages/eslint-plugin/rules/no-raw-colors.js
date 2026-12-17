// stapel/no-raw-colors — frontend-guardrails §2.2.
// Raw colours (hex/rgb/hsl/named) in styled surfaces, and Tailwind arbitrary
// values that embed a colour, are the cheapest token for an LLM to hardcode
// (§F7). Hex is born in exactly one place — the ramps — and everything above
// references tokens. Message teaches the one right way + points at the catalog.
import { loadTokenCatalog, stapelSettings } from "../lib/data.js";
import { isDefaultSkin, normalizedFilename } from "../lib/jsx.js";
import {
  hasColorSyntax,
  isColorProperty,
  isNamedColorValue,
  findArbitraryColor,
  matchRampRef,
} from "../lib/colors.js";

const LLMS = "@stapel/tokens/llms.txt §colors";

const CSS_TAGS = new Set([
  "css",
  "styled",
  "createGlobalStyle",
  "keyframes",
  "injectGlobal",
]);

function isCssTag(tag) {
  if (!tag) return false;
  if (tag.type === "Identifier") return CSS_TAGS.has(tag.name);
  // styled.div`...`, styled(Comp)`...`
  if (tag.type === "MemberExpression" && tag.object?.name === "styled")
    return true;
  if (tag.type === "CallExpression" && tag.callee?.name === "styled")
    return true;
  return false;
}

/** name of a className-ish JSX attribute */
function isClassNameAttr(name) {
  return name === "className" || name === "class";
}

/**
 * JSX attributes whose value is a colour: SVG paint and stop/flood/lighting
 * colours (camelCase as React writes them, kebab as raw SVG does) and the
 * colour-named props components take (`color`, `bgColor`, `*Color`).
 */
const COLOR_ATTR_RE =
  /^(?:color|colour|bgColor|bgcolor|fill|stroke|stop-color|flood-color|lighting-color)$|Color$/;

/** Attribute values that name a relationship, not a colour. */
const PAINT_KEYWORDS = new Set([
  "none",
  "currentcolor",
  "transparent",
  "inherit",
  "initial",
  "unset",
  "revert",
  "context-fill",
  "context-stroke",
]);

/**
 * antd's preset palette keys (`<Tag color="green">`): theme-derived presets,
 * not raw CSS. Exempt only on a COMPONENT's colour prop — on an intrinsic
 * element (`<path fill="green">`) the word is a raw CSS colour.
 */
const ANTD_PRESET_COLORS = new Set([
  "blue", "purple", "cyan", "green", "magenta", "pink", "red", "orange",
  "yellow", "volcano", "geekblue", "lime", "gold",
]);

const WHOLE_HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const WHOLE_COLOR_FN = /^(?:rgba?|hsla?|oklch|oklab|lab|lch|color-mix)\s*\(.*\)$/is;

/** True when the whole string is one colour. */
function isWholeColor(value) {
  const v = value.trim();
  return WHOLE_HEX.test(v) || WHOLE_COLOR_FN.test(v);
}

/** A template literal's text with each `${…}` as `0` (`rgba(${r}, 0, 0, .5)` → a colour). */
function templateShape(tpl) {
  return tpl.quasis.map((q) => q.value.cooked ?? q.value.raw).join("0").trim();
}

/** Canvas 2D context properties whose value is a colour. */
const CANVAS_COLOR_PROPS = new Set(["fillStyle", "strokeStyle", "shadowColor"]);

/** Attributes whose string is an address or a key, never a colour (`href="#add"`). */
const NON_COLOR_ATTRS = /^(?:href|to|id|key|src|name|htmlFor|data-.*|aria-.*)$/;

function isExemptPosition(node) {
  const parent = node.parent;
  if (!parent) return false;
  if (parent.type === "Property" && parent.key === node) return true;
  if (parent.type === "ImportDeclaration" || parent.type === "ExportNamedDeclaration" || parent.type === "ExportAllDeclaration") return true;
  let attr = parent;
  if (attr.type === "JSXExpressionContainer") attr = attr.parent;
  if (attr?.type === "JSXAttribute" && attr.name?.type === "JSXIdentifier" && NON_COLOR_ATTRS.test(attr.name.name)) return true;
  return false;
}

export default {
  meta: {
    type: "problem",
    subject: { rawColor: "color", rawColorAttribute: ["attr", "color"], arbitraryColor: "color", arbitraryInterpolation: "color", rawRamp: "value" },
    docs: {
      description:
        "Disallow raw colour literals and Tailwind arbitrary colour values; use design tokens.",
    },
    schema: [
      {
        type: "object",
        properties: {
          /**
           * Scan className / class strings for arbitrary colours. Default
           * true. The `tailwind` preset sets false: there
           * `stapel/tailwind-token-classes` owns every class string (more
           * contexts, the full manifest), and one defect gets one report.
           */
          classNames: { type: "boolean" },
          /** Check colour-valued JSX attributes (SVG fill/stroke/stop-color, `*Color` props). Default true. */
          jsxColorAttributes: { type: "boolean" },
          /**
           * Any string or template literal that IS a colour as a whole — hex
           * 3/4/6/8, rgb(a)/hsl(a)/oklch/oklab/lab/lch/color-mix — in any
           * position: canvas paint, chart options, theme overrides. Default
           * false; on in `canon`.
           */
          anywhere: { type: "boolean" },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      rawColor:
        'Raw colour "{{value}}". Use a token: in TS — cssVar("{{suggest}}"), in CSS — var(--stapel-{{suggest}}), in Tailwind — a token utility (e.g. bg-surface). Hex is born only in ramps. Catalog: ' +
        LLMS,
      arbitraryColor:
        'Tailwind arbitrary colour "[{{value}}]". Use a token utility (e.g. bg-surface / text-text) instead of a raw value in [...]. Catalog: ' +
        LLMS,
      arbitraryInterpolation:
        'Tailwind arbitrary value built by interpolation ("{{value}}"). The JIT scanner sees the literal source text, not the resolved value, so no utility is emitted — works in dev, breaks in prod. Use a static token utility. Catalog: ' +
        LLMS,
      rawColorAttribute:
        'Raw colour "{{value}}" in `{{attr}}`. An SVG or component colour follows the theme only through a token: fill="currentColor" with a text-* utility, or a cssVar("<role>") / var(--stapel-<role>) value. Catalog: ' +
        LLMS,
      rawRamp:
        'Raw ramp reference "{{value}}". Ramps ({{ramp}}.*) are L1 and not for component code — reference a token instead. Catalog: ' +
        LLMS,
    },
  },
  create(context) {
    const reported = new WeakSet();
    const report = context.report.bind(context);
    context = Object.create(context, {
      report: {
        value(descriptor) {
          if (descriptor.node) {
            if (reported.has(descriptor.node)) return;
            reported.add(descriptor.node);
          }
          report(descriptor);
        },
      },
    });
    const settings = stapelSettings(context);
    const catalog = loadTokenCatalog(settings);
    const ramps = catalog.ramps;
    const options = context.options[0] ?? {};
    const scanClassNames = options.classNames !== false;
    const anywhere = options.anywhere === true;
    // In a default skin `stapel/no-skin-color-literal` owns colour props (with
    // its reasoned-marker escape); checking them here too would make one
    // defect two reports.
    const scanColorAttrs =
      options.jsxColorAttributes !== false && !isDefaultSkin(normalizedFilename(context));

    function checkColorAttribute(node, name) {
      const val = node.value;
      let raw = null;
      let target = val;
      if (val?.type === "Literal" && typeof val.value === "string") raw = val.value;
      else if (val?.type === "JSXExpressionContainer") {
        const e = val.expression;
        target = e;
        if (e.type === "Literal" && typeof e.value === "string") raw = e.value;
        else if (e.type === "TemplateLiteral") raw = e.quasis.map((q) => q.value.cooked ?? q.value.raw).join(" ");
      }
      if (raw === null) return;
      const v = raw.trim();
      if (PAINT_KEYWORDS.has(v.toLowerCase()) || /^url\(/i.test(v) || /^var\(/i.test(v)) return;
      const element = node.parent?.name;
      const isComponent =
        element &&
        (element.type === "JSXMemberExpression" ||
          (element.type === "JSXIdentifier" && /^[A-Z]/.test(element.name)));
      if (isComponent && ANTD_PRESET_COLORS.has(v.toLowerCase())) return;
      if (hasColorSyntax(v) || isNamedColorValue(v)) {
        context.report({
          node: target,
          messageId: "rawColorAttribute",
          data: { value: v.slice(0, 40), attr: name, color: v },
        });
      }
    }

    function reportColorValue(node, raw) {
      context.report({
        node,
        messageId: "rawColor",
        data: { value: String(raw).slice(0, 40), suggest: "brand", color: String(raw) },
      });
    }

    // Style objects: JSX style={{...}} and any object literal property whose
    // key is a colour property with a raw colour value.
    function checkStyleProperty(prop) {
      if (prop.type !== "Property" || prop.computed) return;
      const key =
        prop.key.type === "Identifier"
          ? prop.key.name
          : prop.key.type === "Literal"
            ? prop.key.value
            : null;
      if (!isColorProperty(key)) return;
      const v = prop.value;
      if (v.type === "Literal" && typeof v.value === "string") {
        if (hasColorSyntax(v.value) || isNamedColorValue(v.value)) {
          reportColorValue(v, v.value);
        }
      } else if (v.type === "TemplateLiteral") {
        for (const q of v.quasis) {
          if (hasColorSyntax(q.value.cooked ?? q.value.raw)) {
            reportColorValue(v, context.sourceCode.getText(v));
            break;
          }
        }
      }
    }

    // className analysis: string literal or template literal.
    function checkClassName(node) {
      if (node.type === "Literal" && typeof node.value === "string") {
        const bad = findArbitraryColor(node.value, ramps);
        if (bad !== null) {
          context.report({
            node,
            messageId: "arbitraryColor",
            data: { value: bad.slice(0, 40), color: bad },
          });
        }
      } else if (node.type === "TemplateLiteral") {
        // Interpolation inside a [...] arbitrary value is JIT-invisible.
        if (interpolationInsideArbitrary(node)) {
          context.report({
            node,
            messageId: "arbitraryInterpolation",
            data: { value: context.sourceCode.getText(node).slice(0, 40), color: context.sourceCode.getText(node) },
          });
          return;
        }
        // Static quasis can still contain bg-[#...] literally.
        for (const q of node.quasis) {
          const bad = findArbitraryColor(q.value.cooked ?? q.value.raw, ramps);
          if (bad !== null) {
            context.report({
              node,
              messageId: "arbitraryColor",
              data: { value: bad.slice(0, 40), color: bad },
            });
            break;
          }
        }
      }
    }

    // True when any `${...}` expression sits inside an unclosed `[` of a
    // Tailwind arbitrary value (e.g. `bg-[${x}]`).
    function interpolationInsideArbitrary(tpl) {
      for (let i = 0; i < tpl.expressions.length; i++) {
        const before = tpl.quasis[i].value.cooked ?? tpl.quasis[i].value.raw;
        const lastOpen = before.lastIndexOf("[");
        const lastClose = before.lastIndexOf("]");
        if (lastOpen > lastClose) return true;
      }
      return false;
    }

    const wholeColorLiterals = [];

    return {
      // Canvas paint (`ctx.fillStyle = "red"`): a colour context, named
      // colours included; armed with `anywhere`.
      AssignmentExpression(node) {
        if (!anywhere) return;
        const left = node.left;
        if (left.type !== "MemberExpression" || left.computed || !CANVAS_COLOR_PROPS.has(left.property.name)) return;
        const v = node.right;
        const raw =
          v.type === "Literal" && typeof v.value === "string"
            ? v.value
            : v.type === "TemplateLiteral"
              ? templateShape(v)
              : null;
        if (raw !== null && (hasColorSyntax(raw) || isNamedColorValue(raw)))
          reportColorValue(v, v.type === "Literal" ? v.value : context.sourceCode.getText(v));
      },

      // Inline style objects, both JSX and plain.
      ObjectExpression(node) {
        for (const prop of node.properties) checkStyleProperty(prop);
      },

      JSXAttribute(node) {
        const name = node.name && node.name.name;
        if (typeof name === "string" && scanColorAttrs && COLOR_ATTR_RE.test(name)) {
          checkColorAttribute(node, name);
          return;
        }
        if (!scanClassNames || !isClassNameAttr(name)) return;
        const val = node.value;
        if (!val) return;
        if (val.type === "Literal") checkClassName(val);
        else if (
          val.type === "JSXExpressionContainer" &&
          (val.expression.type === "Literal" ||
            val.expression.type === "TemplateLiteral")
        ) {
          checkClassName(val.expression);
        }
      },

      TaggedTemplateExpression(node) {
        if (!isCssTag(node.tag)) return;
        for (const q of node.quasi.quasis) {
          const text = q.value.cooked ?? q.value.raw;
          if (hasColorSyntax(text)) {
            reportColorValue(node.quasi, text.trim().slice(0, 40));
            break;
          }
        }
      },

      "Program:exit"() {
        if (!anywhere) return;
        for (const node of wholeColorLiterals) {
          if (reported.has(node)) continue;
          if (isExemptPosition(node)) continue;
          reportColorValue(node, node.type === "Literal" ? node.value : context.sourceCode.getText(node));
        }
      },

      TemplateLiteral(node) {
        if (anywhere && WHOLE_COLOR_FN.test(templateShape(node))) wholeColorLiterals.push(node);
      },

      // Bare raw-ramp string references, e.g. "gray.500".
      Literal(node) {
        if (typeof node.value !== "string") return;
        if (anywhere && isWholeColor(node.value)) wholeColorLiterals.push(node);
        const ramp = matchRampRef(node.value, ramps);
        if (ramp) {
          context.report({
            node,
            messageId: "rawRamp",
            data: { value: node.value, ramp },
          });
        }
      },
    };
  },
};
