import { describe, expect, it } from "vitest";
import { Linter } from "eslint";
import tsParser from "@typescript-eslint/parser";
import rule from "../rules/interaction-through-seam.js";
import { tsxTester } from "./helpers.js";

const IX = "const ix = useInteraction();\n";

describe("interaction-through-seam", () => {
  tsxTester().run("stapel/interaction-through-seam", rule, {
    valid: [
      // Every outcome is a seam spread.
      IX + `const x = <Button {...ix(opened, { onClick: open }, { key: id })} />;`,
      IX + `const x = <div {...ix(moved, { onDrop: move }, { props: (e) => ({ to: e.over.id }) })} />;`,
      IX + `const x = <button {...ix.flow(signIn, { onClick: submit })} />;`,
      IX + `const x = <Input {...ix.field(edited, { onChange })} />;`,
      IX + `const x = <textarea {...ix.untracked(draft, "typing", { onChange })} />;`,
      IX + `const x = <div {...ix.untracked(board, "stream", { onPointerMove: move })} />;`,
      IX + `const x = <div className="overflow-y-auto" {...ix.scroll(listScrolled)} />;`,
      IX + `const x = <div className="h-full overflow-auto" {...ix.untracked(pane, "overflow", {})} />;`,
      IX + `const x = <Switch {...ix(toggled, { onChange: set })} />;`,
      IX + `useSwipeable(ix.handlers(rowSwiped, { onSwipedLeft: archive, onSwipedRight: pin }));`,
      IX + `useHotkeys("mod+k", ix.handlers(opened, { onKeyDown: open }).onKeyDown);`,
      // A seam binding under another name, found through the hook.
      `const seam = useInteraction(); const x = <Button {...seam(opened, { onClick: open })} />;`,
      // ix handed down as a prop keeps its name.
      `function Row({ ix }) { return <Button {...ix(opened, { onClick: open })} />; }`,
      // The wrapper pattern for components that drop a spread id.
      IX + `const { "data-testid": id, ...h } = ix(volumeSet, { onChangeComplete: set }); const x = <div data-testid={id}><Slider {...h} /></div>;`,
      // A handler taken from a seam result.
      IX + `const h = ix(opened, { onClick: open }); const x = <Button onClick={h.onClick} />;`,
      // Leaf principle and forwarded parameters (unchanged from interaction-needs-event).
      `const x = <ErrorAlert onRetry={refetch} />;`,
      `function Card({ onClick }) { return <Panel onClick={onClick} />; }`,
      // Decorative handlers.
      `const x = <div onClick={(e) => e.stopPropagation()}>x</div>;`,
      // Not interactions.
      `const x = <video onTimeUpdate={t} onLoadedData={l} />;`,
      `const x = <div onFocus={f} onBlur={b} />;`,
      `const x = <Foo onChange={c} />;`,
      // Overflow hidden is not a scroll container.
      `const x = <div className="overflow-hidden" />;`,
      // Listener files.
      // Listener files are named by the project (no default).
      { code: `el.addEventListener("click", h);`, filename: "/app/src/hooks/useOutside.ts", options: [{ listenerFiles: ["**/hooks/useOutside.ts"] }] },
      { code: `el.addEventListener("click", h);`, filename: "/app/src/analytics/collector.ts", options: [{ listenerFiles: ["**/analytics/**"] }] },
      // Non-user events are fine anywhere.
      `window.addEventListener("resize", h); window.addEventListener("storage", s);`,
      // Streams off.
      { code: `const x = <div onMouseEnter={a} />;`, options: [{ streams: false }] },
    ],
    invalid: [
      // Raw handlers, per kind.
      { code: `const x = <Button onClick={open} />;`, errors: [{ messageId: "rawHandler" }] },
      { code: `const x = <div onDrop={move}>x</div>;`, errors: [{ messageId: "rawHandler" }] },
      { code: `const x = <Switch onChange={set} />;`, errors: [{ messageId: "rawHandler" }] },
      { code: `const x = <Modal onCancel={close} />;`, errors: [{ messageId: "rawHandler" }] },
      // Typing, streams and scroll: what interaction-needs-event left out.
      { code: `const x = <Input onChange={set} />;`, errors: [{ messageId: "rawHandler", data: { prop: "onChange", kind: "typing", el: "Input", fix: '{...ix.field(event, { onChange })} (or ix.untracked(mark, "typing", { onChange }))' } }] },
      { code: `const x = <input onChange={(e) => setV(e.target.value)} />;`, errors: [{ messageId: "rawHandler" }] },
      { code: `const x = <div onPointerMove={m} />;`, errors: [{ messageId: "rawHandler" }] },
      { code: `const x = <div onScroll={s} />;`, errors: [{ messageId: "rawHandler" }] },
      // A seam spread does not cover a raw sibling handler.
      { code: IX + `const x = <Button {...ix(opened, { onClick: open })} onDoubleClick={zoom} />;`, errors: [{ messageId: "rawHandler" }] },
      // The tracked() shape is autofixed when ix is in scope…
      {
        code: IX + `const x = <Button onClick={tracked(opened, { state }, open)} />;`,
        output: IX + `const x = <Button {...ix(opened, { onClick: open }, { props: { state } })} />;`,
        errors: [{ messageId: "rawHandler" }],
      },
      {
        code: IX + `const x = <Button onClick={tracked(opened, {}, open)} />;`,
        output: IX + `const x = <Button {...ix(opened, { onClick: open })} />;`,
        errors: [{ messageId: "rawHandler" }],
      },
      // …and only reported when it is not.
      { code: `const x = <Button onClick={tracked(opened, {}, open)} />;`, output: null, errors: [{ messageId: "rawHandler" }] },
      // Free-text opt-outs are gone.
      {
        code: `const x = <Tabs onChange={set} data-analytics="none" data-analytics-reason="visual" />;`,
        errors: [{ messageId: "rawHandler" }, { messageId: "optOut" }, { messageId: "optOut" }],
      },
      // Hooks.
      { code: `useSwipeable({ onSwipedLeft: archive });`, errors: [{ messageId: "hookRaw" }] },
      { code: `useHotkeys("mod+k", open);`, errors: [{ messageId: "hookRaw" }] },
      // Listeners.
      { code: `el.addEventListener("click", h);`, filename: "/app/src/Board.tsx", errors: [{ messageId: "rawListener" }] },
      { code: `el.addEventListener("pointerdown", h);`, filename: "/app/src/lib/drag.ts", errors: [{ messageId: "rawListener" }] },
      // Overflow.
      { code: `const x = <div className="h-full overflow-y-auto" />;`, errors: [{ messageId: "overflow" }] },
      { code: `const x = <div className={cn("md:overflow-x-scroll", a)} />;`, errors: [{ messageId: "overflow" }] },
      { code: `const x = <div style={{ overflowY: "auto" }} />;`, errors: [{ messageId: "overflow" }] },
      { code: IX + `const x = <div className="overflow-auto" {...ix.untracked(pane, "stream", {})} />;`, errors: [{ messageId: "overflow" }] },
      // Reasons are closed literals.
      { code: IX + `const x = <div {...ix.untracked(pane, "not worth it", { onClick: a })} />;`, errors: [{ messageId: "badReason" }] },
      { code: IX + `const x = <div {...ix.untracked(pane, reason, { onClick: a })} />;`, errors: [{ messageId: "badReason" }] },
      // One counting handler per ix call.
      { code: IX + `const x = <Switch {...ix(toggled, { onChange: set, onClick: stop })} />;`, errors: [{ messageId: "doubleCount" }, { messageId: "twoCounting" }] },
      // Props functions never read input.
      { code: IX + `const x = <Select {...ix(picked, { onChange: set }, { props: (v, o) => ({ q: o.value }) })} />;`, errors: [{ messageId: "propsReadsInput" }] },
      { code: IX + `const x = <div {...ix(dropped, { onDrop: d }, { props: (e) => ({ n: e.dataTransfer.files.length }) })} />;`, errors: [{ messageId: "propsReadsInput" }] },
      { code: IX + `useSwipeable(ix.handlers(sw, { onSwiped: s }, { props: ({ target }) => ({ id: target.id }) }));`, errors: [{ messageId: "propsReadsInput" }] },
      // A text field through ix() records keystrokes.
      { code: IX + `const x = <Input {...ix(edited, { onChange: set })} />;`, errors: [{ messageId: "textFieldNeedsField" }] },
      { code: IX + `const x = <input type="email" {...ix(edited, { onChange: set })} />;`, errors: [{ messageId: "textFieldNeedsField" }] },
      // Form + submit button counted twice.
      {
        code: IX + `const x = <Form {...ix(saved, { onFinish: save })}><Button htmlType="submit" {...ix(saveClicked, { onClick: noop })} /></Form>;`,
        errors: [{ messageId: "doubleCount" }],
      },
      {
        code: IX + `const x = <form {...ix(sent, { onSubmit: send })}><div>{ok && <button {...ix(c, { onClick: f })} />}</div></form>;`,
        errors: [{ messageId: "doubleCount" }],
      },
      // Two spreads on one switch.
      { code: IX + `const x = <Switch {...ix(a, { onChange: set })} {...ix(b, { onClick: stop })} />;`, errors: [{ messageId: "doubleCount" }] },
    ],
  });

  // Inversion: the same element is red raw and silent through the seam.
  it("fires on the defect and is silent on its fix", () => {
    const linter = new Linter({ configType: "flat" });
    const lint = (code) =>
      linter.verify(code, {
        files: ["**/*.tsx"],
        languageOptions: { parser: tsParser, parserOptions: { ecmaFeatures: { jsx: true } } },
        plugins: { stapel: { rules: { s: rule } } },
        rules: { "stapel/s": "error" },
      }, "a.tsx");
    expect(lint(`const x = <Button onClick={open} data-analytics="none" data-analytics-reason="x" />;`).length).toBe(3);
    expect(lint(IX + `const x = <Button {...ix(opened, { onClick: open })} />;`)).toEqual([]);
    // A form whose submit button is not counted again is silent.
    expect(lint(IX + `const x = <Form {...ix(saved, { onFinish: save })}><Button htmlType="submit">x</Button></Form>;`)).toEqual([]);
  });
});
