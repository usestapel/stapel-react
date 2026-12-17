// stapel/no-cyrillic-source — fleet-wide English-only source canon (owner
// ruling 2026-08-09; mirrors the Python-side stapel-tools check the
// coordinator is building in parallel). Source is English-only across the
// fleet: identifiers, comments, JSDoc, developer-facing log strings, commit
// messages. Russian UI copy inside translation catalogs is NOT affected —
// so this rule DELIBERATELY never looks at plain string literals (i18n
// values, fixtures whose Cyrillic is the thing under test, and sample
// content are the legitimate case). That is the whole design: because
// string literals are exempt, no path allowlist is needed, and a rule with
// no allowlist is one nobody learns to silence wholesale. (The literal-
// scanning counterpart — no-mixed-script-word — covers the one thing this
// rule leaves alone, and needs no allowlist for the same reason.)
//
// Reports on the LINE the Cyrillic text actually sits on, never collapsed
// onto a block comment's or file-leading JSDoc's opening line. That matters
// for suppressability: a report pinned to a comment's first line can still
// be reached by an `eslint-disable-next-line` placed on the line BEFORE the
// comment starts, but a report pinned to any INTERIOR line of a multi-line
// comment cannot — that line is itself inside the comment, so there is no
// legal place to put a `next-line` directive immediately above it. The fix
// there is a plain `eslint-disable`/`eslint-enable` pair (or a single
// `eslint-disable` line) placed before the whole block; both work as long as
// the reported location is accurate, which is what this rule guarantees.
//
// Option `scripts`: "cyrillic" (default); "non-latin" — every letter that is
// not of the Latin script (Greek, Cyrillic, Han, Arabic, …), Latin with
// diacritics passes; "english" — every letter outside A–Z / a–z, so `café`
// and `naïve` are reported too (`canon`: owner rule 3, "only English
// characters in code and comments").
//
// Option `literals` (on in `canon` outside resource, mock and test files):
// the string literals that are code rather than copy are checked with the
// same script — object keys, the key argument of an i18n function
// (`settings.stapel.i18nFunctions`, default `t`, `i18n.t`, `translate`,
// `formatMessage`), every literal in its OTHER arguments (a default text:
// `t("save", "…")`, `t("save", { defaultValue: "…" })`), and every literal
// inside a `defineEvent` / `defineMark` call (names, descriptions, prop
// descriptions). Option `allowIn` exempts the literals (only the literals:
// comments and identifiers stay checked) of named top-level declarations in
// matching files — the keys of a character-folding map.
import { ALLOW_IN_SCHEMA, allowedDeclarations, inAllowedDeclaration } from "../lib/allow-in.js";

const SCRIPTS = {
  cyrillic: { one: /[\u0400-\u04FF]/, run: /[\u0400-\u04FF]+/g },
  "non-latin": { one: /(?!\p{Script=Latin})\p{L}/u, run: /(?:(?!\p{Script=Latin})\p{L})+/gu },
  english: {
    one: /(?![A-Za-z])[\p{L}\p{M}]/u,
    // The whole word around a non-English letter: "café", not "é".
    run: /[\p{L}\p{M}]*(?:(?![A-Za-z])[\p{L}\p{M}])[\p{L}\p{M}]*/gu,
  },
};

/** Named scripts, in the order a letter is tried against them. */
const SCRIPT_NAMES = [
  ["Cyrillic", /\p{Script=Cyrillic}/u],
  ["Latin with diacritics", /\p{Script=Latin}/u],
  ["Greek", /\p{Script=Greek}/u],
  ["Han", /\p{Script=Han}/u],
  ["Arabic", /\p{Script=Arabic}/u],
  ["Hebrew", /\p{Script=Hebrew}/u],
  ["Japanese kana", /[\p{Script=Hiragana}\p{Script=Katakana}]/u],
  ["Hangul", /\p{Script=Hangul}/u],
  ["Armenian", /\p{Script=Armenian}/u],
  ["Georgian", /\p{Script=Georgian}/u],
  ["Devanagari", /\p{Script=Devanagari}/u],
  ["Thai", /\p{Script=Thai}/u],
];

/** The script of the first non-English letter in `text` ("Cyrillic", "Latin with diacritics", …), for the message. */
export function scriptOf(text) {
  const letter = [...text].find((ch) => /[\p{L}\p{M}]/u.test(ch) && !/[A-Za-z]/.test(ch));
  if (!letter) return "non-English";
  return SCRIPT_NAMES.find(([, re]) => re.test(letter))?.[0] ?? "non-English";
}

