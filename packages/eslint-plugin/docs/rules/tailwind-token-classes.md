# `stapel/tailwind-token-classes`

> In a Tailwind project, every colour a class string names is a token from the
> host's token manifest.

- **Type:** problem
- **Preset:** `error` in `configs.tailwind`; not in `recommended` / `strict`
  (those projects are antd-skinned and have no Tailwind manifest).
- **Fixable:** no — there is no mechanical map from `bg-blue-500` to a role.

## The catalog

`tokens.manifest.json`, written by `@stapel/tokens`' `tailwind@4` target beside
the generated `tailwind.css`:

```sh
npx stapel-tokens --theme ./stapel.theme.json --targets core,tailwind@4 --out ./src/stapel-tokens
```

The rule reads `namespaces.color` / `gradient` / `radius` / `text` / `shadow` /
`blur` / `font` / `type` / `surface`, `colorKeywords` and `cssVars`. A missing, malformed or empty manifest is
reported on **every** linted file — a run that checked zero tokens is a
failure, not a pass. There is no fallback to the package's default theme.

## Options

```js
["error", {
  manifest: "src/stapel-tokens/tokens.manifest.json", // relative to ESLint's cwd (default shown)
  callees: ["cn", "clsx", "cx", "classnames", "classNames", "twMerge", "twJoin", "cva", "tv"], // replaces the list
  attributes: [],   // extra JSX attributes carrying classes (className/class/*ClassName/classNames are built in)
  scales: true,     // or false, or per scale: { radius, fontSize, shadow, blur, type, surface }
}]
```

A scale is graded only when the manifest defines at least one step of it: a
theme with no blur scale has no opinion on `backdrop-blur-[6px]`, a theme with
no type roles none on `tracking-[0.2em]`.

## What it reports (messageId)

| messageId | Example |
|---|---|
| `stockColor` | `bg-blue-500`, `text-white`, `hover:ring-black` — the `tailwind@4` theme resets the palette; white and black are roles if the design needs them |
| `notAToken` | `bg-primary` (no such role), `bg-gradient-hero` (no such gradient), `type-jumbo` / `surface-hero` (no such composite role) |
| `arbitraryColor` | `bg-[#fff]`, `md:text-[#fff]`, `!bg-[#fff]`, `bg-[#fff]!`, `[&>svg]:fill-[#fff]`, `bg-[oklch(…)]`, `[color:red]`, `shadow-[0_0_4px_rgba(…)]` |
| `unknownVar` | `bg-[var(--not-a-token)]`, `bg-(--x)` |
| `arbitraryScale` | `rounded-[10px]`, `text-[15px]`, `shadow-[0_1px_2px,inset_0_1px_0]`, `backdrop-blur-[9px]`, `blur-[40px]`; with type roles: `tracking-[0.2em]`, `leading-[1.1]`, `font-['X']` |
| `unknownScale` | `rounded-2xl`, `text-base`, `shadow-sm`, `backdrop-blur-2xl` when the theme does not define them; with type roles: `tracking-wide`, `leading-tight` |
| `interpolatedArbitrary` | `` `bg-[${x}]` `` — the JIT never sees the value |
| `manifestMissing` | the manifest cannot be used |

Left alone: arbitrary spacing and sizing (`p-[13px]`, `w-[340px]`) — Tailwind's
stock spacing scale is the canon.

## Object-literal class maps

A map read through a member — `tone.danger`, `theme.tone[kind].bg`, with the
object declared `as const` or `satisfies …` — is followed to its values; a
dynamic key grades every value. A map declared under a class-map name
(`toneClasses`, `TONE_CLASSES`, `*ClassNames`, `*ClassName`) is graded where
it is declared, so a map exported to another file is still checked once.

## What it cannot see

- classes built in another module and imported (resolution is same-file),
  unless the exporting file declares them under a class-map name;
- a map under any other name that never reaches a class context in its own
  file, and a map built by a call (`Object.freeze({ … })`);
- a class assembled from pieces (`bg-${tone}-500`) — pieces touching a `${…}`
  hole are skipped, not guessed;
- a string that becomes a class without passing through a recognised attribute
  or composer;
- a token used for the wrong role;
- CSS files — the stylelint preset grades `@apply` with the same checker.

One defect, one report: `configs.tailwind` sets `no-raw-colors` to
`{ classNames: false }`, so class strings have one owner.
