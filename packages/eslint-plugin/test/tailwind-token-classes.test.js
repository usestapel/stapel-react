import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import rule from "../rules/tailwind-token-classes.js";
import { checkClass, catalogFromManifest } from "../lib/tailwind.js";
import { tsxTester } from "./helpers.js";

const HERE = dirname(fileURLToPath(import.meta.url));
// The default theme's real generated manifest, plus host-style roles.
const BASE = JSON.parse(readFileSync(resolve(HERE, "../../tokens/src/generated/tokens.manifest.json"), "utf8"));
const MANIFEST = {
  ...BASE,
  namespaces: {
    ...BASE.namespaces,
    color: [...BASE.namespaces.color, "glass"],
    gradient: ["sheen"],
    radius: [...BASE.namespaces.radius, "pill"],
    blur: [...BASE.namespaces.blur, "frost"],
    font: [...BASE.namespaces.font, "display"],
    type: ["eyebrow", "heading"],
    surface: ["panel"],
    dimension: ["ring-width"],
  },
  cssVars: [...BASE.cssVars, "--stapel-dimension-ring-width"],
};
// The default theme's own manifest: no type roles, no surfaces.
const DEFAULT_ONLY = [{ manifestObject: BASE }];
const opts = [{ manifestObject: MANIFEST }];
const v = (code) => ({ code, options: opts });
const bad = (code, ...messageIds) => ({ code, options: opts, errors: messageIds.map((messageId) => ({ messageId })) });

