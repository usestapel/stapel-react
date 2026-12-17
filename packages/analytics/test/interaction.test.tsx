import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { memo, startTransition, Suspense, use, useCallback, useEffect, useState } from "react";
import type { ReactElement, ReactNode } from "react";
import {
  createFlowMachine,
  createStapelClient,
  memoryStorage,
  StapelConfigProvider,
} from "@stapel/core";
import type { Analytics } from "@stapel/core";
import {
  createAnalytics,
  defineEvent,
  defineMark,
  prop,
  testId,
  useInteraction,
  useScreenScroll,
  HANDLER_KINDS,
  SCROLL_FLING_MAX_MS,
  interactionKindOf,
} from "../src/index.js";
import type { Interaction, ScrollProps } from "../src/index.js";
import { liveSlotCount } from "../src/useInteraction.js";
import { memoryProvider } from "../src/testing.js";
import type { MemoryProvider } from "../src/testing.js";

const client = createStapelClient({ baseUrl: "https://api.test" });

const opened = defineEvent({
  name: "appeals.list.item.opened",
  description: "An appeal row was opened",
  props: { state: prop.oneOf(["new", "done"], "Appeal state") },
});
const clicked = defineEvent({ name: "appeals.list.cta.clicked", description: "CTA" });
const moved = defineEvent({
  name: "board.card.moved",
  description: "A card was dropped on a column",
  props: { to: prop.id("Target column id") },
});
const searched = defineEvent({
  name: "appeals.list.search.used",
  description: "Free text: only plain track() may carry it",
  props: { q: prop.string("Query") },
});
const edited = defineEvent({
  name: "appeals.reply.text.edited",
  description: "The reply field was edited",
});
const scrolled = defineEvent({
  name: "appeals.list.scrolled",
  description: "The appeals list scrolled deeper",
  props: {
    depth: prop.number("Deepest bucket reached, percent"),
    reached_end: prop.boolean("The end was reached"),
  },
});
const status = defineMark({ name: "appeals.detail.status", description: "Status chip" });

function armed(): { analytics: Analytics; rec: MemoryProvider } {
  const rec = memoryProvider();
  const analytics = createAnalytics({
    providers: { rec },
    consent: "granted",
    storage: memoryStorage(),
  });
  return { analytics, rec };
}

function wrapper(opts: { analytics?: Analytics; testIds?: boolean }) {
  return function Wrapper(props: { children: ReactNode }): ReactElement {
    return (
      <StapelConfigProvider
        config={{ client }}
        {...(opts.analytics !== undefined ? { analytics: opts.analytics } : {})}
        {...(opts.testIds !== undefined ? { testIds: opts.testIds } : {})}
      >
        {props.children}
      </StapelConfigProvider>
    );
  };
}

function ix(opts: { analytics?: Analytics; testIds?: boolean }): Interaction {
  return renderHook(() => useInteraction(), { wrapper: wrapper(opts) }).result.current;
}

let info: ReturnType<typeof vi.spyOn>;
let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  info = vi.spyOn(console, "info").mockImplementation(() => undefined);
  warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
  info.mockRestore();
  warn.mockRestore();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("(a) no analytics instance", () => {
  it("runs the handler, records nothing, never throws, logs NOT ARMED once", async () => {
    vi.resetModules();
    const fresh = await import("../src/useInteraction.js");
    const onClick = vi.fn(() => "ran");
    function Two(): ReactElement {
      const a = fresh.useInteraction();
      const b = fresh.useInteraction();
      return (
        <>
          <button {...a(opened, { onClick }, { props: { state: "new" } })}>a</button>
          <button {...b(opened, { onClick }, { props: { state: "done" } })}>b</button>
        </>
      );
    }
    render(<Two />, { wrapper: wrapper({}) });
    fireEvent.click(screen.getByText("a"));
    fireEvent.click(screen.getByText("b"));
    expect(onClick).toHaveBeenCalledTimes(2);
    const notArmed = info.mock.calls.filter((c) => c[0] === "stapel.analytics NOT ARMED");
    expect(notArmed).toHaveLength(1);
  });

  it("returns the very same handler objects unwrapped", () => {
    const onClick = (): void => undefined;
    const props = ix({})(opened, { onClick }, { props: { state: "new" } });
    expect(props.onClick).toBe(onClick);
  });

  it("ix.scroll and ix.field are inert without an instance", () => {
    const seam = ix({});
    expect(() => {
      seam.scroll(scrolled).onScroll({ currentTarget: document.createElement("div") });
      const field = seam.field(edited);
      field.onFocus();
      field.onChange();
      field.onBlur();
    }).not.toThrow();
  });
});

