// stapel/no-hardcoded-text — owner rule 2: user-facing text is an i18n key,
// never a literal (frontend-guardrails §2.2, F7).
//
// Two tests, each mechanical:
//
//   (a) option `nonAscii` (on in `canon`): ANY string or template literal, and
//       any JSX text, holding a letter outside ASCII (`\p{L}` minus
//       `[A-Za-z]`), in any position. No prose heuristic: for a product whose
//       copy is not English this alone finds all of it, including error tables
//       and config objects no text position reaches.
//   (b) always: ASCII text that reads as prose in a TEXT POSITION — JSX text
//       and JSX expression children, the copy attributes and props
//       (TEXT_ATTRS), arguments of the text sinks (`toast.*`, `message.*`,
//       `notification.*`) and `document.title = …`; reached only through
//       rendered slots (contextOf): a comparison operand, a `?:` test, a case
//       test or the object of a member access is read, not shown. Under
//       `textPositions: "extended"` also the DEFAULT TEXT of an i18n call
//       (a string argument after the key, `defaultValue` / `defaultMessage`
//       of its options object), when it is ASCII: the resources hold the
//       copy, English too. Non-English defaults are rule 3's
//       (no-cyrillic-source `literals`), not reported twice.
//
// Never reported: import / export sources, object keys, the key and the other
// arguments of the i18n functions (`settings.stapel.i18nFunctions`, default
// `t`, `i18n.t`, `translate`, `formatMessage`) but the default text above,
// class strings, the technical attributes
// (`data-*`, `id`, `key`, `type`, `role`, `name`, `href`, `to`, `src`, …),
// `defineEvent` / `defineMark` metadata, literals matching
// `^[a-z0-9_.:\-/#]+$`; under (b) only, ASCII arguments of `console.*` and
// `new Error(…)`. Resource, mock and test files are scoped off by the preset,
// not by this rule. Option `allowIn` exempts the literals of named top-level
// declarations in matching files (a data table: a character-folding map, the
// server strings the code compares against) — nothing else in those files.
import { stapelSettings } from "../lib/data.js";
import { ALLOW_IN_SCHEMA, allowedDeclarations, inAllowedDeclaration } from "../lib/allow-in.js";

/** Copy attributes and props: their string value is shown to a person. */
export const TEXT_ATTRS = new Set([
  "alt",
  "title",
  "placeholder",
  "label",
  "description",
  "helperText",
  "hint",
  "tooltip",
  "caption",
  "message",
  "emptyText",
  "okText",
  "cancelText",
  "subtitle",
  "subTitle",
  "extra",
  "addonBefore",
  "addonAfter",
  "aria-label",
  "aria-description",
  "aria-placeholder",
  "aria-valuetext",
  "aria-roledescription",
]);

/** The attributes of the classic scope (before `textPositions: "extended"`). */
const CLASSIC_ATTRS = new Set([
  "alt",
  "title",
  "placeholder",
  "aria-label",
  "aria-description",
  "aria-placeholder",
  "aria-valuetext",
  "aria-roledescription",
]);

/** Attributes whose value is never copy. */
const TECHNICAL_ATTRS = new Set([
  "className",
  "class",
  "id",
  "key",
  "type",
  "role",
  "name",
  "href",
  "to",
  "src",
  "srcSet",
  "rel",
  "target",
  "method",
  "action",
  "htmlFor",
  "form",
  "lang",
  "dir",
  "autoComplete",
  "inputMode",
  "pattern",
  "accept",
  "slot",
  "style",
]);

/**
 * Keys of an object literal inside a JSX attribute value whose string is
 * shown (antd `options`, `items`, `rules`, `columns`, `menu`): text positions
 * under `textPositions: "extended"`.
 */
export const TEXT_KEYS = new Set([
  "label",
  "title",
  "subTitle",
  "subtitle",
  "description",
  "message",
  "content",
  "placeholder",
  "tooltip",
  "helperText",
  "emptyText",
  "okText",
  "cancelText",
  "text",
]);