tsxTester().run("tailwind-token-classes", rule, {
  valid: [
    v(`const a = <div className="bg-surface text-text border-border-subtle rounded-md p-4" />;`),
    v(`const a = <div className="hover:bg-brand-hover md:text-text-muted dark:bg-surface-raised group-hover:border-brand" />;`),
    v(`const a = <div className="bg-brand/50 text-text-muted/80 bg-transparent text-current bg-inherit" />;`),
    v(`const a = <div className="text-md font-medium shadow-low backdrop-blur-md tablet:p-4" />;`),
    v(`const a = <div className="bg-glass bg-gradient-sheen bg-linear-to-r from-brand to-surface from-10%" />;`),
    // arbitrary spacing and sizing are the canon's business, not this rule's
    v(`const a = <div className="p-[13px] w-[340px] h-[calc(100%-4px)] gap-[7px] top-[3px]" />;`),
    // composite roles: type-<role>, surface-<name>, theme blur, host radius, dimension vars
    v(`const a = <div className="surface-panel type-heading md:type-eyebrow backdrop-blur-frost blur-frost blur-none rounded-pill font-display" />;`),
    v(`const a = <button className="focus-visible:outline-(length:--stapel-dimension-ring-width) tracking-(--stapel-type-heading-tracking)" />;`),
    // numeric line-height and named weights stay stock
    v(`const a = <p className="leading-6 font-semibold" />;`),
    // non-colour utilities that share a colour prefix
    v(`const a = <div className="border border-2 border-x-2 border-dashed ring-2 ring-offset-2 outline-none divide-y text-center bg-cover bg-no-repeat stroke-2 fill-none decoration-wavy" />;`),
    // token vars inside arbitrary values
    v(`const a = <div className="bg-[var(--stapel-brand)] text-(--color-text)" />;`),
    // composers with tokens, cva config keys are not classes
    v(`const b = cva("bg-surface", { variants: { intent: { primary: "bg-brand text-text-on-accent" } }, defaultVariants: { intent: "primary" } });`),
    v(`const b = cn("p-2", isOn && "bg-brand", { "text-text-muted": muted });`),
    // a piece touching an interpolation hole is not a whole class
    v("const a = <div className={`bg-${tone} p-2`} />;"),
    // a string that never flows into a class context is not graded
    v(`const label = "bg-blue-500";`),
    // a non-composer call's arguments are not class strings
    v(`const t = translate("text-white");`),
    // the inversion of the map cases: token values pass, and a map under a
    // non-class name that never reaches a class context is not graded
    v(`const toneClasses = { danger: "bg-error text-text-on-accent", ok: "bg-brand" } as const;\nconst a = <div className={toneClasses[kind]} />;`),
    v(`const theme = { tone: { danger: { bg: "bg-brand" } } } as const;\nconst a = <div className={theme.tone.danger.bg} />;`),
    v(`const labels = { danger: "bg-red-500" } as const;`),
  ],
  invalid: [
    // stock palette (F6: no exceptions; white and black are roles)
    bad(`const a = <div className="text-blue-500" />;`, "stockColor"),
    bad(`const a = <div className="bg-white" />;`, "stockColor"),
    bad(`const a = <div className="ring-white bg-black" />;`, "stockColor", "stockColor"),
    // arbitrary colours behind variants and important flags
    bad(`const a = <div className="hover:bg-[#1a2b3c]" />;`, "arbitraryColor"),
    bad(`const a = <div className="md:text-[#fff]" />;`, "arbitraryColor"),
    bad(`const a = <div className="dark:bg-[rgb(1,2,3)]" />;`, "arbitraryColor"),
    bad(`const a = <div className="!bg-[#fff]" />;`, "arbitraryColor"),
    bad(`const a = <div className="bg-[#fff]!" />;`, "arbitraryColor"),
    bad(`const a = <div className="[&>svg]:fill-[#fff]" />;`, "arbitraryColor"),
    // CSS Color 4 functions
    bad(`const a = <div className="bg-[oklch(0.5_0.1_200)]" />;`, "arbitraryColor"),
    bad(`const a = <div className="text-[color(display-p3_1_0_0)]" />;`, "arbitraryColor"),
    // arbitrary properties and vars
    bad(`const a = <div className="[color:red]" />;`, "arbitraryColor"),
    bad(`const a = <div className="[background-color:#fff]" />;`, "arbitraryColor"),
    bad(`const a = <div className="bg-[var(--not-a-token)]" />;`, "unknownVar"),
    bad(`const a = <div className="bg-(--brandish)" />;`, "unknownVar"),
    // unknown role and unknown gradient
    bad(`const a = <div className="bg-primary" />;`, "notAToken"),
    bad(`const a = <div className="bg-gradient-hero" />;`, "notAToken"),
    // off-theme scales (option `scales`, default on)
    bad(`const a = <div className="rounded-[10px]" />;`, "arbitraryScale"),
    bad(`const a = <div className="text-[15px]" />;`, "arbitraryScale"),
    bad(`const a = <div className="shadow-[0_1px_2px]" />;`, "arbitraryScale"),
    bad(`const a = <div className="rounded-2xl text-base shadow-2xl" />;`, "unknownScale", "unknownScale", "unknownScale"),
    // composites the manifest does not define
    bad(`const a = <div className="surface-hero" />;`, "notAToken"),
    bad(`const a = <h1 className="hover:type-jumbo" />;`, "notAToken"),
    // blur: arbitrary and unknown steps, both utilities
    bad(`const a = <div className="backdrop-blur-[9px]" />;`, "arbitraryScale"),
    bad(`const a = <div className="blur-[40px] backdrop-blur-2xl" />;`, "arbitraryScale", "unknownScale"),
    // type parts are owned by the type roles once any exist
    bad(`const a = <p className="tracking-[0.2em]" />;`, "arbitraryScale"),
    bad(`const a = <p className="leading-[1.1] font-['Display_Sans']" />;`, "arbitraryScale", "arbitraryScale"),
    bad(`const a = <p className="tracking-wide leading-tight" />;`, "unknownScale", "unknownScale"),
    // a layered shadow written by hand
    bad(`const a = <div className="shadow-[0_2px_12px,inset_0_1px_0]" />;`, "arbitraryScale"),
    // a dimension variable that is not declared
    bad(`const a = <div className="outline-(length:--stapel-dimension-nope)" />;`, "unknownVar"),
    // every composer and expression shape
    bad(`const x = cn("bg-[#123456]");`, "arbitraryColor"),
    bad(`const x = clsx({ "bg-[#123456]": on });`, "arbitraryColor"),
    bad(`const x = cva("p-2", { variants: { tone: { loud: "bg-red-500" } } });`, "stockColor"),
    bad(`const x = tv({ base: "text-white" });`, "stockColor"),
    bad(`const x = twMerge("p-2", "border-gray-200");`, "stockColor"),
    bad(`const x = cx(["bg-[#fff]"]);`, "arbitraryColor"),
    bad(`const a = <div className={x ? "bg-[#abcdef]" : ""} />;`, "arbitraryColor"),
    bad(`const a = <div className={on && "text-white"} />;`, "stockColor"),
    bad("const a = <div className={`p-2 bg-[#fff]`} />;", "arbitraryColor"),
    bad("const a = <div className={`bg-[${brand}]`} />;", "interpolatedArbitrary"),
    bad(`const a = <Card headerClassName="bg-white" />;`, "stockColor"),
    bad(`const a = <Tabs classNames={{ tab: "text-blue-500" }} />;`, "stockColor"),
    // same-file constants that flow into a class context
    bad(`const base = "bg-[#fff]";\nconst a = <div className={base} />;`, "arbitraryColor"),
    bad(`const base = "bg-black";\nconst b = cn(base, "p-2");`, "stockColor"),
    bad(`const styles = { card: "bg-white", body: "p-2" };\nconst a = <div className={styles.card} />;`, "stockColor"),
    // object-literal maps: through `as const` / `satisfies`, nested members, dynamic keys
    bad(`const tone = { danger: "bg-red-500" } as const;\nconst a = <div className={tone.danger} />;`, "stockColor"),
    bad(`const tone = { danger: "bg-[#f00]" } satisfies Record<string, string>;\nconst a = <div className={tone[kind]} />;`, "arbitraryColor"),
    bad(`const theme = { tone: { danger: { bg: "text-white" } } } as const;\nconst a = <div className={theme.tone.danger.bg} />;`, "stockColor"),
    bad(`const theme = { tone: { danger: "bg-black", ok: "bg-brand" } } as const;\nconst a = <div className={cn(theme.tone[kind])} />;`, "stockColor"),
    // a class map is graded where it is declared, even if no className here uses it
    bad(`export const toneClasses = { danger: "bg-red-500", ok: "bg-brand" } as const;`, "stockColor"),
    bad(`export const BADGE_CLASSES = { info: "text-[#123456]" };`, "arbitraryColor"),
    bad(`const buttonClassNames: Record<string, string> = { primary: "bg-white" };`, "stockColor"),
    // a missing / empty manifest is an error, not a pass
    {
      code: `const a = <div className="bg-surface" />;`,
      options: [{ manifest: "/definitely/not/here/tokens.manifest.json" }],
      errors: [{ messageId: "manifestMissing" }],
    },
    {
      code: `const a = 1;`,
      options: [{ manifestObject: { namespaces: { color: [] } } }],
      errors: [{ messageId: "manifestMissing" }],
    },
  ],
});