describe("(b) test ids behind the provider flag", () => {
  it("flag off: no data-testid key at all, in any form", () => {
    const seam = ix({ testIds: false });
    const forms = [
      seam(opened, { onClick: () => undefined }, { key: "a1", props: { state: "new" } }),
      seam.mark(status, "a1"),
      seam.flow(status, { onClick: () => undefined }),
      seam.untracked(status, "typing", { onChange: () => undefined }),
      seam.scroll(scrolled),
      seam.field(edited),
    ];
    for (const form of forms) expect(Object.keys(form)).not.toContain("data-testid");
  });

  it("flag absent defaults to off", () => {
    expect(Object.keys(ix({}).mark(status))).not.toContain("data-testid");
  });

  it("flag off: the rendered DOM has no data-testid attribute", () => {
    function Row(): ReactElement {
      const seam = useInteraction();
      return <button {...seam(opened, { onClick: () => undefined }, { key: 7, props: { state: "new" } })}>row</button>;
    }
    render(<Row />, { wrapper: wrapper({ testIds: false }) });
    expect(screen.getByText("row").hasAttribute("data-testid")).toBe(false);
  });

  it("flag on: name, and name#key", () => {
    const seam = ix({ testIds: true });
    expect(seam.mark(status)["data-testid"]).toBe("appeals.detail.status");
    expect(seam.mark(status, "A-17")["data-testid"]).toBe("appeals.detail.status#A-17");
    expect(
      seam(opened, { onClick: () => undefined }, { key: 42, props: { state: "new" } })["data-testid"]
    ).toBe("appeals.list.item.opened#42");
    expect(seam.flow(status, {}, { key: "x" })["data-testid"]).toBe("appeals.detail.status#x");
    expect(seam.scroll(scrolled)["data-testid"]).toBe("appeals.list.scrolled");
    expect(seam.field(edited)["data-testid"]).toBe("appeals.reply.text.edited");
  });

  it("flag on: an odd key never throws in render; it is sanitized and reported once", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const seam = ix({ testIds: true });
      expect(seam.mark(status, "has space/x")["data-testid"]).toBe("appeals.detail.status#has_space_x");
      expect(seam.mark(status, "y".repeat(80))["data-testid"]).toBe(`appeals.detail.status#${"y".repeat(64)}`);
      seam.mark(status, "has space/x");
      expect(error.mock.calls.filter((c) => String(c[0]).includes("has space/x"))).toHaveLength(1);
      expect(() => testId(status, "has space")).toThrow(/must match/);
      expect(testId(status, "ok_1-2")).toBe("appeals.detail.status#ok_1-2");
    } finally {
      error.mockRestore();
    }
  });

  it("StapelConfigProvider without testIds inherits the enclosing value", () => {
    function Outer(props: { children: ReactNode }): ReactElement {
      return (
        <StapelConfigProvider config={{ client }} testIds>
          <StapelConfigProvider config={{ client }}>{props.children}</StapelConfigProvider>
        </StapelConfigProvider>
      );
    }
    const seam = renderHook(() => useInteraction(), { wrapper: Outer }).result.current;
    expect(seam.mark(status)["data-testid"]).toBe("appeals.detail.status");
  });

  it("dev warning when the page carries seam ids but this client has them off (SSR mismatch)", async () => {
    vi.resetModules();
    const fresh = await import("../src/useInteraction.js");
    const host = document.createElement("div");
    host.innerHTML = '<button data-testid="appeals.list.cta.clicked">x</button>';
    document.body.appendChild(host);
    try {
      renderHook(() => fresh.useInteraction(), { wrapper: wrapper({ testIds: false }) });
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("server and client must read the same build-time flag"));
    } finally {
      host.remove();
    }
  });
});

