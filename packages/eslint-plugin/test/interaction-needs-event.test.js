import { describe, expect, it } from "vitest";
import { Linter } from "eslint";
import tsParser from "@typescript-eslint/parser";
import rule from "../rules/interaction-needs-event.js";
import legacyRule from "../rules/clickable-needs-event.js";
import plugin from "../index.js";
import {
  COMPONENT_PROPS,
  GLOBAL_PROPS,
  componentRow,
} from "../lib/interactions.js";
import { tsxTester } from "./helpers.js";

describe("interaction-needs-event", () => {
  tsxTester().run("stapel/interaction-needs-event", rule, {
    valid: [
      // (a) wrapped, per kind — including props derived from the args.
      `const x = <div onDrop={tracked(moved, (e) => ({ to: e.over }), move)}>x</div>;`,
      `const x = <DndContext onDragEnd={tracked(cardMoved, (e) => ({ to: e.over?.id }), move)} />;`,
      `const x = <div onContextMenu={tracked(ev, {}, open)}>x</div>;`,
      `const x = <Swipeable onSwipeLeft={tracked(ev, {}, dismiss)} />;`,
      `const x = <Switch onChange={tracked(ev, (v) => ({ on: v }), set)} />;`,
      `const x = <List onLoadMore={tracked(ev, {}, next)} />;`,
      `const x = <Form onFinish={trackedSubmit(ev, {}, save)} />;`,
      // A tracked handler on the element covers its other handlers.
      `const x = <div onClick={tracked(ev, {}, a)} onDoubleClick={b}>x</div>;`,
      // (b) flow, (c) opt-out with a reason — for the new kinds too.
      `const x = <Segmented onChange={next} data-analytics="flow" />;`,
      `const x = <Tabs onChange={set} data-analytics="none" data-analytics-reason="visual tab state, not a funnel step" />;`,
      // Decorative.
      `const x = <div onDrop={(e) => e.preventDefault()}>x</div>;`,
      `const x = <div onContextMenu={(e) => { e.preventDefault(); }}>x</div>;`,

      // ---- EXCLUDED: streams, typing, dismissals, state reports ----
      `const x = <div onDragOver={allow} onDragEnter={a} onDragLeave={b} onDrag={c}>x</div>;`,
      `const x = <div onPointerMove={m} onTouchMove={m} onMouseMove={m} onWheel={w} onScroll={s}>x</div>;`,
      `const x = <div onMouseEnter={a} onMouseLeave={b} onFocus={f} onBlur={g} onPointerEnter={h}>x</div>;`,
      // Typing: text inputs and textareas, dynamic or default type.
      `const x = <input value={v} onChange={(e) => setV(e.target.value)} />;`,
      `const x = <input type="text" onChange={set} />;`,
      `const x = <input type={kind} onChange={set} />;`,
      `const x = <textarea onChange={set} onInput={i} />;`,
      `const x = <Input onChange={set} />;`,
      `const x = <Input.TextArea onChange={set} />;`,
      `const x = <AutoComplete onChange={set} onSearch={q} />;`,
      `const x = <Select onSearch={q} />;`,
      // A slider streams on onChange; only the committed value counts.
      `const x = <Slider onChange={set} />;`,
      // Dismissals and state reports.
      `const x = <Modal onCancel={close} />;`,
      `const x = <Drawer onClose={close} />;`,
      `const x = <Dropdown onOpenChange={set} />;`,
      `const x = <video onTimeUpdate={t} onLoadedData={l} onError={e} />;`,
      `const x = <Foo onReady={r} onState={s} onValueChange={v} onChange={c} />;`,
      // onSelect on a DOM tag is text selection, not a pick.
      `const x = <input onSelect={sel} />;`,
      // Props with no value (shorthand) and spreads are not inspected.
      `const x = <Foo {...rest} />;`,
      // ---- LEAF PRINCIPLE: callbacks of the repo's own components are plumbing ----
      `const x = <ErrorAlert onRetry={refetch} />;`,
      `const x = <Panel onConfirm={a} onApply={b} onSave={c} onToggle={d} onPick={e} onSelect={f} />;`,
      `const x = <Skin onRemove={a} onDelete={b} onRename={c} onCreate={d} onEdit={e} onAdd={f} onCopy={g} onChoose={h} />;`,
      // a prop merely forwarded to an own component, of any kind
      `function A({ onClick, onSwipeLeft }) { return <Row onClick={onClick} onSwipeLeft={onSwipeLeft} />; }`,
      `function A(props) { return <Row onClick={props.onClick} />; }`,
      `const A = ({ onDrop }) => <Zone onDrop={onDrop} />;`,
      // …but the leaf (a DOM element or a table component) still needs its event
      `function A({ onClick }) { return <button onClick={tracked(ev, {}, onClick)}>x</button>; }`,
      // Hooks: wrapped, or not a listed handler.
      `useSwipeable({ onSwipedLeft: tracked(ev, {}, next) });`,
      `useSwipeable({ trackMouse: true, onTouchStartOrOnMouseDown: x });`,
      `useDndMonitor({ onDragEnd: tracked(ev, (e) => ({ id: e.active.id }), end), onDragMove: m });`,
      `useHotkeys("mod+k", tracked(ev, {}, open));`,
      `useInfiniteScroll({ onLoadMore: tracked(ev, {}, more) });`,
      // Unknown hooks are left alone.
      `useSomething({ onDragEnd: end });`,
    ],
    invalid: [
      // pointer family beyond the legacy set
      ...["onContextMenu", "onAuxClick", "onLongPress", "onPress", "onTap", "onDoubleTap"].map(
        (p) => ({
          code: `const x = <div ${p}={h}>x</div>;`,
          errors: [{ messageId: "needsEvent" }],
        })
      ),
      // drag and drop
      ...["onDragStart", "onDragEnd", "onDrop"].map((p) => ({
        code: `const x = <div ${p}={h}>x</div>;`,
        errors: [{ messageId: "needsEvent" }],
      })),
      {
        code: `const x = <DndContext onDragEnd={handleDragEnd} />;`,
        errors: [{ messageId: "needsEvent" }],
      },
      {
        code: `const x = <SortableList onReorder={reorder} />;`,
        errors: [{ messageId: "needsEvent" }],
      },
      // gestures
      {
        code: `const x = <Card onSwipeLeft={dismiss} />;`,
        errors: [{ messageId: "needsEvent" }],
      },
      {
        code: `const x = <div {...handlers} onSwiped={h}>x</div>;`,
        errors: [{ messageId: "needsEvent" }],
      },
      // submit
      {
        code: `const x = <Form onFinish={save} />;`,
        errors: [{ messageId: "needsEvent" }],
      },
      {
        code: `const x = <Input.Search onSearch={run} />;`,
        errors: [{ messageId: "needsEvent" }],
      },
      {
        code: `const x = <Input onPressEnter={run} />;`,
        errors: [{ messageId: "needsEvent" }],
      },
      // selection controls — antd table
      ...[
        ["Switch", "onChange"],
        ["Checkbox", "onChange"],
        ["Checkbox.Group", "onChange"],
        ["Radio.Group", "onChange"],
        ["Radio.Button", "onChange"],
        ["Segmented", "onChange"],
        ["Select", "onChange"],
        ["Tabs", "onChange"],
        ["Tabs", "onTabClick"],
        ["Pagination", "onChange"],
        ["Table", "onChange"],
        ["Rate", "onChange"],
        ["DatePicker.RangePicker", "onChange"],
        ["Upload.Dragger", "onChange"],
        ["Slider", "onChangeComplete"],
        ["Popconfirm", "onConfirm"],
        ["Modal", "onOk"],
        ["Tag", "onClose"],
      ].map(([el, p]) => ({
        code: `const x = <${el} ${p}={h} />;`,
        errors: [{ messageId: "needsEvent" }],
      })),
      // the leaf of a forwarded prop is reported, not the forwarder
      { code: `function A({ onClick }) { return <button onClick={onClick}>x</button>; }`, errors: [{ messageId: "needsEvent" }] },
      { code: `function A({ onChange }) { return <Switch onChange={onChange} />; }`, errors: [{ messageId: "needsEvent" }] },
      { code: `function A({ onOk }) { return <Modal onOk={onOk} />; }`, errors: [{ messageId: "needsEvent" }] },
      // a local handler (not a parameter) passed to an own component is not a passthrough
      { code: `function A() { const go = () => nav(); return <Row onClick={go} />; }`, errors: [{ messageId: "needsEvent" }] },
      // onSelect on a component
      {
        code: `const x = <Tree onSelect={pick} />;`,
        errors: [{ messageId: "needsEvent" }],
      },
      // native selection controls
      { code: `const x = <select onChange={set}>x</select>;`, errors: [{ messageId: "needsEvent" }] },
      { code: `const x = <input type="checkbox" onChange={set} />;`, errors: [{ messageId: "needsEvent" }] },
      { code: `const x = <input type="radio" onChange={set} />;`, errors: [{ messageId: "needsEvent" }] },
      { code: `const x = <input type="file" onChange={set} />;`, errors: [{ messageId: "needsEvent" }] },
      // generic callbacks count on DOM elements and on table components
      ...["onToggle", "onConfirm", "onRetry", "onSelect"].map((p) => ({
        code: `const x = <details ${p}={h}>x</details>;`,
        errors: p === "onSelect" ? undefined : [{ messageId: "needsEvent" }],
      })).filter((c) => c.errors),
      ...["onToggle", "onPick", "onApply", "onRetry"].map((p) => ({
        code: `const x = <Tree ${p}={h} />;`,
        errors: [{ messageId: "needsEvent" }],
      })),
      // …and on an own component only when the app lists it
      {
        code: `const x = <Panel onConfirm={h} />;`,
        options: [{ components: { Panel: { onConfirm: "action" } } }],
        errors: [{ messageId: "needsEvent" }],
      },
      {
        code: `const x = <Panel onSave={h} />;`,
        options: [{ components: { Panel: {} } }],
        errors: [{ messageId: "needsEvent" }],
      },
      // a non-passthrough handler on an own component is still an interaction
      // for the kinds the leaf principle does not touch
      { code: `function A() { return <Card onClick={() => go()} />; }`, errors: [{ messageId: "needsEvent" }] },
      // scroll-driven actions
      ...["onLoadMore", "onEndReached", "onPullToRefresh"].map((p) => ({
        code: `const x = <List ${p}={h} />;`,
        errors: [{ messageId: "needsEvent" }],
      })),
      // capture phase is the same interaction
      {
        code: `const x = <div onDropCapture={h}>x</div>;`,
        errors: [{ messageId: "needsEvent" }],
      },
      // keyboard action
      { code: `const x = <div onKeyDown={onKey}>x</div>;`, errors: [{ messageId: "needsEvent" }] },
      // opt-out without a reason, for a new kind
      {
        code: `const x = <Switch onChange={h} data-analytics="none" />;`,
        errors: [{ messageId: "noneNeedsReason" }],
      },
      // a wrapper on an unrelated prop does not count as the outcome of... nothing: wrapped sibling covers
      // (covered in valid); an unwrapped one-only element is flagged
      {
        code: `const x = <div onDrop={(e) => doThing(e)}>x</div>;`,
        errors: [{ messageId: "needsEvent" }],
      },
      // hooks
      {
        code: `useSwipeable({ onSwipedLeft: next, onSwipedRight: prev });`,
        errors: [{ messageId: "hookNeedsEvent" }, { messageId: "hookNeedsEvent" }],
      },
      {
        code: `useDndMonitor({ onDragEnd(e) { move(e); } });`,
        errors: [{ messageId: "hookNeedsEvent" }],
      },
      { code: `useHotkeys("mod+k", () => open());`, errors: [{ messageId: "hookNeedsEvent" }] },
      { code: `useInfiniteScroll({ onLoadMore: more });`, errors: [{ messageId: "hookNeedsEvent" }] },
    ],
  });

  describe("options", () => {
    tsxTester().run("stapel/interaction-needs-event (options)", rule, {
      valid: [
        { code: `const x = <Card onSwipeLeft={d} />;`, options: [{ ignoreProps: ["onSwipeLeft"] }] },
        { code: `const x = <Fancy onSlide={d} />;` },
        { code: `const x = <Panel onConfirm={d} />;` },
        // scope "legacy" does not see the added kinds
        { code: `const x = <div onDrop={d}>x</div>;`, options: [{ scope: "legacy" }] },
        // scope "added" does not see clicks
        { code: `const x = <button onClick={d}>x</button>;`, options: [{ scope: "added" }] },
        // …but still honours a tracked click as the element's outcome
        { code: `const x = <div onClick={tracked(e, {}, a)} onDrop={b}>x</div>;`, options: [{ scope: "added" }] },
      ],
      invalid: [
        { code: `const x = <Fancy onSlide={d} />;`, options: [{ extraProps: { onSlide: "gesture" } }], errors: [{ messageId: "needsEvent" }] },
        { code: `const x = <Wizard onNext={d} />;`, options: [{ components: { Wizard: { onNext: "selection" } } }], errors: [{ messageId: "needsEvent" }] },
        { code: `const x = <Tabs onEdit={d} />;`, options: [{ components: { Tabs: { onEdit: "action" } } }], errors: [{ messageId: "needsEvent" }] },
        { code: `const x = <div onDrop={d}>x</div>;`, options: [{ scope: "added" }], errors: [{ messageId: "needsEvent" }] },
        { code: `const x = <button onClick={d}>x</button>;`, options: [{ scope: "legacy" }], errors: [{ messageId: "needsEvent" }] },
        { code: `const x = <b onClick={d}>x</b>;`, errors: [{ messageId: "needsEvent" }] },
        // custom wrapper names
        { code: `const x = <div onDrop={track(e, {}, d)}>x</div>;`, errors: [{ messageId: "needsEvent" }] },
      ],
    });
    tsxTester().run("stapel/interaction-needs-event (custom wrapper)", rule, {
      valid: [{ code: `const x = <div onDrop={track(e, {}, d)}>x</div>;`, options: [{ wrappers: ["track"] }] }],
      invalid: [],
    });
  });

  describe("data table", () => {
    it("every global row has a kind and the legacy rows are the original click set", () => {
      for (const [prop, row] of Object.entries(GLOBAL_PROPS)) {
        expect(prop).toMatch(/^on[A-Z]/);
        expect(row.kind).toBeTruthy();
      }
      expect(
        Object.entries(GLOBAL_PROPS)
          .filter(([, r]) => r.legacy)
          .map(([p]) => p)
          .sort()
      ).toEqual(
        [
          "onClick", "onDoubleClick", "onSubmit", "onPointerDown", "onPointerUp",
          "onMouseDown", "onMouseUp", "onKeyDown", "onKeyUp", "onKeyPress",
          "onTouchStart", "onTouchEnd",
        ].sort()
      );
    });
    it("never lists a streaming or typing prop", () => {
      const banned = ["onDrag", "onDragOver", "onDragEnter", "onDragLeave", "onPointerMove", "onTouchMove", "onMouseMove", "onScroll", "onWheel", "onInput", "onFocus", "onBlur", "onMouseEnter", "onMouseLeave", "onClose", "onOpenChange"];
      for (const p of banned) expect(GLOBAL_PROPS[p]).toBeUndefined();
      // Tag.onClose is the one deliberate exception: removing a tag is an act.
      for (const [name, row] of Object.entries(COMPONENT_PROPS))
        for (const p of banned) if (name !== "Tag") expect(row[p]).toBeUndefined();
    });
    it("resolves the most specific component row", () => {
      expect(componentRow("Radio.Group")).toBe(COMPONENT_PROPS.Radio);
      expect(componentRow("Input.Search")).toBe(COMPONENT_PROPS["Input.Search"]);
      expect(componentRow("Nope")).toBeNull();
    });
  });
});

