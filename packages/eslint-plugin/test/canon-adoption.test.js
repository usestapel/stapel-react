// Findings of the first consumer adopting the interaction seam: a kit leaf
// that guards a forwarded handler, and scroll handed through to the element
// that scrolls.
import { afterEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import rule, { ANCHOR_END_SINCE } from "../rules/interaction-through-seam.js";
import { installedAnalyticsVersion, versionAtLeast } from "../lib/data.js";
import { tsxTester } from "./helpers.js";

const IX = "const ix = useInteraction();\n";

describe("interaction-through-seam: guarded forwards", () => {
  tsxTester().run("stapel/interaction-through-seam", rule, {
    valid: [
      // A design-system button refuses the act while disabled or loading; the caller counts.
      `function Button({ onClick, disabled, loading }) { const handle = (e) => { if (disabled || loading) return; onClick?.(e); }; return <button onClick={handle} />; }`,
      `function Button({ onClick, disabled }) { return <button onClick={disabled ? undefined : onClick} />; }`,
      `function Button({ onClick, disabled }) { return <button onClick={!disabled ? onClick : undefined} />; }`,
      `function Button({ onClick, busy }) { return <button onClick={(e) => !busy && onClick(e)} />; }`,
      `function Button({ onClick }) { return <button onClick={(e) => onClick?.(e)} />; }`,
      `function Button({ onClick, disabled }) { const handle = useCallback((e) => { if (!disabled) onClick?.(e); }, [disabled, onClick]); return <button onClick={handle} />; }`,
      `function Button({ onClick, disabled }) { function handle(e) { e.preventDefault(); if (disabled) { return; } return onClick?.(e); } return <button onClick={handle} />; }`,
      `const Button = forwardRef(function Button(props, ref) { const handle = (e) => { if (props.disabled) return; props.onClick?.(e); }; return <button ref={ref} onClick={handle} />; });`,
      // A renamed counting prop is still checked at its caller.
      `function Tile({ onPress, disabled }) { return <div onClick={disabled ? undefined : onPress} />; }`,
      // The caller of such a leaf goes through the seam.
      IX + `const x = <Button {...ix(saved, { onClick: save })} />;`,
      // A const bound to a guarded forward, or to the prop itself.
      `function Button({ onClick, disabled }) { const h = disabled ? undefined : onClick; return <button onClick={h} />; }`,
      `function Button({ onClick }) { const h = onClick; return <button onClick={h} />; }`,
      // Direct props: the props object one level off, its rest, a default.
      `function Button(props) { return <button onClick={props.onClick} />; }`,
      `function Button(props = {}) { return <button onClick={props.disabled ? undefined : props.onClick} />; }`,
      `function Button({ id, ...rest }) { return <button id={id} onClick={(e) => rest.onClick?.(e)} />; }`,
      `const Button = ({ onClick = noop }) => <button onClick={onClick} />;`,
      // A key that activates the same act forwards the same prop.
      `function Tile({ onClick }) { return <div role="button" tabIndex={0} onClick={onClick} onKeyDown={(e) => e.key === "Enter" && onClick?.(e)} />; }`,
    ],
    invalid: [
      // A handler that does an act of its own, not only the forward: counted nowhere.
      {
        code: `function Button({ onClick, disabled }) { const handle = (e) => { if (disabled) return; save(); }; return <button onClick={handle} />; }`,
        errors: [{ messageId: "rawHandler" }],
      },
      {
        code: `function Button({ onClick, disabled }) { const handle = (e) => { if (disabled) return; save(); onClick?.(e); }; return <button onClick={handle} />; }`,
        errors: [{ messageId: "rawHandler" }],
      },
      {
        code: `function Button({ onClick }) { const handle = (e) => { if (check()) return; onClick?.(e); }; return <button onClick={handle} />; }`,
        errors: [{ messageId: "rawHandler" }],
      },
      {
        code: `function Button({ onClick, n }) { return <button onClick={(e) => onClick(track(n))} />; }`,
        errors: [{ messageId: "rawHandler" }],
      },
      {
        code: `function Button({ onClick, disabled }) { return <button onClick={disabled ? save : onClick} />; }`,
        errors: [{ messageId: "rawHandler" }],
      },
      {
        code: `function Button({ onClick }) { const handle = async (e) => { await ready; onClick?.(e); }; return <button onClick={handle} />; }`,
        errors: [{ messageId: "rawHandler" }],
      },
      // A guarded forward of a name that does not count at the caller: counted nowhere.
      {
        code: `function Button({ action, disabled }) { const handle = () => { if (disabled) return; action(); }; return <button onClick={handle} />; }`,
        errors: [{ messageId: "forwardedRaw" }],
      },
      // The handler's own argument is not a forwarded prop.
      { code: `const x = <div onClick={(e) => e.open()}>x</div>;`, errors: [{ messageId: "rawHandler" }] },
      // The caller of a guarding leaf is still checked.
      { code: `const x = <Button onClick={save} />;`, errors: [{ messageId: "rawHandler" }] },
      // A member of a destructured object prop is not a prop of this component:
      // its caller hands `search={{ onChange: setQ }}`, which nothing checks.
      {
        code: `function SearchBox({ search }) { return <input onChange={(e) => search.onChange(e.target.value)} />; }`,
        errors: [{ messageId: "forwardedRaw", data: { param: "search.onChange", comp: "SearchBox", prop: "onChange", kind: "typing", el: "input", fix: '{...ix.field(event, { onChange })} (or ix.untracked(mark, "typing", { onChange }))' } }],
      },
      { code: `function Bar({ actions }) { return <button onClick={actions.onClick} />; }`, errors: [{ messageId: "forwardedRaw" }] },
      { code: `function Bar({ actions, disabled }) { return <button onClick={disabled ? undefined : actions.onClick} />; }`, errors: [{ messageId: "forwardedRaw" }] },
      { code: `function Bar({ actions }) { return <button onClick={(e) => actions.onClick?.(e)} />; }`, errors: [{ messageId: "forwardedRaw" }] },
      // Deeper chains and nested destructuring are not direct props either.
      { code: `function Bar(props) { return <button onClick={props.actions.onClick} />; }`, errors: [{ messageId: "forwardedRaw" }] },
      { code: `function Bar({ actions: { onClick } }) { return <button onClick={onClick} />; }`, errors: [{ messageId: "forwardedRaw" }] },
      // delete is not pure in a guard.
      {
        code: `function Button({ onClick, cache }) { const handle = (e) => { if (delete cache.last) return; onClick?.(e); }; return <button onClick={handle} />; }`,
        errors: [{ messageId: "rawHandler" }],
      },
      { code: `function Button({ onClick, cache }) { return <button onClick={(e) => !(delete cache.last) && onClick(e)} />; }`, errors: [{ messageId: "rawHandler" }] },
      // A counting prop forwarded from another event: the caller's click would record a hover.
      {
        code: `function Card({ onClick }) { return <div onMouseEnter={(e) => onClick?.(e)} />; }`,
        errors: [{ messageId: "forwardedOtherEvent", data: { param: "onClick", comp: "Card", otherKind: "pointer", prop: "onMouseEnter", kind: "stream", el: "div", fix: '{...ix.untracked(mark, "stream", { onMouseEnter })}' } }],
      },
      { code: `function Card({ onClick }) { return <div onMouseMove={onClick} />; }`, errors: [{ messageId: "forwardedOtherEvent" }] },
      { code: `function Card({ onScroll }) { return <button onClick={onScroll} />; }`, errors: [{ messageId: "forwardedOtherEvent" }] },
    ],
  });
});

describe("interaction-through-seam: scroll handed through", () => {
  tsxTester().run("stapel/interaction-through-seam", rule, {
    valid: [
      // A scroll area forwards onScroll to the element that scrolls; its caller counts.
      `function ScrollArea({ onScroll, children }) { return <div className="overflow-y-auto" onScroll={onScroll}>{children}</div>; }`,
      IX + `const x = <ScrollArea {...ix.scroll(listScrolled)} />;`,
      // The outer container passes its scroll through to a wired inner scroll container it renders.
      IX + `const x = <div className="overflow-y-auto" {...ix.untracked(pane, "passthrough", {})}><ul className="overflow-y-auto" {...ix.scroll(listScrolled)} /></div>;`,
      IX + `const x = <div className="overflow-auto" {...ix.untracked(pane, "passthrough", {})}>{open && <div style={{ overflowY: "auto" }} {...ix.scroll(thread, { anchor: "end" })} />}</div>;`,
      `function Pane({ onScroll }) { const ix = useInteraction(); return <div className="overflow-auto" {...ix.untracked(pane, "passthrough", { onScroll })} />; }`,
      `function Pane({ onScroll }) { const ix = useInteraction(); return <div className="overflow-hidden" {...ix.untracked(pane, "passthrough", {})}><div className="overflow-auto" onScroll={onScroll} /></div>; }`,
      // A scroll handler taken from the seam.
      IX + `const s = ix.scroll(listScrolled); const x = <div className="overflow-auto" onScroll={s.onScroll} />;`,
      // Bottom-anchored live content: ix.scroll with anchor "end".
      IX + `const x = <div className="overflow-y-auto" {...ix.scroll(thread, { anchor: "end" })} />;`,
    ],
    invalid: [
      // Wired only by an inner element that is not seen to scroll: an ix.scroll
      // or onScroll there records nothing while the outer one scrolls.
      {
        code: IX + `const x = <div className="overflow-y-auto" {...ix.untracked(pane, "passthrough", {})}><List {...ix.scroll(listScrolled)} /></div>;`,
        errors: [{ messageId: "passthroughUnwired" }],
      },
      {
        code: `function Pane({ onScroll }) { const ix = useInteraction(); return <div className="overflow-auto" {...ix.untracked(pane, "passthrough", {})}><div onScroll={onScroll} /></div>; }`,
        errors: [{ messageId: "passthroughUnwired" }],
      },
      // A forwarded prop of another kind does not wire a scroll container.
      {
        code: `function Pane({ onClick }) { return <div className="overflow-auto" onScroll={onClick} />; }`,
        errors: [{ messageId: "overflow" }, { messageId: "forwardedOtherEvent" }],
      },
      // Passthrough with nothing wired inside.
      {
        code: IX + `const x = <div className="overflow-y-auto" {...ix.untracked(pane, "passthrough", {})}><List /></div>;`,
        errors: [{ messageId: "passthroughUnwired" }],
      },
      {
        code: IX + `const x = <div className="overflow-y-auto" {...ix.untracked(pane, "passthrough", {})}><List onScroll={raw} /></div>;`,
        errors: [{ messageId: "passthroughUnwired" }, { messageId: "rawHandler" }],
      },
      // An inner element wired only through an untracked stream records nothing.
      {
        code: IX + `const u = ix.untracked(m, "stream", { onScroll: s }); const x = <div className="overflow-y-auto" {...ix.untracked(pane, "passthrough", {})}><div onScroll={u.onScroll} /></div>;`,
        errors: [{ messageId: "passthroughUnwired" }],
      },
      // The caller of a scroll area is checked now that onScroll counts on a component.
      { code: `const x = <ScrollArea onScroll={raw} />;`, errors: [{ messageId: "rawHandler" }] },
      // A forwarded onScroll under a name that does not count is still reported.
      {
        code: `function ScrollArea({ moved }) { return <div className="overflow-auto" onScroll={moved} />; }`,
        errors: [{ messageId: "overflow" }, { messageId: "forwardedRaw" }],
      },
      // "stream" is not an overflow outcome: bottom-anchored content takes ix.scroll(event, { anchor: "end" }).
      {
        code: IX + `const x = <div className="overflow-auto" {...ix.untracked(pane, "stream", {})} />;`,
        errors: [{ messageId: "overflow" }],
      },
    ],
  });
});

describe("interaction-through-seam: the overflow advice follows the installed analytics", () => {
  const code = `const x = <div className="overflow-auto" />;`;
  tsxTester().run("stapel/interaction-through-seam", rule, {
    valid: [],
    invalid: [
      {
        code,
        settings: { stapel: { analyticsVersion: ANCHOR_END_SINCE } },
        errors: [{ message: /ix\.scroll\(event, \{ anchor: "end" \}\) for bottom-anchored/ }],
      },
      {
        code,
        settings: { stapel: { analyticsVersion: "0.3.0" } },
        errors: [{ message: /"overflow", \{\}\)\} until @stapel\/analytics 0\.4\.0, whose ix\.scroll measures it with \{ anchor: "end" \}; installed: 0\.3\.0\)/ }],
      },
    ],
  });

  const dirs = [];
  afterEach(() => {
    while (dirs.length > 0) rmSync(dirs.pop(), { recursive: true, force: true });
  });

  it("reads the version installed in the linted project, once per directory", () => {
    const d = mkdtempSync(join(tmpdir(), "stapel-analytics-"));
    dirs.push(d);
    const pkg = join(d, "node_modules", "@stapel", "analytics");
    mkdirSync(pkg, { recursive: true });
    writeFileSync(join(pkg, "package.json"), JSON.stringify({ name: "@stapel/analytics", version: "0.4.1" }));
    mkdirSync(join(d, "src"));
    expect(installedAnalyticsVersion({}, join(d, "src"))).toBe("0.4.1");
    const none = mkdtempSync(join(tmpdir(), "stapel-analytics-none-"));
    dirs.push(none);
    expect(installedAnalyticsVersion({}, none)).toBeNull();
  });

  it("compares versions: a prerelease of the release is below it", () => {
    expect(ANCHOR_END_SINCE).toBe("0.4.0");
    expect(versionAtLeast("0.4.0", ANCHOR_END_SINCE)).toBe(true);
    expect(versionAtLeast("0.10.2", ANCHOR_END_SINCE)).toBe(true);
    expect(versionAtLeast("1.0.0", ANCHOR_END_SINCE)).toBe(true);
    expect(versionAtLeast("0.4.0-next.1", ANCHOR_END_SINCE)).toBe(false);
    expect(versionAtLeast("0.3.9", ANCHOR_END_SINCE)).toBe(false);
    expect(versionAtLeast(null, ANCHOR_END_SINCE)).toBe(false);
  });
});