describe("M1: stable handler identity", () => {
  function churn(analytics: Analytics | undefined): { renders: number; effects: number } {
    const counts = { renders: 0, effects: 0 };
    const Child = memo(function Child(props: { onClick?: () => void }) {
      counts.renders += 1;
      useEffect(() => {
        counts.effects += 1;
      }, [props.onClick]);
      return <button type="button" onClick={props.onClick}>c</button>;
    });
    let bump: () => void = () => undefined;
    function Parent(): ReactElement {
      const seam = useInteraction();
      const [n, setN] = useState(0);
      bump = () => {
        setN((v) => v + 1);
      };
      const onClick = useCallback(() => undefined, []);
      return (
        <>
          <span>{n}</span>
          <Child {...seam(clicked, { onClick })} />
        </>
      );
    }
    render(<Parent />, { wrapper: wrapper(analytics !== undefined ? { analytics } : {}) });
    for (let i = 0; i < 5; i += 1) {
      act(() => {
        bump();
      });
    }
    return counts;
  }

  it("armed: a memo child renders once and its effect runs once over five parent renders", () => {
    expect(churn(armed().analytics)).toEqual({ renders: 1, effects: 1 });
  });

  it("unarmed: the same", () => {
    expect(churn(undefined)).toEqual({ renders: 1, effects: 1 });
  });

  it("the stable wrapper always calls the latest handler and the latest props", () => {
    const { analytics, rec } = armed();
    let state: "new" | "done" = "new";
    const calls: string[] = [];
    const box: { h?: { onClick: () => void } } = {};
    const current = (): { onClick: () => void } => {
      if (box.h === undefined) throw new Error("not rendered");
      return box.h;
    };
    function C(props: { tag: string }): ReactElement {
      const seam = useInteraction();
      box.h = seam(opened, { onClick: () => calls.push(props.tag) }, { props: { state } });
      return <span />;
    }
    const view = render(<C tag="first" />, { wrapper: wrapper({ analytics }) });
    const firstWrapper = current().onClick;
    state = "done";
    view.rerender(<C tag="second" />);
    expect(current().onClick).toBe(firstWrapper);
    current().onClick();
    expect(calls).toEqual(["second"]);
    expect(rec.events[0]?.props).toEqual({ state: "done", kind: "click" });
  });

  it("two rows with the same event and no key keep distinct handlers", () => {
    const { analytics } = armed();
    const calls: string[] = [];
    function List(): ReactElement {
      const seam = useInteraction();
      return (
        <>
          {["a", "b"].map((id) => (
            <button key={id} type="button" {...seam(clicked, { onClick: () => calls.push(id) })}>
              {id}
            </button>
          ))}
        </>
      );
    }
    render(<List />, { wrapper: wrapper({ analytics }) });
    fireEvent.click(screen.getByText("a"));
    fireEvent.click(screen.getByText("b"));
    expect(calls).toEqual(["a", "b"]);
  });

  it("ix.handlers returns stable wrappers too", () => {
    const { analytics } = armed();
    const seen: unknown[] = [];
    function C(): ReactElement {
      const seam = useInteraction();
      const [n, setN] = useState(0);
      seen.push(seam.handlers(clicked, { onSwipedLeft: () => undefined }).onSwipedLeft);
      return (
        <button
          type="button"
          onClick={() => {
            setN(n + 1);
          }}
        >
          go
        </button>
      );
    }
    render(<C />, { wrapper: wrapper({ analytics }) });
    fireEvent.click(screen.getByText("go"));
    expect(seen).toHaveLength(2);
    expect(seen[0]).toBe(seen[1]);
  });

  it("a render React discards never re-points the handler the visible UI calls", async () => {
    const { analytics } = armed();
    const calls: number[] = [];
    const never = new Promise<never>(() => undefined);
    let go: (v: number) => void = () => undefined;
    function Suspends(props: { v: number }): ReactElement {
      if (props.v === 2) use(never);
      return <span>v{props.v}</span>;
    }
    function C(): ReactElement {
      const seam = useInteraction();
      const [v, setV] = useState(1);
      go = (next) => {
        startTransition(() => {
          setV(next);
        });
      };
      return (
        <>
          <button type="button" {...seam(clicked, { onClick: () => calls.push(v) })}>
            btn
          </button>
          <Suspends v={v} />
        </>
      );
    }
    render(
      <Suspense fallback={<span>loading</span>}>
        <C />
      </Suspense>,
      { wrapper: wrapper({ analytics }) }
    );
    await act(async () => {
      go(2);
      await Promise.resolve();
    });
    expect(screen.getByText("v1")).toBeTruthy(); // the transition is suspended: v1 stays committed
    fireEvent.click(screen.getByText("btn"));
    expect(calls).toEqual([1]);
  });

  it("a paged list keeps the slot map bounded: rows that left are dropped after commit", () => {
    const { analytics } = armed();
    let seam: Interaction | undefined;
    function Page(props: { page: number }): ReactElement {
      seam = useInteraction();
      const s = seam;
      const ids = Array.from({ length: 50 }, (_, i) => `r${String(props.page * 50 + i)}`);
      return (
        <>
          {ids.map((id) => (
            <button key={id} type="button" {...s(clicked, { onClick: () => undefined }, { key: id })}>
              {id}
            </button>
          ))}
        </>
      );
    }
    const view = render(<Page page={0} />, { wrapper: wrapper({ analytics }) });
    const sizes: number[] = [];
    for (let page = 1; page <= 20; page += 1) {
      view.rerender(<Page page={page} />);
      sizes.push(liveSlotCount(seam as Interaction));
    }
    expect(Math.max(...sizes)).toBe(50);
    fireEvent.click(screen.getByText("r1000"));
  });
});

