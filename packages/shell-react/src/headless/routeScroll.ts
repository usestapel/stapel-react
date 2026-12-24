/**
 * WHERE A ROUTE LANDS — the top on a PUSH, where you left it on a POP.
 *
 * A single-page app changes the address without loading a document, so the
 * browser has no reason to move the viewport: the offset the reader had on the
 * page they LEFT is still the offset of the page they arrive at. On a
 * storefront that is not a subtlety, it is the whole bug — a card tapped two
 * thousand pixels down a feed opens a listing already scrolled past its own
 * photographs, which reads as "the page opened at the bottom".
 *
 * The shells own the `<Outlet/>`, so the shells own this. A host cannot state
 * the rule from outside without a component of its own above every route, and
 * every host would then state it slightly differently.
 *
 * ── The four cases, and why they are four ─────────────────────────────────
 *
 *  1. **PUSH to another page** — a card, a tile, a link. Lands at the top.
 *  2. **POP** — the browser's Back. Restores the offset that entry was left
 *     at. This is the other half of the same complaint: a feed that comes
 *     back at the top has thrown away the reader's place in it, and on an
 *     infinite feed that place is expensive to reach twice.
 *  3. **A hash** — `#terms`. The target wins; nothing is reset over it.
 *  4. **The same page, a different query** — a chip, a tab, `?step=`. Nothing
 *     moves. This is the case react-router's own `<ScrollRestoration/>` gets
 *     wrong for a storefront: it resets on every PUSH unless each individual
 *     `<Link>` and `navigate()` opts out with `preventScrollReset`, so one
 *     forgotten call site throws a filtering reader back to the top of the
 *     results. Here the rule is read off the address instead — same pathname,
 *     same page — and there is nothing per call site to forget.
 *
 * REPLACE is a fifth case and it is deliberately inert. A replace is an
 * address being CORRECTED under a screen that is already standing (`/new`
 * becoming `/new/<draft id>` on the first save, a canonical redirect), and a
 * composer that jumped to the top mid-sentence on its own autosave would be a
 * worse defect than the one this module exists to fix.
 *
 * ── The scroll container is the viewport ──────────────────────────────────
 *
 * Both shells scroll the DOCUMENT: `AppShell` and `PublicShell` set a
 * `minHeight`, never a `height` with an `overflow`, so no box between the
 * document and the route is a scrollport. That is why this reads and writes
 * `window` — and it is a real constraint on the shells, not an assumption
 * about them: a chrome that grew an inner scroller would have to move this
 * hook onto that element in the same change.
 *
 * ── When the outgoing offset is read ──────────────────────────────────────
 *
 * The offset a POP has to restore is the offset the OUTGOING page had while
 * its own DOM was standing. Once React has committed the incoming page the
 * document may be shorter, and the browser clamps `scrollY` to it and reports
 * the clamp as a `scroll` event of its own. Two readings cover the time
 * before that, and the later one is banked:
 *
 *  - the RENDER that carries the new location, which runs over the old DOM.
 *    It is the only one that sees a programmatic scroll whose event has not
 *    been dispatched yet.
 *  - the `scroll` listener, for a reader who scrolls on while a transition is
 *    still preparing the next page.
 *
 * Banking happens in a LAYOUT effect: it runs inside the commit, before the
 * clamp's event can be dispatched. A passive effect may run a frame later,
 * and would bank the clamp.
 *
 * PLACING happens in a passive effect. A shell's effects run after those of
 * the route inside it, so a page that focuses a field or scrolls itself as it
 * mounts is placed after it has done so, and the rule above holds for it too.
 *
 * The listener is `passive` and stores one number: no state, no render.
 * Elsewhere in this package a scroll listener is refused in favour of an
 * `IntersectionObserver` (`PublicShell`'s header flag) because the question
 * there is a THRESHOLD, which an observer answers off the main thread. There
 * is no observer that reports an offset.
 *
 * ── Restoring a page that is not tall enough yet ──────────────────────────
 *
 * A feed that fetches comes back as a skeleton, and a skeleton cannot hold
 * the offset. The page is then put as far down as it goes, and put again each
 * time its height changes, until it holds the offset, {@link RESTORE_WAIT_MS}
 * run out, or somebody else takes it over: the reader or the page's own code.
 * After any of these it is left where it is.
 *
 * "Moved by somebody else" is read off the offset: it is neither where this
 * module put it nor the bottom of a page that has shrunk under it. Scroll
 * anchoring would break that reading, because the browser then moves the page
 * by itself when content arrives above the fold, and nothing tells that move
 * from the page's own scroll to an item in the same commit. So anchoring is
 * off while the wait lasts and handed back with it. The wait loses nothing by
 * it: it places the page again after every change of height anyway.
 */
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useLocation, useNavigationType } from "react-router";

