// Findings of the first consumer adopting the interaction seam: a kit leaf
// that guards a forwarded handler, and scroll handed through to the element
// that scrolls.
import { describe } from "vitest";
import rule from "../rules/interaction-through-seam.js";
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
    ],
  });
});

describe("interaction-through-seam: scroll handed through", () => {
  tsxTester().run("stapel/interaction-through-seam", rule, {
    valid: [
      // A scroll area forwards onScroll to the element that scrolls; its caller counts.
      `function ScrollArea({ onScroll, children }) { return <div className="overflow-y-auto" onScroll={onScroll}>{children}</div>; }`,
      IX + `const x = <ScrollArea {...ix.scroll(listScrolled)} />;`,
      // The outer container passes its scroll through to a wired inner scroller it renders.
      IX + `const x = <div className="overflow-y-auto" {...ix.untracked(pane, "passthrough", {})}><List {...ix.scroll(listScrolled)} /></div>;`,
      IX + `const x = <div className="overflow-auto" {...ix.untracked(pane, "passthrough", {})}>{open && <Virtuoso {...ix.scroll(thread, { anchor: "end" })} />}</div>;`,
      `function Pane({ onScroll }) { const ix = useInteraction(); return <div className="overflow-auto" {...ix.untracked(pane, "passthrough", { onScroll })} />; }`,
      `function Pane({ onScroll }) { const ix = useInteraction(); return <div className="overflow-hidden" {...ix.untracked(pane, "passthrough", {})}><div className="overflow-auto" onScroll={onScroll} /></div>; }`,
      // A scroll handler taken from the seam.
      IX + `const s = ix.scroll(listScrolled); const x = <div className="overflow-auto" onScroll={s.onScroll} />;`,
      // Bottom-anchored live content: ix.scroll with anchor "end".
      IX + `const x = <div className="overflow-y-auto" {...ix.scroll(thread, { anchor: "end" })} />;`,
    ],
    invalid: [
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