describe("recording", () => {
  it("an integer prop of 7+ digits is recorded with a development warning; 6 digits are quiet", () => {
    const { analytics, rec } = armed();
    const seam = ix({ analytics });
    seam(scrolled, { onClick: () => undefined }, { props: { depth: 123456, reached_end: false } }).onClick();
    expect(warn).not.toHaveBeenCalledWith(expect.stringContaining("7+ digits"));
    seam(scrolled, { onClick: () => undefined }, { props: { depth: 4155550123, reached_end: false } }).onClick();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("appeals.list.scrolled depth: an integer of 7+ digits"));
    expect(rec.events.map((e) => e.props["depth"])).toEqual([123456, 4155550123]);
  });

  it("one record per handler call, with the kind derived from the handler name", () => {
    const { analytics, rec } = armed();
    const onClick = vi.fn();
    const props = ix({ analytics })(opened, { onClick }, { key: "A1", props: { state: "new" } });
    props.onClick();
    props.onClick();
    expect(onClick).toHaveBeenCalledTimes(2);
    expect(rec.events.map((e) => e.name)).toEqual([opened.name, opened.name]);
    expect(rec.events[0]?.props).toEqual({ state: "new", kind: "click" });
  });

  it("the key never reaches analytics", () => {
    const { analytics, rec } = armed();
    ix({ analytics, testIds: true })(opened, { onClick: () => undefined }, { key: "A1", props: { state: "new" } }).onClick();
    expect(JSON.stringify(rec.events)).not.toContain("A1");
  });

  it("(c) props as a function receive the handler's arguments", () => {
    const { analytics, rec } = armed();
    const seen: unknown[] = [];
    const onDragEnd = (e: { over: { id: string } }, extra: number): void => {
      seen.push(e, extra);
    };
    const props = ix({ analytics })(moved, { onDragEnd }, {
      props: (e, extra) => {
        seen.push(["props", e, extra]);
        return { to: e.over.id };
      },
    });
    props.onDragEnd({ over: { id: "done" } }, 3);
    expect(seen[0]).toEqual(["props", { over: { id: "done" } }, 3]);
    expect(seen.slice(1)).toEqual([{ over: { id: "done" } }, 3]);
    expect(rec.events[0]?.props).toEqual({ to: "done", kind: "drag" });
  });

  it("ix.handlers wraps several handlers; each records with its own kind", () => {
    const { analytics, rec } = armed();
    const props = ix({ analytics }).handlers(opened, {
      onSwipedLeft: () => undefined,
      onKeyDown: () => undefined,
    }, { props: { state: "new" } });
    props.onSwipedLeft();
    props.onKeyDown();
    expect(rec.events.map((e) => e.props["kind"])).toEqual(["swipe", "key"]);
    expect(Object.keys(props)).not.toContain("data-testid");
  });

  it("opts.kind overrides the table", () => {
    const { analytics, rec } = armed();
    ix({ analytics })(opened, { onChange: () => undefined }, { kind: "toggle", props: { state: "new" } }).onChange();
    expect(rec.events[0]?.props["kind"]).toBe("toggle");
  });

  it("a throwing analytics never stops the handler; outside tests it is only logged", () => {
    const broken: Analytics = {
      ...armed().analytics,
      track: () => {
        throw new Error("boom");
      },
    };
    const onClick = vi.fn();
    const props = ix({ analytics: broken })(opened, { onClick }, { props: { state: "new" } });
    expect(() => {
      props.onClick();
    }).toThrow("boom");
    expect(onClick).toHaveBeenCalledTimes(1);
    vi.stubEnv("NODE_ENV", "development");
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      expect(() => {
        props.onClick();
      }).not.toThrow();
      expect(onClick).toHaveBeenCalledTimes(2);
      expect(error).toHaveBeenCalledTimes(1);
    } finally {
      error.mockRestore();
    }
  });

  it("kind table: the handler names the lint reads map to the canon kinds", () => {
    expect(HANDLER_KINDS["onClick"]).toBe("click");
    expect(HANDLER_KINDS["onSubmit"]).toBe("submit");
    expect(HANDLER_KINDS["onFinish"]).toBe("submit");
    expect(HANDLER_KINDS["onChange"]).toBe("select");
    expect(HANDLER_KINDS["onSelect"]).toBe("select");
    expect(HANDLER_KINDS["onDragEnd"]).toBe("drag");
    expect(HANDLER_KINDS["onDrop"]).toBe("drag");
    expect(interactionKindOf("onSwipedSomewhere")).toBe("swipe");
    expect(interactionKindOf("onWhatever")).toBe("click");
  });
});