describe("clickable-needs-event (deprecated alias)", () => {
  tsxTester().run("stapel/clickable-needs-event (alias)", legacyRule, {
    valid: [
      // the added kinds are not the alias's business
      `const x = <div onDrop={d}>x</div>;`,
      `const x = <Switch onChange={d} />;`,
      `const x = <Card onSwipeLeft={d} />;`,
      `const x = <button onClick={tracked(ev, {}, d)}>x</button>;`,
      // an unrelated tracked added-kind handler is not an outcome for a click here
    ],
    invalid: [
      { code: `const x = <button onClick={d}>x</button>;`, errors: [{ messageId: "needsEvent" }] },
      { code: `const x = <form onSubmit={d}>x</form>;`, errors: [{ messageId: "needsEvent" }] },
      { code: `const x = <div onClick={d} onDrop={tracked(e, {}, t)}>x</div>;`, errors: [{ messageId: "needsEvent" }] },
    ],
  });
  it("is registered and flagged as deprecated", () => {
    // Registered rules are wrapped for the ratchet's subjects (lib/subjects.js); the meta is the rule's own.
    expect(plugin.rules["clickable-needs-event"].meta).toBe(legacyRule.meta);
    expect(legacyRule.meta.deprecated).toBeTruthy();
    expect(plugin.rules["interaction-needs-event"].meta).toBe(rule.meta);
  });
});