/**
 * How many history entries' offsets one session remembers. A number rather
 * than an unbounded map: the keys are minted per navigation and a long
 * session on a feed makes thousands of them. The oldest goes first, which is
 * the entry a reader is least likely to reach with Back.
 */
const OFFSETS_KEPT = 64;

/** How long a restored page may take to grow tall enough for its offset. */
export const RESTORE_WAIT_MS = 5000;

/**
 * Input that may mean the reader has taken the page over, even where a short
 * page cannot move under it. A dragged scrollbar shows as a move instead, and
 * a press is not on the list: it may be a link out of the page.
 */
const TAKEOVER = ["wheel", "touchmove", "keydown", "focusin"] as const;

/** Is this one of them? Not a browser shortcut (Back is one) or a modifier
 * on its own, and not the focus of anything that is not typed into. */
function takesOver(event: Event): boolean {
  if (event instanceof KeyboardEvent) {
    return !(event.altKey || event.ctrlKey || event.metaKey);
  }
  if (event.type !== "focusin") return true;
  const { target } = event;
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || target.matches("input,textarea,select"))
  );
}

/** An offset, and when it was read. */
interface Reading {
  readonly y: number;
  readonly at: number;
}

/** A restoration that is waiting for its page to grow. */
interface Pending {
  readonly top: number;
  readonly stop: () => void;
}

function readOffset(): Reading {
  return typeof window === "undefined"
    ? { y: 0, at: 0 }
    : { y: window.scrollY, at: performance.now() };
}

/**
 * Put the page at `top`, waiting for it to grow if it is too short.
 *
 * Returns the wait, or `null` when the page holds the offset at once. `done`
 * runs when the wait ends on its own.
 */
function restore(top: number, done: () => void): Pending | null {
  const root = document.documentElement;
  const height = (): number => root.scrollHeight;
  let tall = 0;
  let placed = 0;
  const place = (): boolean => {
    window.scrollTo(0, top);
    tall = height();
    placed = window.scrollY;
    // The second half is a host's `scroll-behavior: smooth`, which is still on
    // its way to an offset the page can hold.
    return placed >= top - 1 || tall - window.innerHeight >= top - 1;
  };
  if (place()) return null;

  const until = performance.now() + RESTORE_WAIT_MS;
  const anchoring = root.style.getPropertyValue("overflow-anchor");
  root.style.setProperty("overflow-anchor", "none");
  let frame = 0;
  const stop = (): void => {
    cancelAnimationFrame(frame);
    // An empty value removes the property.
    root.style.setProperty("overflow-anchor", anchoring);
    for (const type of TAKEOVER) window.removeEventListener(type, onInput, true);
  };
  const end = (): void => {
    stop();
    done();
  };
  function onInput(event: Event): void {
    if (takesOver(event)) end();
  }
  const check = (): void => {
    const now = height();
    const y = window.scrollY;
    // Below where it was put, or above both that and the bottom of the page:
    // not the clamp of a page that shrank, so somebody else's scroll.
    const moved = y > placed + 1 || y < Math.min(placed, now - window.innerHeight) - 1;
    if (moved || performance.now() > until || (now !== tall && place())) end();
    else frame = requestAnimationFrame(check);
  };
  frame = requestAnimationFrame(check);
  for (const type of TAKEOVER) {
    window.addEventListener(type, onInput, { capture: true, passive: true });
  }
  return { top, stop };
}

/** Bank one entry's offset, dropping the oldest once the cap is reached. */
function bank(offsets: Map<string, number>, key: string, value: number): void {
  offsets.delete(key);
  offsets.set(key, value);
  while (offsets.size > OFFSETS_KEPT) {
    const oldest = offsets.keys().next().value;
    if (oldest === undefined) break;
    offsets.delete(oldest);
  }
}

/**
 * Scroll to a hash target if it is already in the document.
 *
 * Returns whether it found one. A hash whose element has not rendered yet —
 * a page still fetching — is answered by the caller, not guessed at here.
 */