describe("M3: no user text, structurally", () => {
  it("an undeclared prop, a value outside oneOf, an id that is not an id, nested values: rejected", () => {
    const { analytics, rec } = armed();
    const seam = ix({ analytics });
    const bad: [Record<string, unknown>, RegExp][] = [
      [{ state: "new", extra: "x" }, /extra: not declared/],
      [{ state: "maybe" }, /state: not one of the declared options/],
      [{ state: { nested: "new" } }, /state: objects and arrays are not props/],
      [{ state: ["new"] }, /state: objects and arrays are not props/],
      [{ state: "new", kind: "x" }, /kind: the prop name kind is reserved/],
    ];
    for (const [props, reason] of bad) {
      const onClick = vi.fn();
      const h = seam(opened, { onClick }, { props: props as { state: "new" } });
      expect(() => {
        h.onClick();
      }).toThrow(reason);
      expect(onClick).toHaveBeenCalledTimes(1);
    }
    const idBad = seam(moved, { onDrop: () => undefined }, { props: { to: "two words" } });
    expect(() => {
      idBad.onDrop();
    }).toThrow(/to: does not match/);
    // The rejected props never reached the facade.
    expect(JSON.stringify(rec.events)).not.toMatch(/extra|maybe|nested|two words/);
  });

  it("a free-text string prop is refused by the seam (and at compile time)", () => {
    const { analytics, rec } = armed();
    const seam = ix({ analytics });
    // @ts-expect-error searched declares a free-text prop: the seam refuses it
    const h = seam(searched, { onClick: () => undefined }, { props: { q: "Toyota" } });
    expect(() => {
      h.onClick();
    }).toThrow(/q: a free-text string prop/);
    expect(rec.events[0]?.props).toEqual({ kind: "click" });
  });

  it("onChange of a text field is never recorded per keystroke, and never with the value", () => {
    const { analytics, rec } = armed();
    let thrown: unknown = null;
    function C(): ReactElement {
      const seam = useInteraction();
      const h = seam(moved, { onChange: () => undefined }, {
        props: (e: { target: { value: string } }) => ({ to: e.target.value }),
      });
      return (
        <input
          aria-label="in"
          onChange={(e) => {
            try {
              h.onChange(e);
            } catch (error) {
              thrown = error;
            }
          }}
        />
      );
    }
    render(<C />, { wrapper: wrapper({ analytics }) });
    fireEvent.change(screen.getByLabelText("in"), { target: { value: "secretword" } });
    expect(String(thrown)).toContain("use ix.field");
    expect(JSON.stringify(rec.events)).not.toContain("secretword");
  });

  it("ix.field records one edit when focus leaves a changed field", () => {
    const { analytics, rec } = armed();
    const onChange = vi.fn();
    function C(): ReactElement {
      const seam = useInteraction();
      return <input aria-label="f" {...seam.field(edited, { onChange })} />;
    }
    render(<C />, { wrapper: wrapper({ analytics }) });
    const input = screen.getByLabelText("f");
    fireEvent.focus(input);
    fireEvent.blur(input);
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "a" } });
    fireEvent.change(input, { target: { value: "ab" } });
    fireEvent.blur(input);
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(rec.events.map((e) => [e.name, e.props])).toEqual([[edited.name, { kind: "edit" }]]);
  });
});

describe("one counting handler per ix(…) call", () => {
  it("a second handler is a double count: reported, passed through unrecorded", () => {
    const { analytics } = armed();
    expect(() =>
      ix({ analytics })(clicked, { onChange: () => undefined, onClick: () => undefined })
    ).toThrow(/one counting handler per ix/);
    vi.stubEnv("NODE_ENV", "development");
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const { analytics: a2, rec } = armed();
      const onClick = vi.fn();
      const h = ix({ analytics: a2 })(clicked, { onChange: () => undefined, onClick });
      expect(h.onClick).toBe(onClick);
      h.onChange();
      h.onClick();
      expect(rec.events).toHaveLength(1);
      expect(error).toHaveBeenCalledWith(expect.stringContaining("one counting handler"));
    } finally {
      error.mockRestore();
    }
  });
});

describe("(f) flow steps", () => {
  it("ix.flow records nothing and passes the handlers through untouched", () => {
    const { analytics, rec } = armed();
    const onClick = vi.fn();
    const props = ix({ analytics }).flow(status, { onClick });
    expect(props.onClick).toBe(onClick);
    props.onClick();
    expect(rec.events).toEqual([]);
  });

  it("a flow emission inside ix(…) still warns as a double count", () => {
    const { analytics } = armed();
    const machine = createFlowMachine<{ step: string }>({
      id: "billing.checkout",
      initial: { step: "idle" },
      analytics,
    });
    const props = ix({ analytics })(opened, {
      onClick: () => {
        machine.to({ step: "paying" });
      },
    }, { props: { state: "new" } });
    props.onClick();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("double-count"));
    expect(String(warn.mock.calls[0]?.[0])).toContain("flow.billing.checkout.paying");
  });

  it("ix.untracked records nothing; an unknown reason is a violation", () => {
    const { analytics, rec } = armed();
    const seam = ix({ analytics });
    const onChange = vi.fn();
    seam.untracked(status, "typing", { onChange }).onChange();
    expect(rec.events).toEqual([]);
    expect(() => seam.untracked(status, "because" as "typing", { onChange })).toThrow(
      /unknown reason "because"/
    );
  });
});

function scroller(height: { value: number }, viewport: number): HTMLDivElement {
  const el = document.createElement("div");
  Object.defineProperty(el, "scrollHeight", { get: () => height.value });
  Object.defineProperty(el, "clientHeight", { value: viewport });
  Object.defineProperty(el, "scrollWidth", { value: 0 });
  Object.defineProperty(el, "clientWidth", { value: 0 });
  return el;
}

/** The person scrolls `el` to `top` with the wheel. */
function wheelTo(props: ScrollProps, el: HTMLDivElement, top: number): void {
  props.onWheelCapture({ currentTarget: el, deltaX: 0, deltaY: top >= el.scrollTop ? 40 : -40 });
  el.scrollTop = top;
  props.onScroll({ currentTarget: el });
}

