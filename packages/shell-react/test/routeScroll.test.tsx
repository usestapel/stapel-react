/**
 * WHERE A ROUTE LANDS.
 *
 * The defect this file is the gate for: a single-page app changes the address
 * without loading a document, so nothing moves the viewport, and a listing
 * opened from two thousand pixels down a feed came up already scrolled past
 * its own photographs.
 *
 * Four rules, and each is a separate `it` because each has its own way of
 * being wrong:
 *
 *  1. a PUSH to another page lands at the top;
 *  2. a POP restores the offset that entry was left at — the other half of
 *     the same complaint, and the half a naive "scroll to top on every
 *     navigation" breaks;
 *  3. the same page under a different query (a chip, a tab, `?step=`) does
 *     not move at all;
 *  4. a hash link still reaches its target.
 *
 * ── What jsdom can and cannot say here ────────────────────────────────────
 *
 * jsdom lays nothing out: `scrollY` is always 0 and `scrollTo` is a stub. So
 * the viewport is FAKED — one writable offset, `scrollTo` writes it and fires
 * a `scroll` event exactly as a browser does, and `scrollDown` is a reader's
 * flick. Every claim below is then about the offset this hook leaves behind,
 * which is the whole of what it decides. The document's height is faked the same
 * way for the cases about a page that is still growing, and `scrollTo` clamps
 * to it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Link, MemoryRouter, Outlet, Route, Routes, useLocation, useNavigate } from "react-router";
import { useLayoutEffect } from "react";
import type { ReactElement } from "react";
import { I18nProvider, createI18n } from "@stapel/core";
import { PublicShell } from "../src/default/PublicShell.js";
import { RESTORE_WAIT_MS, useRouteScrollReset } from "../src/headless/routeScroll.js";
import { registerShellI18n } from "../src/i18n/keys.js";

/** The faked viewport: the offset, and every move written to it. */
interface Viewport {
  readonly moves: readonly number[];
  offset: () => number;
  scrollDown: (to: number) => void;
  /** Moved, with the `scroll` event still to come. */
  jump: (to: number) => void;
}

let viewport: Viewport;

beforeEach(() => {
  let y = 0;
  const moves: number[] = [];
  Object.defineProperty(window, "scrollY", {
    configurable: true,
    get: () => y,
  });
  window.scrollTo = ((x: number, top: number): void => {
    y = top;
    moves.push(top);
    window.dispatchEvent(new Event("scroll"));
  }) as typeof window.scrollTo;
  viewport = {
    moves,
    offset: () => y,
    scrollDown: (to: number) => {
      y = to;
      window.dispatchEvent(new Event("scroll"));
    },
    jump: (to: number) => {
      y = to;
    },
  };
});

afterEach(() => {
  cleanup();
  window.history.scrollRestoration = "auto";
});

/** A chrome with an `<Outlet/>` and nothing else — the shape the rule is
 * about, without antd or a nav tree in the way. */
function Chrome(props: { readonly enabled?: boolean }): ReactElement {
  useRouteScrollReset(props.enabled ?? true);
  return <Outlet />;
}

function Feed(): ReactElement {
  const navigate = useNavigate();
  return (
    <div>
      <Link to="/l/7">card</Link>
      <Link to="/?sort=new">sort</Link>
      <Link to="/#terms">anchor</Link>
      <button onClick={() => navigate("/l/7", { replace: true })}>replace</button>
      <button onClick={() => navigate("/?page=1", { replace: true })}>canonical</button>
      <div id="terms">terms</div>
    </div>
  );
}

function Listing(): ReactElement {
  const navigate = useNavigate();
  return (
    <div>
      <span>listing</span>
      <button onClick={() => navigate(-1)}>back</button>
    </div>
  );
}

function app(chrome: ReactElement): ReactElement {
  return (
    <MemoryRouter initialEntries={["/"]}>
      <Routes>
        <Route element={chrome}>
          <Route path="/" element={<Feed />} />
          <Route path="/l/:id" element={<Listing />} />
        </Route>
      </Routes>
    </MemoryRouter>
  );
}