function toHash(hash: string): boolean {
  if (hash === "" || typeof document === "undefined") return false;
  let target: Element | null = null;
  try {
    target = document.getElementById(decodeURIComponent(hash.slice(1)));
  } catch {
    // A hash that is not decodable is not an element id. Not an error.
    return false;
  }
  // `scrollIntoView` does not exist in jsdom, and a chrome must not throw out
  // of an effect for a test environment.
  if (target === null || typeof target.scrollIntoView !== "function") return false;
  target.scrollIntoView();
  return true;
}

/**
 * The rule stated above, as a hook. Called by `<AppShell/>` and
 * `<PublicShell/>`; exported so a host with its own chrome can state the same
 * rule without copying it.
 *
 * `enabled` is the shells' `scrollRestoration` prop. Passing `false` leaves
 * the viewport entirely alone — including `history.scrollRestoration`, which
 * this hook otherwise takes over for as long as it is mounted, exactly as
 * react-router's `<ScrollRestoration/>` does. The two must not both run: a
 * host that mounts react-router's component is the reason the prop exists.
 */
export function useRouteScrollReset(enabled: boolean): void {
  const location = useLocation();
  const navigationType = useNavigationType();

  /** The offset the page on screen has while this location is still being
   * rendered: the OUTGOING page's, read before React touches its DOM. */
  const leaving = useMemo(readOffset, [location]);
  /** The last offset a `scroll` event reported. A ref: writing it costs no
   * render, which is what makes a per-frame listener affordable. */
  const scrolled = useRef<Reading>({ y: 0, at: 0 });
  /** Offset per history entry, keyed by `location.key`. */
  const offsets = useRef<Map<string, number>>(new Map());
  /** The entry this hook last saw, or `null` before the first one. */
  const seen = useRef<{ key: string; pathname: string } | null>(null);
  /** The restoration still waiting for its page, if there is one. */
  const pending = useRef<Pending | null>(null);
  /** Puts the page that has just been committed in its place. */
  const place = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return undefined;
    // Manual for as long as this is mounted: the browser's own restoration
    // fires against a document the app has not finished rendering, so it
    // lands on the wrong offset and then fights the right one.
    window.history.scrollRestoration = "manual";
    const record = (): void => {
      scrolled.current = readOffset();
    };
    window.addEventListener("scroll", record, { passive: true });
    return () => {
      window.removeEventListener("scroll", record);
      window.history.scrollRestoration = "auto";
      pending.current?.stop();
      pending.current = null;
    };
  }, [enabled]);

  useLayoutEffect(() => {
    if (!enabled) return;
    const previous = seen.current;
    seen.current = { key: location.key, pathname: location.pathname };

    // The first location is where the document was loaded. Nothing to correct.
    if (previous === null) return;
    // The same entry twice: a re-render, or an effect re-run under
    // StrictMode. Not a navigation, and banking here would overwrite the
    // outgoing offset with the incoming one.
    if (previous.key === location.key) return;

    // A page left while it was still being restored keeps the offset it was
    // being restored to: its reader has not moved it.
    const last = scrolled.current;
    // A plain `<a href="#id">` the router did not handle: its entry has no key
    // of its own, and the browser has moved the page before it is rendered.
    const jumped = location.key === "default" && location.hash !== "";
    bank(
      offsets.current,
      previous.key,
      pending.current?.top ??
        (jumped || last.at > leaving.at ? last.y : leaving.y)
    );
    const replaced = navigationType === "REPLACE";
    const samePage = location.pathname === previous.pathname;
    // A page that corrects its own address is the page being restored.
    if (!(replaced && samePage)) {
      pending.current?.stop();
      pending.current = null;
    }
    // An address corrected under a standing screen: nothing moves.
    if (replaced) return;

    place.current = (): void => {
      if (navigationType === "POP") {
        // An entry with no banked offset is one from before a reload: the top.
        pending.current = restore(offsets.current.get(location.key) ?? 0, () => {
          pending.current = null;
        });
        return;
      }
      // PUSH. A hash target wins, and the same page under a different query (a
      // chip, a tab, `?step=`) does not move.
      if (toHash(location.hash) || samePage) return;
      window.scrollTo(0, 0);
    };
  }, [enabled, location, navigationType, leaving]);

  useEffect(() => {
    place.current?.();
    place.current = null;
  }, [location]);
}