/** The app scrolls `el` to `top` (no input). */
function appScrollTo(props: ScrollProps, el: HTMLDivElement, top: number): void {
  el.scrollTop = top;
  props.onScroll({ currentTarget: el });
}

describe("(d) ix.scroll sampling", () => {
  it("a full pass records at most the four buckets; a second pass records nothing", () => {
    vi.useFakeTimers();
    const { analytics, rec } = armed();
    const props = ix({ analytics }).scroll(scrolled);
    const el = scroller({ value: 1100 }, 100);
    const pass = (): void => {
      for (let top = 0; top <= 1000; top += 10) {
        wheelTo(props, el, top);
        vi.advanceTimersByTime(200);
      }
    };
    pass();
    expect(rec.events.map((e) => e.props)).toEqual([
      { depth: 25, reached_end: false, kind: "scroll" },
      { depth: 50, reached_end: false, kind: "scroll" },
      { depth: 75, reached_end: false, kind: "scroll" },
      { depth: 100, reached_end: true, kind: "scroll" },
    ]);
    wheelTo(props, el, 0);
    pass();
    expect(rec.events).toHaveLength(4);
  });

  it("nothing is recorded before the scroll settles (150 ms idle)", () => {
    vi.useFakeTimers();
    const { analytics, rec } = armed();
    const props = ix({ analytics }).scroll(scrolled);
    const el = scroller({ value: 1100 }, 100);
    wheelTo(props, el, 600);
    vi.advanceTimersByTime(149);
    expect(rec.events).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(rec.events).toHaveLength(1);
  });

  it("the extent is read at settle time: content that grew meanwhile is measured as it is then", () => {
    vi.useFakeTimers();
    const { analytics, rec } = armed();
    const props = ix({ analytics }).scroll(scrolled);
    const height = { value: 1100 };
    const el = scroller(height, 100);
    wheelTo(props, el, 1000); // the end, as measured now
    height.value = 2100; // a page of results arrived before the settle
    vi.advanceTimersByTime(200);
    expect(rec.events.map((e) => e.props["depth"])).toEqual([50]);
  });

  it("a new appearance of the container (a new element) starts a new sampler", () => {
    vi.useFakeTimers();
    const { analytics, rec } = armed();
    const props = ix({ analytics }).scroll(scrolled);
    for (const el of [scroller({ value: 1100 }, 100), scroller({ value: 1100 }, 100)]) {
      wheelTo(props, el, 1000);
      vi.advanceTimersByTime(200);
    }
    expect(rec.events.map((e) => e.props["depth"])).toEqual([100, 100]);
  });

  it("useScreenScroll samples the page, one sampler per route; a pending settle is not moved to the next route", () => {
    vi.useFakeTimers();
    const { analytics, rec } = armed();
    const root = document.documentElement;
    Object.defineProperty(root, "scrollHeight", { value: 2000, configurable: true });
    Object.defineProperty(root, "clientHeight", { value: 1000, configurable: true });
    renderHook(() => {
      useScreenScroll(scrolled);
    }, { wrapper: wrapper({ analytics }) });
    const scrollTo = (top: number, wait = 200, user = true): void => {
      root.scrollTop = top;
      act(() => {
        if (user) window.dispatchEvent(new WheelEvent("wheel", { deltaY: 40 }));
        window.dispatchEvent(new Event("scroll"));
      });
      vi.advanceTimersByTime(wait);
    };
    scrollTo(1000, 200, false); // the app restored a position: not the person's
    expect(rec.events).toHaveLength(0);
    window.history.pushState({}, "", "/first");
    scrollTo(1000);
    scrollTo(1000);
    expect(rec.events.map((e) => e.props["depth"])).toEqual([100]);
    window.history.pushState({}, "", "/other");
    scrollTo(1000);
    expect(rec.events.map((e) => e.props["depth"])).toEqual([100, 100]);
    window.history.pushState({}, "", "/third");
    scrollTo(600, 10); // pending on /third…
    window.history.pushState({}, "", "/fourth"); // …navigated away before the settle
    vi.advanceTimersByTime(500);
    expect(rec.events).toHaveLength(2);
    window.history.pushState({}, "", "/");
  });
});