tsxTester().run("tailwind-token-classes — options", rule, {
  valid: [
    // a theme with no type roles / surfaces has no opinion on those names
    { code: `const a = <p className="tracking-[0.2em] tracking-wide type-anything surface-anything" />;`, options: DEFAULT_ONLY },
    // per-scale switches
    { code: `const a = <div className="backdrop-blur-[9px] surface-hero" />;`, options: [{ manifestObject: MANIFEST, scales: { blur: false, surface: false } }] },
    { code: `const a = <p className="tracking-[0.2em] type-jumbo font-['X']" />;`, options: [{ manifestObject: MANIFEST, scales: { type: false } }] },
    { code: `const a = <div className="rounded-[10px] text-[15px] rounded-2xl" />;`, options: [{ manifestObject: MANIFEST, scales: false }] },
    { code: `const x = cn("text-white");`, options: [{ manifestObject: MANIFEST, callees: ["cx"] }] },
  ],
  invalid: [
    { code: `const x = join("text-white");`, options: [{ manifestObject: MANIFEST, callees: ["join"] }], errors: [{ messageId: "stockColor" }] },
    { code: `const a = <Btn tone="text-white" />;`, options: [{ manifestObject: MANIFEST, attributes: ["tone"] }], errors: [{ messageId: "stockColor" }] },
    // switching one scale off leaves the others on
    { code: `const a = <div className="backdrop-blur-[9px] rounded-[3px]" />;`, options: [{ manifestObject: MANIFEST, scales: { radius: false } }], errors: [{ messageId: "arbitraryScale" }] },
  ],
});

describe("class grading — what is a colour", () => {
  const catalog = catalogFromManifest(MANIFEST);
  it("reads the token theme's own names as tokens, the stock ones as stock", () => {
    expect(checkClass("text-text-on-accent", catalog)).toBeNull();
    expect(checkClass("border-t-brand", catalog)).toBeNull();
    expect(checkClass("ring-offset-brand", catalog)).toBeNull();
    expect(checkClass("to-blue-500", catalog)?.kind).toBe("stockColor");
    expect(checkClass("decoration-slate-400", catalog)?.kind).toBe("stockColor");
    expect(checkClass("placeholder-zinc-500", catalog)?.kind).toBe("stockColor");
  });
});