const TEXT_SINKS = new Set(["toast", "message", "notification"]);
const SINK_KEYS = new Set(["content", "message", "description", "title"]);
const DEFAULT_I18N = ["t", "i18n.t", "translate", "formatMessage"];
/** Keys of an i18n call's options object whose value is a default text (i18next plural forms too). */
const DEFAULT_KEY = /^(?:defaultMessage|defaultValue(?:_(?:ordinal_)?(?:zero|one|two|few|many|other))?)$/;
const DECLARERS = new Set(["defineEvent", "defineMark"]);
const TECHNICAL_LITERAL = /^[a-z0-9_.:\-/#]+$/;
const LETTER = /\p{L}/u;
const NON_ASCII_LETTER = /(?![A-Za-z])\p{L}/u;

// Prose = has a letter, and either contains whitespace between word chars or
// is a single word of length ≥ 4. "OK" → not flagged (conservative).
// "Sign in" → flagged. "px" → not flagged.
function looksLikeProse(raw) {
  const s = raw.trim();
  if (s.length < 3) return false;
  if (!LETTER.test(s)) return false;
  if (/^[\d\s.,:;!?%$#@/\\|()[\]{}<>=+*~`^&-]+$/.test(s)) return false;
  if (!/\s/.test(s) && /^[a-z][A-Za-z0-9]*$/.test(s) && s.length < 4) return false;
  // A single camelCase or dotted token is a key or an identifier, not copy.
  if (!/\s/.test(s) && (/^[a-z]+[A-Z][A-Za-z0-9]*$/.test(s) || /^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)+$/.test(s))) return false;
  if (!/\s/.test(s)) {
    const letters = (s.match(/\p{L}/gu) || []).length;
    return letters >= 4 && letters / s.length > 0.6;
  }
  return true;
}

/** In a text position a short capitalised word is copy too: "Yes", "No", "OK", "Add". */
function isCopyWord(raw) {
  return /^[A-Z][A-Za-z]+[.,:!?]?$/.test(raw.trim());
}

function calleeName(callee) {
  if (!callee) return null;
  if (callee.type === "Identifier") return callee.name;
  if (callee.type === "MemberExpression" && !callee.computed && callee.property.type === "Identifier") {
    const head = calleeName(callee.object);
    return head ? `${head}.${callee.property.name}` : callee.property.name;
  }
  if (callee.type === "ThisExpression") return "this";
  return null;
}

/** `toast.success`, `message.error`, `notification.open`: a call whose arguments are shown. */
function isSink(name) {
  return Boolean(name) && name.includes(".") && TEXT_SINKS.has(name.split(".")[0]);
}

function literalText(node) {
  if (node.type === "Literal") return typeof node.value === "string" ? node.value : null;
  if (node.type === "TemplateLiteral") return node.quasis.map((q) => q.value.cooked ?? q.value.raw).join(" ");
  if (node.type === "JSXText") return node.value;
  return null;
}

export default {
  meta: {
    type: "problem",
    subject: "literal",
    docs: {
      description: "Disallow hardcoded user-facing text; use an i18n key.",
    },
    schema: [
      {
        type: "object",
        properties: {
          ignore: { type: "array", items: { type: "string" } },
          nonAscii: { type: "boolean" },
          // "classic" (default): JSX text and string literals of the eight
          // classic attributes. "extended" (on in `canon`): every text
          // position listed in the header.
          textPositions: { enum: ["classic", "extended"] },
          // Named top-level declarations whose literals are data, per file
          // glob: `[{ files, declarations: ["NAME", …] }]` (lib/allow-in.js).
          allowIn: ALLOW_IN_SCHEMA,
        },
        additionalProperties: false,
      },
    ],
    messages: {
      hardcoded:
        'Hardcoded user-facing text "{{text}}". Add an i18n key and render it via t("<key>") instead of a literal. Convention: @stapel/core/llms.txt §i18n.',
      i18nDefault:
        'Default text "{{text}}" in an i18n call. The resources hold the copy in every language, English too; drop the default and add the key to the resources. stapel/no-hardcoded-text',
      nonAscii:
        'Non-ASCII text "{{text}}" in source. Copy lives in the i18n resources (t("<key>")); mock data in a fixtures / mocks file. stapel/no-hardcoded-text',
    },
  },
  create(context) {
    const settings = stapelSettings(context);
    const options = context.options[0] ?? {};
    const ignore = new Set([...(settings.textIgnore ?? []), ...(options.ignore ?? [])]);
    const i18nFns = new Set(settings.i18nFunctions ?? DEFAULT_I18N);
    const nonAscii = options.nonAscii === true;
    const extended = options.textPositions === "extended";
    const allowed = allowedDeclarations(context, options.allowIn);
    const isI18nCall = (call) => {
      const name = call?.type === "CallExpression" ? calleeName(call.callee) : null;
      return Boolean(name) && (i18nFns.has(name) || i18nFns.has(name.slice(name.lastIndexOf(".") + 1)));
    };

    function classicPosition(node) {
      if (node.type !== "Literal") return false;
      let attr = node.parent;
      if (attr?.type === "JSXExpressionContainer") attr = attr.parent;
      return attr?.type === "JSXAttribute" && attr.name?.type === "JSXIdentifier" && CLASSIC_ATTRS.has(attr.name.name);
    }
    const reported = new WeakSet();

    function report(node, text, messageId) {
      if (reported.has(node)) return;
      reported.add(node);
      const literal = text.trim().replace(/\s+/g, " ");
      // `literal`: the whole normalised text, the ratchet's subject (lib/subjects.js).
      context.report({ node, messageId, data: { text: literal.slice(0, 40), literal } });
    }

    /**
     * Walks up from a literal: `{ skip }` for an exempt context, else
     * `{ textPosition, ascii }`. A literal reaches a text position only
     * through slots whose value is rendered: a branch of `?:`, the right side
     * of `&&` / `||` / `??`, a `+` operand, a template expression, an array
     * element, the value of an object's copy key, a type assertion. Any other
     * slot (a comparison operand, a `?:` test, a `switch` case, the object of
     * a member access, a non-sink call argument) is a value the code reads,
     * not one it shows: `blocked`.
     */
    function contextOf(node) {
      let child = node;
      let parent = node.parent;
      let textPosition = false;
      let blocked = false; // the walk crossed a slot whose value is read, not rendered
      let objectText = false; // the value of a copy key (label, title, …) of an object literal
      let ascii = false; // exempt only when the text is ASCII
      let defaultVia = null; // the `defaultValue` / `defaultMessage` property of an i18n call's options
      const result = () => ({ textPosition: textPosition && !blocked, ascii });
      while (parent) {
        switch (parent.type) {
          case "ConditionalExpression":
            if (parent.test === child) blocked = true;
            break;
          case "LogicalExpression":
            if (parent.left === child) blocked = true;
            break;
          case "BinaryExpression":
            if (parent.operator !== "+") blocked = true;
            break;
          case "TemplateLiteral":
          case "ArrayExpression":
          case "ObjectExpression":
          case "SpreadElement":
          case "TSAsExpression":
          case "TSSatisfiesExpression":
          case "TSNonNullExpression":
          case "TSTypeAssertion":
          case "ChainExpression":
            break;
          case "JSXSpreadAttribute":
            textPosition = objectText;
            return result();
          case "ImportDeclaration":
          case "ExportAllDeclaration":
          case "ExportNamedDeclaration":
          case "ImportExpression":
            if (parent.source === child) return { skip: true };
            break;
          case "TSExternalModuleReference":
          case "TSImportType":
          case "TSModuleDeclaration":
            return { skip: true };
          case "Property": {
            if (parent.key === child) return { skip: true };
            // The value of a copy key (label, title, …) is text; an object or
            // array value is structure the walk passes through; any other
            // key's value (`value`, `key`, `status`) is read, not shown.
            const key = parent.key.type === "Identifier" ? parent.key.name : String(parent.key.value);
            const call = parent.parent?.parent;
            if (!parent.computed && DEFAULT_KEY.test(key) && isI18nCall(call) && call.arguments.includes(parent.parent)) {
              defaultVia = parent;
              break;
            }
            const sinkKey =
              call?.type === "CallExpression" && SINK_KEYS.has(key) && isSink(calleeName(call.callee));
            if (sinkKey) textPosition = true;
            else if (!parent.computed && TEXT_KEYS.has(key)) objectText = true;
            else if (!objectText && child.type !== "ObjectExpression" && child.type !== "ArrayExpression") blocked = true;
            break;
          }
          case "MemberExpression":
            if (parent.property === child && parent.computed) return { skip: true };
            // `[…].map(…)`, `"a b".split(" ")`: the object is read.
            blocked = true;
            break;
          case "JSXAttribute": {
            const name = parent.name?.type === "JSXIdentifier" ? parent.name.name : null;
            if (!name) return { skip: true };
            if (TECHNICAL_ATTRS.has(name) || name.startsWith("data-") || /ClassName$/.test(name)) return { skip: true };
            if (TEXT_ATTRS.has(name) || objectText) textPosition = true;
            return result();
          }
          case "JSXExpressionContainer":
            if (parent.parent?.type === "JSXElement" || parent.parent?.type === "JSXFragment") {
              textPosition = true;
              return result();
            }
            break;
          case "CallExpression":
          case "NewExpression": {
            if (parent.callee === child) {
              blocked = true;
              break;
            }
            const name = calleeName(parent.callee);
            if (name) {
              const last = name.slice(name.lastIndexOf(".") + 1);
              if (i18nFns.has(name) || i18nFns.has(last)) {
                // The key is code. A default text — a string argument after
                // the key, or `defaultValue` / `defaultMessage` of an options
                // object — is copy held in code (extended only; non-English
                // defaults are rule 3's, no-cyrillic-source `literals`).
                const isDefault =
                  parent.type === "CallExpression" &&
                  !blocked &&
                  (defaultVia ? defaultVia.parent === child : child !== parent.arguments[0] && child.type !== "ObjectExpression");
                return extended && isDefault ? { textPosition: true, ascii, i18nDefault: true } : { skip: true };
              }
              if (DECLARERS.has(name) || DECLARERS.has(last)) return { skip: true };
              if (parent.type === "CallExpression" && name.startsWith("console.")) ascii = true;
              if (parent.type === "NewExpression" && /Error$/.test(name)) ascii = true;
              const head = name.split(".")[0];
              if (parent.type === "CallExpression" && isSink(name) && child.type !== "ObjectExpression") textPosition = true;
              if (head === "cn" || head === "clsx" || head === "cx" || head === "classnames" || head === "twMerge")
                return { skip: true };
            }
            return result();
          }
          case "AssignmentExpression":
            if (parent.right === child && calleeName(parent.left) === "document.title") textPosition = true;
            return result();
          case "VariableDeclarator":
          case "ReturnStatement":
          case "ExpressionStatement":
          case "ArrowFunctionExpression":
          case "FunctionDeclaration":
          case "FunctionExpression":
          case "Program":
            return result();
          case "TSLiteralType":
          case "TSEnumMember":
            return { textPosition: false, ascii };
          default:
            // UnaryExpression, SwitchCase, IfStatement, …: read, not shown.
            blocked = true;
            break;
        }
        child = parent;
        parent = parent.parent;
      }
      return result();
    }

    function check(node) {
      const text = literalText(node);
      if (text === null || !LETTER.test(text)) return;
      if (ignore.has(text.trim())) return;
      if (inAllowedDeclaration(node, allowed)) return;
      // A template that builds a key (`fontSize.${name}`) is not copy.
      if (node.type === "TemplateLiteral" && node.expressions.length > 0) {
        const shape = node.quasis.map((q) => q.value.cooked ?? q.value.raw).join("x");
        if (/^[A-Za-z0-9_-]+(?:[.:/][A-Za-z0-9_-]+)+$/.test(shape)) return;
      }
      const isJsxText = node.type === "JSXText";
      const where = isJsxText ? { textPosition: true, ascii: false } : contextOf(node);
      if (where.skip) return;
      if (where.i18nDefault) {
        if (!NON_ASCII_LETTER.test(text) && (looksLikeProse(text) || isCopyWord(text))) report(node, text, "i18nDefault");
        return;
      }
      const textPosition = isJsxText || (extended ? where.textPosition : classicPosition(node));
      // A technical literal (`a.b`, `loading...`, `close`) is exempt outside
      // text positions; in one (extended), what is shown is copy.
      if (TECHNICAL_LITERAL.test(text.trim()) && !(extended && textPosition)) return;
      if (nonAscii && NON_ASCII_LETTER.test(text)) {
        report(node, text, "nonAscii");
        return;
      }
      if (!textPosition || where.ascii) return;
      if (looksLikeProse(text) || (extended && isCopyWord(text))) report(node, text, "hardcoded");
    }

    return {
      JSXText: check,
      Literal(node) {
        if (node.regex || typeof node.value !== "string") return;
        if (node.parent?.type === "ExpressionStatement" && node.parent.directive) return;
        check(node);
      },
      TemplateLiteral(node) {
        if (node.parent?.type === "TaggedTemplateExpression") {
          // css`…` / styled.x`…` carry no copy; any other tag is checked.
          const tag = calleeName(node.parent.tag);
          if (tag && /^(?:css|styled|keyframes|createGlobalStyle|injectGlobal|gql|graphql|sql)\b/.test(tag)) return;
        }
        check(node);
      },
    };
  },
};