describe("report data", () => {
  function messages(code) {
    const linter = new Linter();
    return linter
      .verify(
        code,
        [
          {
            files: ["**/*.tsx"],
            languageOptions: { parser: tsParser, parserOptions: { ecmaFeatures: { jsx: true } } },
            plugins: { stapel: plugin },
            rules: { "stapel/interaction-needs-event": "error" },
          },
        ],
        { filename: "a.tsx" }
      )
      .map((m) => m.message);
  }
  it("names the prop and the interaction kind", () => {
    expect(messages(`const x = <DndContext onDragEnd={h} />;`)[0]).toContain("onDragEnd (drag)");
    expect(messages(`const x = <Switch onChange={h} />;`)[0]).toContain("onChange (selection)");
    expect(messages(`useSwipeable({ onSwipedLeft: h });`)[0]).toContain("useSwipeable({ onSwipedLeft })");
  });
});

describe("presets", () => {
  function severity(config, ruleId, file) {
    const linter = new Linter();
    const out = linter.verify(
      `export const x = <div onDrop={d} onClick={c}>x</div>;`,
      [
        {
          languageOptions: {
            parser: tsParser,
            parserOptions: { ecmaFeatures: { jsx: true } },
          },
          plugins: { stapel: plugin },
        },
        ...config,
      ],
      { filename: file }
    );
    return out.filter((m) => m.ruleId === ruleId).map((m) => m.severity);
  }
  it("recommended: clicks fail, the added kinds warn, nothing doubles", () => {
    expect(severity(plugin.configs.recommended, "stapel/clickable-needs-event", "src/a.tsx")).toEqual([2]);
    expect(severity(plugin.configs.recommended, "stapel/interaction-needs-event", "src/a.tsx")).toEqual([1]);
  });
  it("strict: the added kinds fail too", () => {
    expect(severity(plugin.configs.strict, "stapel/interaction-needs-event", "src/a.tsx")).toEqual([2]);
  });
  it("is off in tests under both presets", () => {
    expect(severity(plugin.configs.recommended, "stapel/interaction-needs-event", "src/a.test.tsx")).toEqual([]);
    expect(severity(plugin.configs.strict, "stapel/interaction-needs-event", "src/a.test.tsx")).toEqual([]);
  });
});
