/**
 * Does the header's row hold what is in it, and what gives way when not.
 *
 * MEASURED, because the row holds a host's own nodes: no fixed width knows how
 * long a brand is or what stands in the account area.
 *
 * The answer never depends on the one before it. Each measurement lays the row
 * out in full, reads the widths and puts everything back inside one task, so
 * nothing of it is painted, and a width has one answer whichever side it is
 * reached from: there is no edge to oscillate at.
 */
import { useLayoutEffect, useReducer, useRef, useState, useSyncExternalStore } from "react";
import type { RefObject } from "react";

/** The narrowest the search slot, with everything a host draws in it, gets
 * before something else gives way. */
export const HEADER_SEARCH_MIN_VAR = "--stapel-header-search-min";
/** The least a row that does not fit keeps of a longer brand. */
export const HEADER_BRAND_MAX_VAR = "--stapel-header-brand-max";

/** The magnifier, the button and some ten characters between them. */
const SEARCH_MIN_WIDE = 180;
/** A phone's one row holds a home mark, the field and the account control:
 * on a 320px screen that leaves the field about this much. */
const SEARCH_MIN_PHONE = 120;

/** Some 25 characters, and never more than half of a small screen. */
export const BRAND_CAP: string = `min(var(${HEADER_BRAND_MAX_VAR}, 240px), 50vw)`;

/** The classes the row's flexible boxes are found by. */
export const PUBLIC_BRAND_CLASS = "stapel-public-shell-brand";
export const PUBLIC_SEARCH_CLASS = "stapel-public-shell-search";

const HEIGHT_PROBE = 999;

/** What `data-crowded` says on the header, for a host's own sheet. */
const CROWDED = "data-crowded";
/** On the header while it is measured: the shell's sheet gives transitions no
 * time under it, so a host's `[data-crowded]` rule is read at its end value. */
export const HEADER_MEASURING = "data-measuring";

/**
 *  - `row`: everything fits.
 *  - `tight`: one row, the brand held to its cap, and whatever the host's
 *    `[data-crowded]` rules put away.
 *  - `below`: the search field on a second line.
 *  - `scroll`: the account area alone is wider than the room; it scrolls.
 */
export type HeaderFit = "row" | "tight" | "below" | "scroll" | "below scroll";

export interface HeaderNeeds {
  /** The width the row has. */
  readonly room: number;
  /** What it needs with nothing given up. */
  readonly roomy: number;
  /** What it needs crowded, on one line. */
  readonly crowded: number;
  /** The same without the search field. */
  readonly line: number;
  /** Can the search field have a line of its own? */
  readonly secondLine: boolean;
}

export function headerFit(needs: HeaderNeeds): HeaderFit {
  // Half a pixel: the sum is of fractional widths.
  const room = needs.room + 0.5;
  if (needs.roomy <= room) return "row";
  if (needs.crowded <= room) return "tight";
  if (needs.line <= room) return needs.secondLine ? "below" : "tight";
  return needs.secondLine ? "below scroll" : "scroll";
}

/** A box's own width, whatever the row has made of it. */
function natural(box: HTMLElement, cap: string | undefined): number {
  const css = box.style.cssText;
  box.style.flex = "none";
  if (cap !== undefined) {
    box.style.inlineSize = "max-content";
    box.style.maxInlineSize = cap;
  }
  const { width } = box.getBoundingClientRect();
  box.style.cssText = css;
  return width;
}