describe("useRouteScrollReset", () => {
  it("lands a PUSH to another page at the top", () => {
    render(app(<Chrome />));
    viewport.scrollDown(2500);
    fireEvent.click(screen.getByText("card"));
    expect(screen.getByText("listing")).toBeDefined();
    expect(viewport.offset()).toBe(0);
  });

  it("restores the feed's offset on a POP", () => {
    render(app(<Chrome />));
    viewport.scrollDown(2500);
    fireEvent.click(screen.getByText("card"));
    expect(viewport.offset()).toBe(0);
    fireEvent.click(screen.getByText("back"));
    expect(screen.getByText("card")).toBeDefined();
    expect(viewport.offset()).toBe(2500);
  });

  it("leaves the page alone when only the query changes", () => {
    render(app(<Chrome />));
    viewport.scrollDown(1200);
    fireEvent.click(screen.getByText("sort"));
    expect(viewport.offset()).toBe(1200);
    expect(viewport.moves).toEqual([]);
  });

  it("leaves the page alone on a REPLACE", () => {
    render(app(<Chrome />));
    viewport.scrollDown(800);
    fireEvent.click(screen.getByText("replace"));
    expect(screen.getByText("listing")).toBeDefined();
    expect(viewport.offset()).toBe(800);
  });

  it("lets a hash link reach its target", () => {
    const seen: string[] = [];
    Object.defineProperty(Element.prototype, "scrollIntoView", {
      configurable: true,
      writable: true,
      value: function record(this: Element): void {
        seen.push(this.id);
      },
    });
    render(app(<Chrome />));
    viewport.scrollDown(600);
    fireEvent.click(screen.getByText("anchor"));
    expect(seen).toEqual(["terms"]);
    // The target won: nothing scrolled the page to the top over it.
    expect(viewport.moves).toEqual([]);
  });

  it("takes history.scrollRestoration only while it is enabled", () => {
    const on = render(app(<Chrome />));
    expect(window.history.scrollRestoration).toBe("manual");
    on.unmount();
    expect(window.history.scrollRestoration).toBe("auto");

    window.history.scrollRestoration = "auto";
    render(app(<Chrome enabled={false} />));
    expect(window.history.scrollRestoration).toBe("auto");
    viewport.scrollDown(2500);
    fireEvent.click(screen.getByText("card"));
    expect(viewport.offset()).toBe(2500);
  });
});

describe("the offset a page is left at", () => {
  it("is read before a scroll event has reported it", () => {
    render(app(<Chrome />));
    viewport.jump(2500);
    fireEvent.click(screen.getByText("card"));
    fireEvent.click(screen.getByText("back"));
    expect(viewport.offset()).toBe(2500);
  });

  it("is not the clamp of the page that follows it", () => {
    /** The browser clamping the offset to a shorter page, right after the
     * commit and before any passive effect. */
    function Clamp(): null {
      const { pathname } = useLocation();
      useLayoutEffect(() => {
        if (pathname === "/l/7") viewport.scrollDown(40);
      }, [pathname]);
      return null;
    }
    render(
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route element={<Chrome />}>
            <Route path="/" element={<Feed />} />
            <Route path="/l/:id" element={<Listing />} />
          </Route>
        </Routes>
        <Clamp />
      </MemoryRouter>
    );
    viewport.scrollDown(2500);
    fireEvent.click(screen.getByText("card"));
    fireEvent.click(screen.getByText("back"));
    expect(viewport.offset()).toBe(2500);
  });
});

