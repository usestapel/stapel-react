import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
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
  recordingProvider,
  testId,
  useInteraction,
  useScreenScroll,
  HANDLER_KINDS,
  interactionKindOf,
} from "../src/index.js";
import type { Interaction, RecordingProvider } from "../src/index.js";

const client = createStapelClient({ baseUrl: "https://api.test" });

const opened = defineEvent({
  name: "appeals.list.item.opened",
  description: "An appeal row was opened",
  props: { state: prop.oneOf(["new", "done"], "Appeal state") },
});
const moved = defineEvent({
  name: "board.card.moved",
  description: "A card was dropped on a column",
  props: { to: prop.string("Target column id") },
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

function armed(): { analytics: Analytics; rec: RecordingProvider } {
  const rec = recordingProvider();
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

  it("ix.scroll is inert without an instance", () => {
    const props = ix({}).scroll(scrolled);
    expect(() => {
      props.onScroll({ currentTarget: document.createElement("div") });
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
  });

  it("flag on: a key outside [A-Za-z0-9_-]{1,64} throws; flag off it is never evaluated", () => {
    expect(() => ix({ testIds: true }).mark(status, "has space")).toThrow(/must match/);
    expect(() => ix({ testIds: true }).mark(status, "x".repeat(65))).toThrow(/must match/);
    expect(() => ix({ testIds: false }).mark(status, "has space")).not.toThrow();
    expect(testId(status, "ok_1-2")).toBe("appeals.detail.status#ok_1-2");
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
});

describe("recording", () => {
  it("one record per handler call, with the kind derived from the handler name", () => {
    const { analytics, rec } = armed();
    const seam = ix({ analytics });
    const onClick = vi.fn();
    const props = seam(opened, { onClick }, { key: "A1", props: { state: "new" } });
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

  it("wraps every handler given; each records with its own kind", () => {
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

  it("a throwing analytics never stops the handler (outside tests it is only logged)", () => {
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
      vi.unstubAllEnvs();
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

  it("ix.untracked records nothing; an unknown reason warns in development", () => {
    const { analytics, rec } = armed();
    const seam = ix({ analytics });
    const onChange = vi.fn();
    seam.untracked(status, "typing", { onChange }).onChange();
    expect(rec.events).toEqual([]);
    seam.untracked(status, "because" as "typing", { onChange });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('unknown reason "because"'));
  });
});

function scroller(height: number, viewport: number): HTMLDivElement {
  const el = document.createElement("div");
  Object.defineProperty(el, "scrollHeight", { value: height });
  Object.defineProperty(el, "clientHeight", { value: viewport });
  Object.defineProperty(el, "scrollWidth", { value: 0 });
  Object.defineProperty(el, "clientWidth", { value: 0 });
  return el;
}

describe("(d) ix.scroll sampling", () => {
  it("a full pass records at most the four buckets; a second pass records nothing", () => {
    vi.useFakeTimers();
    const { analytics, rec } = armed();
    const props = ix({ analytics }).scroll(scrolled);
    const el = scroller(1100, 100);
    const pass = (): void => {
      for (let top = 0; top <= 1000; top += 10) {
        el.scrollTop = top;
        props.onScroll({ currentTarget: el });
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
    el.scrollTop = 0;
    props.onScroll({ currentTarget: el });
    pass();
    expect(rec.events).toHaveLength(4);
  });

  it("nothing is recorded before the scroll settles (150 ms idle)", () => {
    vi.useFakeTimers();
    const { analytics, rec } = armed();
    const props = ix({ analytics }).scroll(scrolled);
    const el = scroller(1100, 100);
    el.scrollTop = 600;
    props.onScroll({ currentTarget: el });
    vi.advanceTimersByTime(149);
    expect(rec.events).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(rec.events).toHaveLength(1);
  });

  it("useScreenScroll samples the page, one sampler per route", () => {
    vi.useFakeTimers();
    const { analytics, rec } = armed();
    const root = document.documentElement;
    Object.defineProperty(root, "scrollHeight", { value: 2000, configurable: true });
    Object.defineProperty(root, "clientHeight", { value: 1000, configurable: true });
    renderHook(() => {
      useScreenScroll(scrolled);
    }, { wrapper: wrapper({ analytics }) });
    const scrollTo = (top: number): void => {
      root.scrollTop = top;
      act(() => {
        window.dispatchEvent(new Event("scroll"));
      });
      vi.advanceTimersByTime(200);
    };
    scrollTo(1000);
    scrollTo(1000);
    expect(rec.events.map((e) => e.props["depth"])).toEqual([100]);
    window.history.pushState({}, "", "/other");
    scrollTo(1000);
    expect(rec.events.map((e) => e.props["depth"])).toEqual([100, 100]);
    window.history.pushState({}, "", "/");
  });
});