function measure(account: HTMLElement, header: HTMLElement, wide: boolean): HeaderFit {
  const row = account.parentElement ?? header;
  const { width } = row.getBoundingClientRect();
  // Not laid out: a hidden subtree, or a test environment.
  if (width === 0) return "row";
  const style = getComputedStyle(row);
  const px = (value: string): number => parseFloat(value) || 0;
  const gap = px(style.columnGap);
  const searchMin = `var(${HEADER_SEARCH_MIN_VAR}, ${String(wide ? SEARCH_MIN_WIDE : SEARCH_MIN_PHONE)}px)`;

  // The widths tried on below clamp a scrolled box; it goes back at the end.
  const { scrollLeft } = account;
  let search = 0;
  const need = (brandCap: string): number => {
    let sum = -gap;
    for (const box of row.children) {
      if (!(box instanceof HTMLElement)) continue;
      const isSearch = box.classList.contains(PUBLIC_SEARCH_CLASS);
      const cap = isSearch
        ? searchMin
        : box.classList.contains(PUBLIC_BRAND_CLASS)
          ? brandCap
          : box === account
            ? "none"
            : undefined;
      const own = natural(box, cap);
      if (isSearch) search = own + gap;
      sum += own + gap;
    }
    return sum;
  };

  header.setAttribute(HEADER_MEASURING, "");
  const was = header.getAttribute(CROWDED);
  header.removeAttribute(CROWDED);
  const roomy = need("none");
  header.setAttribute(CROWDED, "true");
  const crowded = need(BRAND_CAP);
  if (was === null) header.removeAttribute(CROWDED);
  // Does the header take the height it is given? Asked with a number neither
  // state writes, so that the answer is not about the state it is asked in.
  const { height } = header.style;
  header.style.height = `${String(HEIGHT_PROBE)}px`;
  const ownHeight = header.offsetHeight === HEIGHT_PROBE;
  header.style.height = height;
  // Everything is back in a computed style before transitions are, or they
  // would run from what was tried on.
  void header.offsetHeight;
  header.removeAttribute(HEADER_MEASURING);
  if (scrollLeft !== 0) account.scrollLeft = scrollLeft;

  return headerFit({
    room: width - px(style.paddingLeft) - px(style.paddingRight),
    roomy,
    crowded,
    line: crowded - search,
    // A host that sizes the header itself has room for one line only.
    secondLine: search > 0 && ownHeight,
  });
}

/**
 * An account area that scrolls stands at its trailing end, where the sign-in
 * is, through a logo or a label that arrives late, until a person moves it.
 * `was` is how far it could scroll the last time; the answer is how far it can.
 */
export function holdTrailingEnd(box: HTMLElement, was: number): number {
  const max = Math.max(0, box.scrollWidth - box.clientWidth);
  // Right to left, offsets are negative.
  if (max > 0 && Math.abs(box.scrollLeft) >= Math.min(was, max) - 1) {
    box.scrollLeft = getComputedStyle(box).direction === "rtl" ? -max : max;
  }
  return max;
}

interface FitStore {
  readonly get: () => HeaderFit;
  readonly set: (fit: HeaderFit) => boolean;
  readonly subscribe: (listener: () => void) => () => void;
}

/** An external store, because React flushes one before the next paint: state
 * set from a `ResizeObserver` arrives a frame late. */
function createFitStore(): FitStore {
  let current: HeaderFit = "row";
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    set: (fit) => {
      if (fit === current) return false;
      current = fit;
      for (const listener of listeners) listener();
      return true;
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

const serverFit = (): HeaderFit => "row";

/**
 * The fit of the row `account` stands in. `boxes` names the boxes that are in
 * it, so the observer is hung again when they are other ones.
 */
export function useHeaderFit(
  account: RefObject<HTMLElement | null>,
  headerClass: string,
  wide: boolean,
  boxes: string
): HeaderFit {
  const [store] = useState(createFitStore);
  const reach = useRef(0);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const fit = useSyncExternalStore(store.subscribe, store.get, serverFit);

  // After every render, before its paint: the first frame is the right one.
  // The redraw is for the first, which the store has no listener for yet.
  useLayoutEffect(() => {
    const node = account.current;
    const header = node?.closest<HTMLElement>(`.${headerClass}`);
    if (!node || !header) return;
    if (store.set(measure(node, header, wide))) redraw();
    reach.current = holdTrailingEnd(node, reach.current);
  });

  useLayoutEffect(() => {
    const node = account.current;
    const row = node?.parentElement;
    const header = node?.closest<HTMLElement>(`.${headerClass}`);
    if (!node || !row || !header || typeof ResizeObserver === "undefined") return undefined;
    // An answer resizes the observed boxes from inside their own delivery,
    // which a browser reports as an observer loop. So the observer lets go and
    // takes hold again in the next frame. Every hold starts with a delivery:
    // nothing that happens in between is missed, and that one ends the round.
    let frame = 0;
    let first = true;
    const observer = new ResizeObserver(() => {
      const changed = store.set(measure(node, header, wide));
      reach.current = holdTrailingEnd(node, reach.current);
      if (first && !changed) {
        first = false;
        return;
      }
      observer.disconnect();
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(hold);
    });
    const hold = (): void => {
      first = true;
      observer.observe(row);
      for (const box of row.children) observer.observe(box);
    };
    hold();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [account, headerClass, store, wide, boxes]);

  return fit;
}
