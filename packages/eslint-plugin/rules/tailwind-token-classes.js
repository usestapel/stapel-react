// stapel/tailwind-token-classes — in a Tailwind project, every colour a class
// string names is a token from the host's token manifest.
//
// ── WHAT IT READS ───────────────────────────────────────────────────────────
//
// Class contexts:
//   * JSX `className` / `class`, and any `*ClassName` / `classNames` prop;
//   * arguments of class composers — `cn`, `clsx`, `cx`, `classnames`,
//     `classNames`, `twMerge`, `twJoin`, `cva`, `tv` by default (option
//     `callees`) — including arrays, object keys and values (clsx maps, cva /
//     tv variant configs), conditionals, logical expressions and template
//     literals;
//   * a same-file `const` (string, object, or a member chain `obj.key`,
//     `obj[k].size` of a const object, through `as const` / `satisfies`)
//     referenced from any of the above;
//   * an object-literal class map declared under a class-map name
//     (`toneClasses`, `TONE_CLASSES`, `*ClassNames`, `*ClassName`), graded
//     where it is declared whether or not this file uses it.
//
// Per class it strips the variant chain, `!` and the `/alpha` modifier and
// reports (lib/tailwind.js):
//   stockColor     — a stock palette colour (`bg-blue-500`, `text-white`):
//                    the tailwind@4 token theme resets the palette, so this
//                    is either dead CSS or a theme that was not reset;
//   notAToken      — any other colour value the manifest does not list;
//   arbitraryColor — a raw colour in an arbitrary value or property
//                    (`bg-[#…]`, `text-[oklch(…)]`, `[color:red]`);
//   unknownVar     — `bg-[var(--x)]` / `bg-(--x)` where `--x` is not declared
//                    by the generated token stylesheets;
//   arbitraryScale / unknownScale — off-theme radius / font-size / shadow /
//                    blur (`backdrop-blur-[9px]`, `blur-2xl`) and, once the
//                    theme defines composite type roles, arbitrary or stock
//                    letter-spacing / line-height / font (`tracking-[0.2em]`,
//                    `leading-tight`, `font-['X']`). Option `scales`: true
//                    (default), false, or per scale
//                    `{ radius, fontSize, shadow, blur, type, surface }`; a
//                    scale is graded only when the manifest defines it.
//                    Arbitrary spacing and sizing (`p-[13px]`, `w-[340px]`)
//                    are left alone: stock spacing is the canon.
//   notAToken (type / surface) — `type-<x>` / `surface-<x>` that is not a
//                    composite role of the manifest.
//   interpolatedArbitrary — `bg-[${x}]`: the JIT never sees the value.
//
// ── THE MANIFEST, OR A LOUD FAILURE ─────────────────────────────────────────
//
// The catalog is `tokens.manifest.json`, written by
// `stapel-tokens --targets tailwind@4` beside the generated `tailwind.css`.
// Option `manifest` (relative to ESLint's cwd), default
// `src/stapel-tokens/tokens.manifest.json`. A missing, malformed or empty
// manifest is reported on EVERY linted file: a run that checked zero tokens
// is a failure, not a pass. There is no fallback to the package's default
// theme — a host's own roles would then read as unknown, or worse, a host
// that never generated its theme would lint green against someone else's.
//
// ── WHAT IT CANNOT SEE ──────────────────────────────────────────────────────
//
//   * classes built in another module and imported (resolution is same-file),
//     unless the exporting module declares them under a class-map name;
//   * an object map under any other name (`const tone = { … }`) that never
//     reaches a class context in its own file;
//   * a map built by a call (`Object.freeze({ … })`, `makeMap()`);
//   * a class assembled from pieces (`bg-${tone}-500`) — the pieces touching
//     a `${…}` hole are skipped, not guessed;
//   * a string that becomes a class without passing through a recognised
//     attribute or composer (e.g. a prop named `tone` mapped to a class
//     inside a component in another file);
//   * a token used for the wrong role — `text-error` on a success message
//     reads exactly like a correct token;
//   * CSS files — the stylelint preset reads `@apply` with the same checker.
//
// One defect, one report: the `tailwind` preset turns `no-raw-colors`'
// class-string scan off (`classNames: false`); this rule owns class strings
// and `no-raw-colors` keeps style objects, SVG colour attributes and CSS
// templates.
import { resolve, isAbsolute } from "node:path";
import {
  DEFAULT_MANIFEST_PATH,
  catalogFromManifest,
  checkClassList,
  loadTailwindCatalog,
  sample,
} from "../lib/tailwind.js";

