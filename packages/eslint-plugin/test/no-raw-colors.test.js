import { describe } from "vitest";
import rule from "../rules/no-raw-colors.js";
import { tsxTester, TOKEN_SETTINGS } from "./helpers.js";

describe("no-raw-colors", () => {
  tsxTester().run("stapel/no-raw-colors", rule, {
    valid: [
      // Token utilities and CSS vars are the one right way.
      { code: `const x = <div className="bg-background-primary text-text-primary" />;`, settings: TOKEN_SETTINGS },
      { code: `const s = { color: "var(--stapel-color-text-primary)" };`, settings: TOKEN_SETTINGS },
      { code: `const x = <div style={{ color: cssVar("color-accent") }} />;`, settings: TOKEN_SETTINGS },
      // Non-colour strings must not trip the rule (low FP).
      { code: `const href = "#section-2"; const label = "Hello world";`, settings: TOKEN_SETTINGS },
      { code: `const x = <a href="#top">go</a>;`, settings: TOKEN_SETTINGS },
      // Arbitrary value that references a token var is fine.
      { code: `const x = <div className="grid-cols-[1fr_2fr]" />;`, settings: TOKEN_SETTINGS },
    ],
    invalid: [
      // Hex in a JSX style object.
      {
        code: `const x = <div style={{ color: "#4657d9" }} />;`,
        settings: TOKEN_SETTINGS,
        errors: [{ messageId: "rawColor" }],
      },
      // rgb() in a plain style object.
      {
        code: `const s = { backgroundColor: "rgb(10, 20, 30)" };`,
        settings: TOKEN_SETTINGS,
        errors: [{ messageId: "rawColor" }],
      },
      // Named colour on a colour property.
      {
        code: `const s = { color: "red" };`,
        settings: TOKEN_SETTINGS,
        errors: [{ messageId: "rawColor" }],
      },
      // Tailwind arbitrary hex.
      {
        code: `const x = <div className="bg-[#4657d9]" />;`,
        settings: TOKEN_SETTINGS,
        errors: [{ messageId: "arbitraryColor" }],
      },
      // Tailwind arbitrary built by interpolation — JIT-invisible (§1.5).
      {
        code: "const c = 'x'; const x = <div className={`bg-[${c}]`} />;",
        settings: TOKEN_SETTINGS,
        errors: [{ messageId: "arbitraryInterpolation" }],
      },
      // CSS tagged template with a hex.
      {
        code: "const s = css`color: #fff;`;",
        settings: TOKEN_SETTINGS,
        errors: [{ messageId: "rawColor" }],
      },
      // Bare raw-ramp reference.
      {
        code: `const c = "gray.500";`,
        settings: TOKEN_SETTINGS,
        errors: [{ messageId: "rawRamp" }],
      },
      // Raw ramp inside an arbitrary value.
      {
        code: `const x = <div className="bg-[brand.500]" />;`,
        settings: TOKEN_SETTINGS,
        errors: [{ messageId: "arbitraryColor" }],
      },
    ],
  });
});

// G7 — the blind spots: variant / important prefixes, CSS Color 4 functions,
// colour-valued JSX attributes in every file, and the hand-off that keeps one
// defect at one report.
describe("no-raw-colors — variants, Color 4, JSX colour attributes", () => {
  const S = TOKEN_SETTINGS;
  const bad = (code, messageId, extra = {}) => ({ code, settings: S, errors: [{ messageId }], ...extra });
  tsxTester().run("stapel/no-raw-colors (G7)", rule, {
    valid: [
      { code: `const x = <svg><path fill="currentColor" stroke="none" /></svg>;`, settings: S },
      { code: `const x = <svg><path fill="url(#g)" /><stop stopColor="var(--stapel-brand)" /></svg>;`, settings: S },
      // antd's preset palette on a COMPONENT is theme-derived, not raw CSS
      { code: `const x = <Tag color="green">ok</Tag>;`, settings: S },
      // in a default skin, colour props belong to no-skin-color-literal
      { code: `const x = <path fill="#000000" />;`, settings: S, filename: "/repo/packages/x/src/default/Qr.tsx" },
      // color-mix over tokens is not a raw colour
      { code: `const s = { background: "color-mix(in srgb, var(--stapel-brand) 50%, transparent)" };`, settings: S },
      // classNames: false hands class strings to tailwind-token-classes
      { code: `const x = <div className="hover:bg-[#1a2b3c]" />;`, settings: S, options: [{ classNames: false }] },
      { code: `const x = <path fill="#fff" />;`, settings: S, options: [{ jsxColorAttributes: false }] },
    ],
    invalid: [
      bad(`const x = <div className="hover:bg-[#1a2b3c]" />;`, "arbitraryColor"),
      bad(`const x = <div className="md:text-[#fff]" />;`, "arbitraryColor"),
      bad(`const x = <div className="dark:bg-[rgb(1,2,3)]" />;`, "arbitraryColor"),
      bad(`const x = <div className="!bg-[#fff]" />;`, "arbitraryColor"),
      bad(`const x = <div className="bg-[oklch(0.5_0.1_200)]" />;`, "arbitraryColor"),
      bad(`const x = <div style={{ color: "oklch(0.6 0.1 200)" }} />;`, "rawColor"),
      bad(`const s = { backgroundColor: "oklab(0.5 0.1 0.1)" };`, "rawColor"),
      bad(`const s = { color: "lab(50% 40 59)" };`, "rawColor"),
      bad(`const s = { color: "lch(52% 72 56)" };`, "rawColor"),
      bad(`const s = { color: "hwb(12 50% 0%)" };`, "rawColor"),
      bad(`const s = { color: "color(display-p3 1 0 0)" };`, "rawColor"),
      // Figma SVG exports, in ANY file
      bad(`const x = <svg><path fill="#1A2B3C" /></svg>;`, "rawColorAttribute"),
      bad(`const x = <svg><path stroke="rgb(0,0,0)" /></svg>;`, "rawColorAttribute"),
      bad(`const x = <svg><stop stopColor="#fff" /></svg>;`, "rawColorAttribute"),
      bad(`const x = <svg><stop stop-color="#fff" /></svg>;`, "rawColorAttribute"),
      bad(`const x = <svg><feFlood floodColor="black" /></svg>;`, "rawColorAttribute"),
      bad(`const x = <svg><path fill={"white"} /></svg>;`, "rawColorAttribute"),
      bad(`const x = <QrCode bgColor="#ffffff" />;`, "rawColorAttribute"),
      // a raw CSS green on an intrinsic element is not an antd preset
      bad(`const x = <path fill="green" />;`, "rawColorAttribute"),
    ],
  });
});
