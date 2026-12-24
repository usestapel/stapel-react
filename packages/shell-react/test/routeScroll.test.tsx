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
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { BrowserRouter, Link, MemoryRouter, Outlet, Route, Routes, useLocation, useNavigate } from "react-router";
import { useEffect, useLayoutEffect } from "react";
import type { ReactElement } from "react";
import { I18nProvider, createI18n } from "@stapel/core";
import { PublicShell } from "../src/default/PublicShell.js";
import { useRouteScrollReset } from "../src/headless/routeScroll.js";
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

  it("follows a reader who scrolls while the next page is being prepared", () => {
    let rendering = false;
    /** A page slow enough to render that a scroll event gets in before it is
     * committed. */
    function Slow(): ReactElement {
      if (rendering) {
        rendering = false;
        const start = performance.now();
        while (performance.now() <= start);
        viewport.scrollDown(3200);
      }
      return <Listing />;
    }
    render(
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route element={<Chrome />}>
            <Route path="/" element={<Feed />} />
            <Route path="/l/:id" element={<Slow />} />
          </Route>
        </Routes>
      </MemoryRouter>
    );
    viewport.scrollDown(2500);
    rendering = true;
    fireEvent.click(screen.getByText("card"));
    fireEvent.click(screen.getByText("back"));
    expect(viewport.offset()).toBe(3200);
  });

  it("is not where the browser's own jump to a plain anchor landed", async () => {
    window.history.replaceState(null, "", "/");
    render(
      <BrowserRouter>
        <Routes>
          <Route element={<Chrome />}>
            <Route path="/" element={<Feed />} />
            <Route path="/l/:id" element={<Listing />} />
          </Route>
        </Routes>
      </BrowserRouter>
    );
    fireEvent.click(screen.getByText("card"));
    viewport.scrollDown(900);
    // `<a href="#terms">` with no router link: the browser moves the page,
    // adds an entry with no state and says so with a `popstate`.
    viewport.jump(1572);
    window.history.pushState(null, "", "/l/7#terms");
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate", { state: null }));
    });
    act(() => {
      window.history.back();
    });
    await waitFor(() => {
      expect(viewport.offset()).toBe(900);
    });
    window.history.replaceState(null, "", "/");
  });
});

describe("a page that scrolls itself as it mounts", () => {
  /** The feed and the listing, each with a mount effect of its own. */
  function own(feed: () => void, listing: () => void): ReactElement {
    function OwnFeed(): ReactElement {
      useEffect(feed, []);
      return <Feed />;
    }
    function OwnListing(): ReactElement {
      useEffect(listing, []);
      return <Listing />;
    }
    return (
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route element={<Chrome />}>
            <Route path="/" element={<OwnFeed />} />
            <Route path="/l/:id" element={<OwnListing />} />
          </Route>
        </Routes>
      </MemoryRouter>
    );
  }
  const nothing = (): void => undefined;

  it.each([
    ["to the top", () => window.scrollTo(0, 0)],
    ["to an item", () => viewport.scrollDown(1572)],
  ])("does not lose the reader's place: %s", (_, move) => {
    render(own(move, nothing));
    viewport.scrollDown(2500);
    fireEvent.click(screen.getByText("card"));
    fireEvent.click(screen.getByText("back"));
    expect(viewport.offset()).toBe(2500);
  });

  it.each([
    ["a focused field", () => viewport.jump(861)],
    ["an item", () => viewport.scrollDown(1572)],
  ])("is opened by a PUSH at the top: %s", (_, move) => {
    render(own(nothing, move));
    viewport.scrollDown(2500);
    fireEvent.click(screen.getByText("card"));
    expect(viewport.offset()).toBe(0);
  });
});

describe("a page that is not tall enough yet", () => {
  const SCREEN = window.innerHeight;
  const TAKEOVER = ["wheel", "touchmove", "keydown", "focusin"];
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

  it("does not let the page's own mount effect end the wait", () => {
    function TopFeed(): ReactElement {
      useEffect(() => window.scrollTo(0, 0), []);
      return <Feed />;
    }
    render(
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route element={<Chrome />}>
            <Route path="/" element={<TopFeed />} />
            <Route path="/l/:id" element={<Listing />} />
          </Route>
        </Routes>
      </MemoryRouter>
    );
    viewport.scrollDown(2500);
    fireEvent.click(screen.getByText("card"));
    height = SCREEN + 300;
    fireEvent.click(screen.getByText("back"));
    expect(viewport.offset()).toBe(300);
    grow(6000);
    expect(viewport.offset()).toBe(2500);
  });

  it.each([1572, 0])("leaves a move to %i that comes with the growth", (to) => {
    returnToSkeleton();
    height = SCREEN + 6000;
    viewport.scrollDown(to);
    vi.advanceTimersByTime(50);
    grow(7000);
    expect(viewport.offset()).toBe(to);
  });

  it("takes the clamp of a page that shrinks first for its own", () => {
    returnToSkeleton();
    height = SCREEN + 100;
    viewport.scrollDown(100);
    vi.advanceTimersByTime(50);
    grow(6000);
    expect(viewport.offset()).toBe(2500);
  });

  it("stops at a key, but not at a shortcut or a lone modifier", () => {
    returnToSkeleton();
    fireEvent.keyDown(document.body, { key: "Alt", altKey: true });
    fireEvent.keyDown(document.body, { key: "ArrowLeft", altKey: true });
    grow(1200);
    expect(viewport.offset()).toBe(1200);
    fireEvent.keyDown(document.body, { key: "a" });
    grow(6000);
    expect(viewport.offset()).toBe(1200);
  });

  it("stops at a field that takes focus, but not at a link", () => {
    returnToSkeleton();
    screen.getByText("card").focus();
    grow(1200);
    expect(viewport.offset()).toBe(1200);
    const field = document.body.appendChild(document.createElement("input"));
    field.focus();
    grow(6000);
    field.remove();
    expect(viewport.offset()).toBe(1200);
  });

  it("holds scroll anchoring off for the wait and hands it back", () => {
    const { style } = document.documentElement;
    style.setProperty("overflow-anchor", "auto");
    returnToSkeleton();
    expect(style.getPropertyValue("overflow-anchor")).toBe("none");
    grow(6000);
    expect(style.getPropertyValue("overflow-anchor")).toBe("auto");
    style.removeProperty("overflow-anchor");
  });

  it("asks once where the page is tall enough and scrolls smoothly", () => {
    render(app(<Chrome />));
    viewport.scrollDown(2500);
    fireEvent.click(screen.getByText("card"));
    const asked: number[] = [];
    window.scrollTo = ((x: number, top: number): void => {
      asked.push(top);
    }) as typeof window.scrollTo;
    fireEvent.click(screen.getByText("back"));
    grow(9000);
    expect(asked).toEqual([2500]);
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
    vi.advanceTimersByTime(5100);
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
      calls.map(([type]) => type).filter((type) => TAKEOVER.includes(type as string));
    expect(kinds(add.mock.calls)).toEqual(TAKEOVER);
    expect(kinds(remove.mock.calls)).toEqual(TAKEOVER);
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