const DEFAULT_I18N = ["t", "i18n.t", "translate", "formatMessage"];
const DECLARERS = new Set(["defineEvent", "defineMark"]);

function calleeName(callee) {
  if (!callee) return null;
  if (callee.type === "Identifier") return callee.name;
  if (callee.type === "MemberExpression" && !callee.computed && callee.property.type === "Identifier") {
    const head = calleeName(callee.object);
    return head ? `${head}.${callee.property.name}` : callee.property.name;
  }
  return null;
}

function reportCyrillicRuns(context, script, lineText, baseLine, baseColumn) {
  const run = new RegExp(script.run.source, script.run.flags);
  let m;
  while ((m = run.exec(lineText)) !== null) {
    const start = baseColumn + m.index;
    context.report({
      loc: {
        start: { line: baseLine, column: start },
        end: { line: baseLine, column: start + m[0].length },
      },
      messageId: "nonEnglishComment",
      data: { text: m[0], script: scriptOf(m[0]) },
    });
  }
}

const SCRIPT_OF = new WeakMap();

function checkIdentifierName(context, node) {
  if (!node || node.type !== "Identifier") return;
  if (!SCRIPT_OF.get(context).one.test(node.name)) return;
  context.report({ node, messageId: "nonEnglishIdentifier", data: { name: node.name, script: scriptOf(node.name) } });
}

// Walk a binding pattern (destructuring included) and check every bound name
// — covers plain `const x`, `const { a, b: c, ...rest } = obj`, and the same
// shapes in function/arrow parameters and catch clauses.
function checkPattern(context, pattern) {
  if (!pattern) return;
  switch (pattern.type) {
    case "Identifier":
      checkIdentifierName(context, pattern);
      break;
    case "AssignmentPattern":
      checkPattern(context, pattern.left);
      break;
    case "RestElement":
      checkPattern(context, pattern.argument);
      break;
    case "ArrayPattern":
      for (const el of pattern.elements) checkPattern(context, el);
      break;
    case "ObjectPattern":
      for (const prop of pattern.properties) {
        if (prop.type === "RestElement") checkPattern(context, prop.argument);
        else checkPattern(context, prop.value);
      }
      break;
    default:
      break;
  }
}

function checkKey(context, node) {
  if (node && !node.computed && node.key && node.key.type === "Identifier") {
    checkIdentifierName(context, node.key);
  }
}