describe("(d2) ix.scroll counts only the person's scrolling", () => {
  it("a thread the app pins to the bottom on open records nothing", () => {
    vi.useFakeTimers();
    const { analytics, rec } = armed();
    const props = ix({ analytics }).scroll(scrolled);
    const el = scroller({ value: 1100 }, 100);
    appScrollTo(props, el, 1000);
    vi.advanceTimersByTime(1000);
    expect(rec.events).toHaveLength(0);
    // The baseline it set is not recorded later either; deeper than it is.
    wheelTo(props, el, 990);
    vi.advanceTimersByTime(200);
    expect(rec.events).toHaveLength(0);
  });

  it("anchor end: scrolling up into history from the pinned bottom records depth from the end", () => {
    vi.useFakeTimers();
    const { analytics, rec } = armed();
    const props = ix({ analytics }).scroll(scrolled, { anchor: "end" });
    const el = scroller({ value: 1100 }, 100);
    appScrollTo(props, el, 1000); // pinned to the newest message
    vi.advanceTimersByTime(200);
    for (const top of [700, 400, 0]) {
      wheelTo(props, el, top);
      vi.advanceTimersByTime(200);
    }
    expect(rec.events.map((e) => e.props)).toEqual([
      { depth: 25, reached_end: false, kind: "scroll" },
      { depth: 50, reached_end: false, kind: "scroll" },
      { depth: 100, reached_end: true, kind: "scroll" },
    ]);
  });

  it("anchor start (the default) never records scrolling up from a pinned bottom", () => {
    vi.useFakeTimers();
    const { analytics, rec } = armed();
    const props = ix({ analytics }).scroll(scrolled);
    const el = scroller({ value: 1100 }, 100);
    appScrollTo(props, el, 1000);
    for (const top of [700, 400, 0]) {
      wheelTo(props, el, top);
      vi.advanceTimersByTime(200);
    }
    expect(rec.events).toHaveLength(0);
  });

  it("the mark lasts one settle window: a later app scroll is not the person's", () => {
    vi.useFakeTimers();
    const { analytics, rec } = armed();
    const props = ix({ analytics }).scroll(scrolled);
    const el = scroller({ value: 1100 }, 100);
    props.onWheelCapture({ currentTarget: el, deltaX: 0, deltaY: 40 }); // a wheel that moved nothing
    vi.advanceTimersByTime(500);
    appScrollTo(props, el, 600);
    vi.advanceTimersByTime(200);
    expect(rec.events).toHaveLength(0);
  });

  it("touch: a gesture along the axis counts, with its momentum; a sideways one does not", () => {
    vi.useFakeTimers();
    const { analytics, rec } = armed();
    const props = ix({ analytics }).scroll(scrolled);
    const el = scroller({ value: 1100 }, 100);
    const touch = (x: number, y: number) => ({ currentTarget: el, touches: [{ clientX: x, clientY: y }] });
    // A swipe-to-reply on a row: sideways first, then drifts down.
    props.onTouchStartCapture(touch(100, 100));
    props.onTouchMoveCapture(touch(140, 102));
    props.onTouchMoveCapture(touch(150, 130));
    appScrollTo(props, el, 300);
    props.onTouchEndCapture();
    vi.advanceTimersByTime(200);
    expect(rec.events).toHaveLength(0);
    // A drag up the list, released mid-flight: the fling keeps scrolling.
    props.onTouchStartCapture(touch(100, 300));
    props.onTouchMoveCapture(touch(101, 250));
    appScrollTo(props, el, 500);
    props.onTouchEndCapture();
    for (const top of [600, 700, 800]) {
      vi.advanceTimersByTime(16);
      appScrollTo(props, el, top);
    }
    vi.advanceTimersByTime(200);
    expect(rec.events.map((e) => e.props["depth"])).toEqual([75]);
  });

  it("keys: PageDown counts, a key typed into a field inside does not", () => {
    vi.useFakeTimers();
    const { analytics, rec } = armed();
    const props = ix({ analytics }).scroll(scrolled);
    const el = scroller({ value: 1100 }, 100);
    const input = document.createElement("input");
    props.onKeyDownCapture({ currentTarget: el, key: " ", target: input });
    appScrollTo(props, el, 300);
    vi.advanceTimersByTime(200);
    expect(rec.events).toHaveLength(0);
    props.onKeyDownCapture({ currentTarget: el, key: "PageDown", target: el });
    appScrollTo(props, el, 600);
    vi.advanceTimersByTime(200);
    expect(rec.events.map((e) => e.props["depth"])).toEqual([50]);
  });

  it("a horizontal container counts a sideways wheel, and a vertical-only wheel (it scrolls it too)", () => {
    vi.useFakeTimers();
    const { analytics, rec } = armed();
    const props = ix({ analytics }).scroll(scrolled);
    const el = document.createElement("div");
    Object.defineProperty(el, "scrollHeight", { value: 0 });
    Object.defineProperty(el, "clientHeight", { value: 0 });
    Object.defineProperty(el, "scrollWidth", { value: 1100 });
    Object.defineProperty(el, "clientWidth", { value: 100 });
    props.onWheelCapture({ currentTarget: el, deltaX: 0, deltaY: 40 });
    el.scrollLeft = 600;
    props.onScroll({ currentTarget: el });
    vi.advanceTimersByTime(200);
    expect(rec.events.map((e) => e.props["depth"])).toEqual([50]);
  });

  it("a press on the scrollbar counts until the button is released", () => {
    vi.useFakeTimers();
    const { analytics, rec } = armed();
    const props = ix({ analytics }).scroll(scrolled);
    const el = scroller({ value: 1100 }, 100);
    props.onPointerDownCapture({ currentTarget: el, target: el });
    vi.advanceTimersByTime(400); // the drag paused
    appScrollTo(props, el, 600);
    vi.advanceTimersByTime(200);
    expect(rec.events.map((e) => e.props["depth"])).toEqual([50]);
    window.dispatchEvent(new MouseEvent("pointermove", { buttons: 0 }));
    vi.advanceTimersByTime(400);
    appScrollTo(props, el, 1000);
    vi.advanceTimersByTime(200);
    expect(rec.events).toHaveLength(1);
    // A press on a child (a row) is not the scrollbar.
    const row = document.createElement("div");
    props.onPointerDownCapture({ currentTarget: el, target: row });
    vi.advanceTimersByTime(400);
    appScrollTo(props, el, 1000);
    vi.advanceTimersByTime(200);
    expect(rec.events).toHaveLength(1);
  });
});