const DEFAULT_CALLEES = ["cn", "clsx", "cx", "classnames", "classNames", "twMerge", "twJoin", "cva", "tv"];
const CLASS_ATTR_RE = /^(?:className|class|classNames|[a-z][A-Za-z0-9]*ClassName)$/;
// `toneClasses`, `TONE_CLASSES`, `buttonClassNames`, `badgeClassName`.
const CLASS_MAP_NAME_RE = /(?:Classes|ClassNames|ClassName|_CLASSES|_CLASS_NAMES)$/;
const WRAPPERS = new Set(["TSAsExpression", "TSSatisfiesExpression", "TSNonNullExpression", "ParenthesizedExpression"]);

export default {
  meta: {
    type: "problem",
    subject: { manifestMissing: "path" },
    docs: {
      description:
        "In Tailwind class strings, every colour is a token from the host token manifest; no stock palette, no arbitrary colours, no off-theme radius/type/shadow.",
    },
    schema: [
      {
        type: "object",
        properties: {
          /** Path to tokens.manifest.json, relative to ESLint's cwd. */
          manifest: { type: "string" },
          /** Function names whose arguments are class strings. Replaces the default list. */
          callees: { type: "array", items: { type: "string" } },
          /** Extra JSX attribute names that carry classes (beyond className/class/*ClassName/classNames). */
          attributes: { type: "array", items: { type: "string" } },
          /**
           * Grade the theme's scales and composites. true (default) / false,
           * or per scale: { radius, fontSize, shadow, blur, type, surface }.
           */
          scales: {
            oneOf: [
              { type: "boolean" },
              {
                type: "object",
                properties: Object.fromEntries(["radius", "fontSize", "shadow", "blur", "type", "surface"].map((k) => [k, { type: "boolean" }])),
                additionalProperties: false,
              },
            ],
          },
          /** Test seam: an already-parsed manifest object instead of a path. */
          manifestObject: { type: "object" },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      manifestMissing:
        'Token manifest "{{path}}" is unusable ({{reason}}), so this file was checked against 0 tokens — that is a failure, not a pass. Generate it with `stapel-tokens --targets core,tailwind@4 --out <dir>` (tokens.manifest.json is written beside tailwind.css) and point the rule at it: ["error", { manifest: "<dir>/tokens.manifest.json" }].',
      stockColor:
        'Stock Tailwind colour "{{cls}}". The token theme resets Tailwind\'s palette, so it generates no CSS. Use a colour role ({{hint}}); if the design needs a colour no role has — white and black included — add a role to the theme.',
      notAToken:
        '"{{cls}}": "{{value}}" is not a {{scale}} token in the manifest. Known: {{hint}}.',
      arbitraryColor:
        'Arbitrary colour "{{cls}}". Raw colours are born only in the theme\'s ramps — use a colour role utility ({{hint}}) or add a role (translucent and gradient roles exist for glass surfaces).',
      unknownVar:
        '"{{cls}}" reads {{value}}, which the generated token stylesheets do not declare. Use a role utility, or a variable the manifest lists.',
      arbitraryScale:
        'Arbitrary {{scale}} "{{cls}}". Map the design value to a theme step ({{hint}}). Arbitrary spacing and sizing are fine; radius, type (size, letter-spacing, line-height, family), shadow and blur come from the theme.',
      unknownScale:
        '"{{cls}}": "{{value}}" is not a {{scale}} step of the theme ({{hint}}). Stock Tailwind names the theme does not define generate no CSS.',
      interpolatedArbitrary:
        'Arbitrary value built by interpolation ("{{value}}"). The JIT scanner sees the source text, not the value, so no CSS is generated. Use a static token utility.',
    },
  },
  create(context) {
    const options = context.options[0] ?? {};
    const callees = new Set(options.callees ?? DEFAULT_CALLEES);
    const extraAttrs = new Set(options.attributes ?? []);
    const checkOptions = { scales: options.scales ?? true };
    const cwd = context.cwd ?? process.cwd();
    const manifestPath = options.manifest ?? DEFAULT_MANIFEST_PATH;
    const absPath = isAbsolute(manifestPath) ? manifestPath : resolve(cwd, manifestPath);
    const catalog = options.manifestObject
      ? catalogFromManifest(options.manifestObject)
      : loadTailwindCatalog(absPath);

    if (!catalog.ok) {
      return {
        Program(node) {
          context.report({
            node,
            loc: { line: 1, column: 0 },
            messageId: "manifestMissing",
            data: { path: options.manifestObject ? "<manifestObject>" : absPath, reason: catalog.reason },
          });
        },
      };
    }

    const sourceCode = context.sourceCode ?? context.getSourceCode();
    const reported = new Set();
    const hints = {
      color: sample(catalog.colors),
      radius: sample(catalog.radius),
      "font-size": sample(catalog.text),
      shadow: sample(catalog.shadow),
      gradient: sample(catalog.gradients) || "none defined",
      blur: sample(catalog.blur) || "none defined",
      type: [...catalog.type].map((n) => `type-${n}`).slice(0, 6).join(", ") || "none defined",
      font: [...catalog.font].map((n) => `font-${n}`).join(", ") || "none defined",
      surface: [...catalog.surface].map((n) => `surface-${n}`).slice(0, 6).join(", ") || "none defined",
    };

    function report(node, finding) {
      const key = `${node.range[0]}:${finding.index ?? 0}:${finding.cls}`;
      if (reported.has(key)) return;
      reported.add(key);
      const scale = finding.scale ?? "color";
      context.report({
        node,
        messageId: finding.kind,
        data: {
          cls: finding.cls,
          value: String(finding.value).slice(0, 60),
          scale,
          hint: hints[scale] ?? hints.color,
        },
      });
    }

    function checkText(node, text, skipEdges) {
      for (const finding of checkClassList(text, catalog, { ...checkOptions, skipEdges })) {
        report(node, finding);
      }
    }

    function isComposerCall(node) {
      if (node.type !== "CallExpression") return false;
      const c = node.callee;
      if (c.type === "Identifier") return callees.has(c.name);
      if (c.type === "MemberExpression" && !c.computed && c.property.type === "Identifier") {
        return callees.has(c.property.name);
      }
      return false;
    }

    function resolveConst(identifier) {
      let scope = sourceCode.getScope ? sourceCode.getScope(identifier) : context.getScope();
      for (; scope; scope = scope.upper) {
        const variable = scope.set.get(identifier.name);
        if (!variable) continue;
        const def = variable.defs[0];
        if (
          def?.type === "Variable" &&
          def.parent?.kind === "const" &&
          def.node.init &&
          def.node.id.type === "Identifier"
        ) {
          return def.node.init;
        }
        return null;
      }
      return null;
    }

    function unwrap(node) {
      let n = node;
      while (n && WRAPPERS.has(n.type)) n = n.expression;
      return n;
    }

    // The object a member chain lands on: `MAP`, `MAP.tone`, `MAP["tone"].size`,
    // each through `as const` / `satisfies` / `!` / parentheses.
    function resolveObject(node) {
      const n = unwrap(node);
      if (!n) return null;
      if (n.type === "Identifier") return unwrap(resolveConst(n));
      if (n.type === "ObjectExpression") return n;
      if (n.type === "MemberExpression") {
        const owner = resolveObject(n.object);
        if (!owner || owner.type !== "ObjectExpression") return null;
        const name = memberName(n);
        return name === null ? null : unwrap(propertyOf(owner, name));
      }
      return null;
    }

    function memberName(node) {
      if (!node.computed) return node.property.type === "Identifier" ? node.property.name : null;
      return node.property.type === "Literal" ? String(node.property.value) : null;
    }

    function propertyOf(objectExpression, name) {
      for (const p of objectExpression.properties) {
        if (p.type !== "Property" || p.computed) continue;
        const key = p.key.type === "Identifier" ? p.key.name : p.key.type === "Literal" ? String(p.key.value) : null;
        if (key === name) return p.value;
      }
      return null;
    }

    function visit(node, seen) {
      if (!node || seen.has(node)) return;
      seen.add(node);
      switch (node.type) {
        case "Literal":
          if (typeof node.value === "string") checkText(node, node.value);
          return;
        case "TemplateLiteral": {
          node.quasis.forEach((quasi, i) => {
            const text = quasi.value.cooked ?? quasi.value.raw;
            // An expression inside an unclosed `[` is JIT-invisible.
            if (i < node.expressions.length && text.lastIndexOf("[") > text.lastIndexOf("]")) {
              report(node, { kind: "interpolatedArbitrary", cls: "", value: sourceCode.getText(node).slice(0, 60), index: i });
            }
            checkText(quasi, text, {
              start: i > 0 && !/^\s/.test(text),
              end: i < node.expressions.length && !/\s$/.test(text),
            });
          });
          for (const e of node.expressions) visit(e, seen);
          return;
        }
        case "ConditionalExpression":
          visit(node.consequent, seen);
          visit(node.alternate, seen);
          return;
        case "LogicalExpression":
          visit(node.left, seen);
          visit(node.right, seen);
          return;
        case "ArrayExpression":
          for (const e of node.elements) visit(e, seen);
          return;
        case "ObjectExpression":
          for (const p of node.properties) {
            if (p.type === "SpreadElement") {
              visit(p.argument, seen);
              continue;
            }
            if (p.type !== "Property") continue;
            if (!p.computed && p.key.type === "Literal" && typeof p.key.value === "string") checkText(p.key, p.key.value);
            if (p.computed && p.key.type === "TemplateLiteral") visit(p.key, seen);
            visit(p.value, seen);
          }
          return;
        case "SpreadElement":
          visit(node.argument, seen);
          return;
        case "Identifier": {
          const init = resolveConst(node);
          if (init) visit(init, seen);
          return;
        }
        case "MemberExpression": {
          const init = resolveObject(node.object);
          if (!init || init.type !== "ObjectExpression") return;
          const name = memberName(node);
          if (name !== null) {
            const value = propertyOf(init, name);
            if (value) visit(value, seen);
          } else {
            // obj[key] with a dynamic key: every value may flow here.
            visit(init, seen);
          }
          return;
        }
        case "CallExpression":
          // A nested composer is graded by its own CallExpression visit;
          // any other call's result is opaque.
          return;
        case "TSAsExpression":
        case "TSSatisfiesExpression":
        case "TSNonNullExpression":
        case "ParenthesizedExpression":
        case "ChainExpression":
          visit(node.expression, seen);
          return;
        case "JSXExpressionContainer":
          visit(node.expression, seen);
          return;
        default:
          return;
      }
    }

    return {
      JSXAttribute(node) {
        const name = node.name?.type === "JSXIdentifier" ? node.name.name : null;
        if (name === null || !(CLASS_ATTR_RE.test(name) || extraAttrs.has(name))) return;
        if (node.value) visit(node.value, new Set());
      },
      CallExpression(node) {
        if (!isComposerCall(node)) return;
        const seen = new Set();
        for (const arg of node.arguments) visit(arg, seen);
      },
      // A class map is graded where it is declared, by name: its values may
      // reach a className from another file, where nothing above can follow.
      VariableDeclarator(node) {
        if (node.id.type !== "Identifier" || !CLASS_MAP_NAME_RE.test(node.id.name) || !node.init) return;
        visit(node.init, new Set());
      },
    };
  },
};