export default {
  meta: {
    type: "problem",
    subject: { nonEnglishComment: "text", nonEnglishIdentifier: "name", nonEnglishLiteral: ["where", "literal"] },
    docs: {
      description:
        "Disallow Cyrillic in comments, JSDoc, and identifiers — fleet source is English-only (owner ruling 2026-08-09). Plain string literals are deliberately exempt (i18n catalogs, fixtures).",
    },
    schema: [
      {
        type: "object",
        properties: { scripts: { enum: ["cyrillic", "non-latin", "english"] }, literals: { type: "boolean" }, allowIn: ALLOW_IN_SCHEMA },
        additionalProperties: false,
      },
    ],
    messages: {
      nonEnglishComment:
        'Non-English letter ({{script}}) in a comment: "{{text}}". Source comments/JSDoc are English-only fleet-wide — move copy to an i18n catalog, or rewrite the comment in English. stapel/no-cyrillic-source',
      nonEnglishIdentifier:
        'Non-English letter ({{script}}) in identifier "{{name}}". Identifiers are English-only fleet-wide — rename it. stapel/no-cyrillic-source',
      nonEnglishLiteral:
        'Non-English letter ({{script}}) in {{where}} "{{text}}". Keys, i18n keys and their default texts, and event declarations are code, English only; copy goes into the i18n resources. stapel/no-cyrillic-source',
    },
  },
  create(context) {
    const sourceCode = context.sourceCode;
    const script = SCRIPTS[context.options[0]?.scripts ?? "cyrillic"];
    SCRIPT_OF.set(context, script);
    const literals = context.options[0]?.literals === true;
    const allowed = allowedDeclarations(context, context.options[0]?.allowIn);
    const i18nFns = new Set(context.settings?.stapel?.i18nFunctions ?? DEFAULT_I18N);

    /** Where a string literal is code: "an object key", "an i18n key", "an event declaration", or null. */
    function codePosition(node) {
      const parent = node.parent;
      if (parent?.type === "Property" && parent.key === node && parent.parent?.type === "ObjectExpression") return "an object key";
      if ((parent?.type === "TSPropertySignature" || parent?.type === "PropertyDefinition") && parent.key === node) return "an object key";
      if (parent?.type === "CallExpression" && parent.arguments[0] === node) {
        const name = calleeName(parent.callee);
        if (name && (i18nFns.has(name) || i18nFns.has(name.slice(name.lastIndexOf(".") + 1)))) return "an i18n key";
      }
      let child = node;
      for (let p = parent; p; child = p, p = p.parent) {
        if (p.type === "CallExpression") {
          const name = calleeName(p.callee);
          if (name && DECLARERS.has(name.slice(name.lastIndexOf(".") + 1))) return "an event declaration";
          // Only the key of an i18n call is exempt here (it is checked above as
          // a key); its other arguments — a default text, `{ defaultValue }` —
          // are copy written in code: English, the resources hold the rest.
          if (
            name &&
            p.arguments.includes(child) &&
            p.arguments[0] !== child &&
            (i18nFns.has(name) || i18nFns.has(name.slice(name.lastIndexOf(".") + 1)))
          )
            return "an i18n default";
        }
        if (p.type.startsWith("Function") || p.type === "ArrowFunctionExpression") break;
      }
      return null;
    }

    function checkLiteral(node, text) {
      if (!script.one.test(text)) return;
      if (inAllowedDeclaration(node, allowed)) return;
      const where = codePosition(node);
      if (where)
        context.report({
          node,
          messageId: "nonEnglishLiteral",
          data: { text: text.replace(/\s+/g, " ").trim().slice(0, 40), where, script: scriptOf(text), literal: text },
        });
    }

    return {
      ...(literals
        ? {
            Literal(node) {
              if (typeof node.value === "string") checkLiteral(node, node.value);
            },
            TemplateLiteral(node) {
              checkLiteral(node, node.quasis.map((q) => q.value.cooked ?? q.value.raw).join(" "));
            },
          }
        : {}),
      Program() {
        for (const comment of sourceCode.getAllComments()) {
          const lines = comment.value.split("\n");
          lines.forEach((lineText, i) => {
            const baseLine = comment.loc.start.line + i;
            // Both "//" and "/*" are 2 chars — the delimiter length is the
            // same either way, so only the FIRST physical line needs the
            // offset; interior lines of a block comment start at column 0
            // of their own source line.
            const baseColumn = i === 0 ? comment.loc.start.column + 2 : 0;
            reportCyrillicRuns(context, script, lineText, baseLine, baseColumn);
          });
        }
      },
      VariableDeclarator(node) {
        checkPattern(context, node.id);
      },
      FunctionDeclaration(node) {
        checkIdentifierName(context, node.id);
        node.params.forEach((p) => checkPattern(context, p));
      },
      FunctionExpression(node) {
        checkIdentifierName(context, node.id);
        node.params.forEach((p) => checkPattern(context, p));
      },
      ArrowFunctionExpression(node) {
        node.params.forEach((p) => checkPattern(context, p));
      },
      ClassDeclaration(node) {
        checkIdentifierName(context, node.id);
      },
      ClassExpression(node) {
        checkIdentifierName(context, node.id);
      },
      MethodDefinition(node) {
        checkKey(context, node);
      },
      PropertyDefinition(node) {
        checkKey(context, node);
      },
      Property(node) {
        // Object-LITERAL keys only. ObjectPattern's properties are the same
        // AST node type but are already covered via checkPattern() above
        // (VariableDeclarator / function params) — checking them again here
        // would double-report the same name.
        if (node.parent && node.parent.type === "ObjectExpression") {
          checkKey(context, node);
        }
      },
      TSTypeAliasDeclaration(node) {
        checkIdentifierName(context, node.id);
      },
      TSInterfaceDeclaration(node) {
        checkIdentifierName(context, node.id);
      },
      TSEnumDeclaration(node) {
        checkIdentifierName(context, node.id);
      },
      TSEnumMember(node) {
        if (node.id && node.id.type === "Identifier") checkIdentifierName(context, node.id);
      },
      TSPropertySignature(node) {
        checkKey(context, node);
      },
      TSMethodSignature(node) {
        checkKey(context, node);
      },
      ImportSpecifier(node) {
        checkIdentifierName(context, node.local);
      },
      ImportDefaultSpecifier(node) {
        checkIdentifierName(context, node.local);
      },
      ImportNamespaceSpecifier(node) {
        checkIdentifierName(context, node.local);
      },
      CatchClause(node) {
        checkPattern(context, node.param);
      },
    };
  },
};