describe("a page that is not tall enough yet", () => {
  const SCREEN = window.innerHeight;
  let height = 0;

  /** Left at 2500, and back on a page that can only scroll to 300. */
  function returnToSkeleton(): ReturnType<typeof render> {
    const view = render(app(<Chrome />));
    viewport.scrollDown(2500);
    fireEvent.click(screen.getByText("card"));
    height = SCREEN + 300;
    fireEvent.click(screen.getByText("back"));
    expect(viewport.offset()).toBe(300);
    return view;
  }

  function grow(to: number): void {
    height = SCREEN + to;
    vi.advanceTimersByTime(50);
  }

  beforeEach(() => {
    vi.useFakeTimers();
    height = SCREEN + 6000;
    Object.defineProperty(document.documentElement, "scrollHeight", {
      configurable: true,
      get: () => height,
    });
    const free = window.scrollTo as (x: number, top: number) => void;
    window.scrollTo = ((x: number, top: number): void => {
      free(x, Math.min(top, height - SCREEN));
    }) as typeof window.scrollTo;
  });

  afterEach(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(document.documentElement, "scrollHeight");
  });

  it("follows the growth until the offset fits, then lets go", () => {
    returnToSkeleton();
    grow(1200);
    expect(viewport.offset()).toBe(1200);
    grow(6000);
    expect(viewport.offset()).toBe(2500);
    const moves = viewport.moves.length;
    grow(9000);
    expect(viewport.moves).toHaveLength(moves);
  });

  it.each(["wheel", "touchmove"])("stops at the reader's %s", (type) => {
    returnToSkeleton();
    window.dispatchEvent(new Event(type));
    grow(6000);
    expect(viewport.offset()).toBe(300);
  });

  it("stops when the page is moved without a wheel or a touch", () => {
    returnToSkeleton();
    viewport.scrollDown(120);
    vi.advanceTimersByTime(50);
    grow(6000);
    expect(viewport.offset()).toBe(120);
  });

  it("gives up when the time runs out", () => {
    returnToSkeleton();
    vi.advanceTimersByTime(RESTORE_WAIT_MS + 100);
    grow(6000);
    expect(viewport.offset()).toBe(300);
  });

  it("keeps the offset of a page left again before it grew", () => {
    returnToSkeleton();
    fireEvent.click(screen.getByText("card"));
    expect(viewport.offset()).toBe(0);
    grow(6000);
    expect(viewport.offset()).toBe(0);
    fireEvent.click(screen.getByText("back"));
    expect(viewport.offset()).toBe(2500);
  });

  it("carries on through a REPLACE of its own address", () => {
    returnToSkeleton();
    fireEvent.click(screen.getByText("canonical"));
    grow(6000);
    expect(viewport.offset()).toBe(2500);
  });

  it("does not follow a redirect to another page", () => {
    returnToSkeleton();
    fireEvent.click(screen.getByText("replace"));
    grow(6000);
    expect(viewport.offset()).toBe(300);
  });

  it("leaves no listener and no frame behind", () => {
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    const view = returnToSkeleton();
    view.unmount();
    const kinds = (calls: readonly (readonly unknown[])[]): unknown[] =>
      calls.map(([type]) => type).filter((type) => type === "wheel" || type === "touchmove");
    expect(kinds(add.mock.calls)).toEqual(["wheel", "touchmove"]);
    expect(kinds(remove.mock.calls)).toEqual(["wheel", "touchmove"]);
    add.mockRestore();
    remove.mockRestore();
    const moves = viewport.moves.length;
    grow(6000);
    expect(viewport.moves).toHaveLength(moves);
  });
});

/** The shells are where the rule has to actually be mounted: a hook nobody
 * calls is the defect with an extra file in it. */
describe("the chromes place the route they render", () => {
  function shell(props: { readonly scrollRestoration?: boolean }): ReactElement {
    const i18n = createI18n({ locale: "en" });
    registerShellI18n(i18n);
    return (
      <I18nProvider i18n={i18n}>
        <MemoryRouter initialEntries={["/"]}>
          <Routes>
            <Route element={<PublicShell nav={[]} {...props} />}>
              <Route path="/" element={<Feed />} />
              <Route path="/l/:id" element={<Listing />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </I18nProvider>
    );
  }

  it("PublicShell resets on a PUSH with no prop at all", () => {
    render(shell({}));
    viewport.scrollDown(2500);
    fireEvent.click(screen.getByText("card"));
    expect(viewport.offset()).toBe(0);
  });

  it("PublicShell hands the viewport back on scrollRestoration={false}", () => {
    render(shell({ scrollRestoration: false }));
    viewport.scrollDown(2500);
    fireEvent.click(screen.getByText("card"));
    expect(viewport.offset()).toBe(2500);
  });
});