describe("(d3) the person's scroll has bounds", () => {
  it("momentum counts at most SCROLL_FLING_MAX_MS after the last input: a long app animation is not the person's", () => {
    vi.useFakeTimers();
    const { analytics, rec } = armed();
    const props = ix({ analytics }).scroll(scrolled);
    const el = scroller({ value: 1100 }, 100);
    props.onWheelCapture({ currentTarget: el, deltaX: 0, deltaY: 1 });
    // The app animates to the end over 2 s, a scroll event every 16 ms.
    for (let t = 0; t <= 2000; t += 16) {
      appScrollTo(props, el, t / 2);
      vi.advanceTimersByTime(16);
    }
    vi.advanceTimersByTime(500);
    // Up to 1.5 s (position 744) it may be the fling of that wheel; past it, the app's.
    expect(rec.events.map((e) => e.props["depth"])).toEqual([50]);
    expect(SCROLL_FLING_MAX_MS).toBe(1500);
  });

  it("a baseline the app set holds only until the person scrolls back above it: their own way down records", () => {
    vi.useFakeTimers();
    const { analytics, rec } = armed();
    const props = ix({ analytics }).scroll(scrolled);
    const el = scroller({ value: 1100 }, 100);
    appScrollTo(props, el, 1000); // the app restored the end
    vi.advanceTimersByTime(200);
    wheelTo(props, el, 900); // still inside the baseline's bucket
    vi.advanceTimersByTime(200);
    expect(rec.events).toHaveLength(0);
    wheelTo(props, el, 400);
    vi.advanceTimersByTime(200);
    expect(rec.events).toHaveLength(0);
    wheelTo(props, el, 1000);
    vi.advanceTimersByTime(200);
    expect(rec.events.map((e) => e.props["depth"])).toEqual([100]);
  });

  it("useScreenScroll: a press on the page's scrollbar (the root, or its gutter) counts; a press on content does not", () => {
    vi.useFakeTimers();
    const root = document.documentElement;
    Object.defineProperty(root, "scrollHeight", { value: 2000, configurable: true });
    Object.defineProperty(root, "clientHeight", { value: 1000, configurable: true });
    Object.defineProperty(root, "clientWidth", { value: 1000, configurable: true });
    try {
      const run = (press: () => void): number[] => {
        const { analytics, rec } = armed();
        const hook = renderHook(() => {
          useScreenScroll(scrolled);
        }, { wrapper: wrapper({ analytics }) });
        root.scrollTop = 0;
        act(press);
        for (const top of [300, 600, 1000]) {
          root.scrollTop = top;
          act(() => {
            window.dispatchEvent(new Event("scroll"));
          });
          vi.advanceTimersByTime(20);
        }
        vi.advanceTimersByTime(500);
        act(() => {
          window.dispatchEvent(new MouseEvent("pointerup"));
        });
        hook.unmount();
        return rec.events.map((e) => e.props["depth"] as number);
      };
      expect(run(() => root.dispatchEvent(new Event("pointerdown", { bubbles: true })))).toEqual([100]);
      expect(run(() => document.body.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 1005 })))).toEqual([100]);
      expect(run(() => document.body.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 500 })))).toEqual([]);
    } finally {
      Object.defineProperty(root, "clientWidth", { value: 0, configurable: true });
      root.scrollTop = 0;
    }
  });
});

describe("(e) optional props", () => {
  const dropped = defineEvent({
    name: "board.card.dropped",
    description: "A card was dropped; outside any column when to is absent",
    props: { to: prop.optional(prop.id("Target column id")) },
  });

  it("an absent optional prop is omitted, a present one is checked like any other", () => {
    const { analytics, rec } = armed();
    const seam = ix({ analytics });
    seam(dropped, { onDragEnd: () => undefined }).onDragEnd();
    seam(dropped, { onDragEnd: () => undefined }, { props: { to: "col-2" } }).onDragEnd();
    expect(rec.events.map((e) => e.props)).toEqual([{ kind: "drag" }, { to: "col-2", kind: "drag" }]);
    expect(() => {
      seam(dropped, { onDragEnd: () => undefined }, { props: { to: "not an id" } }).onDragEnd();
    }).toThrow(/does not match/);
    expect(dropped.props["to"]?.optional).toBe(true);
  });
});
