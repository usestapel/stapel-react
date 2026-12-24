/**
 * The card gallery: hover-scrub on a pointer, swipe on a finger.
 *
 * A card with six photographs showed one, and the other five needed a
 * navigation. The two gestures every classified has are here, and so are the
 * four things a gesture layer breaks on its way in:
 *
 *  - a scrub on a phone (a photograph that changes when nobody touched it);
 *  - a swipe that eats the page's VERTICAL scroll;
 *  - a keyboard left with no way through the strip;
 *  - a card that stops being one link.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { ListingCard, ListingSerpCard } from "../src/default/index.js";
import {
  SWIPE_MIN_PX,
  cardGalleryCss,
  segmentIndex,
  SWIPE_FLICK_VELOCITY,
  swipeStep,
} from "../src/default/cardGallery.js";
import type { ListingCard as ListingCardData } from "../src/index.js";
import { TestProviders, mockServer } from "./harness.js";
import { CARD } from "./fixtures.js";

const PHOTOS = ["image/a", "image/b", "image/c", "image/d"];
const MANY: ListingCardData = { ...CARD, images: PHOTOS };

/**
 * jsdom ships no `PointerEvent`, so testing-library falls back to a bare
 * `Event` and every `clientX`/`pointerType` in this file would arrive
 * `undefined` — a suite that passes because nothing ever happened. This is
 * the smallest shape the real interface has: a mouse event that also says
 * which kind of pointer it came from, which is exactly the two facts both
 * gestures are decided on.
 */
class TestPointerEvent extends MouseEvent {
  public readonly pointerType: string;
  public constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.pointerType = init.pointerType ?? "";
  }
}
(window as unknown as { PointerEvent: unknown }).PointerEvent = TestPointerEvent;

const realMatchMedia = window.matchMedia;
afterEach(() => {
  window.matchMedia = realMatchMedia;
  vi.restoreAllMocks();
});

/** A device with a real pointer, or one without. jsdom's own stub answers
 * `matches: false` to everything, which IS the touch case. */
function pointerEnvironment(fine: boolean): void {
  window.matchMedia = ((query: string) =>
    ({
      matches: fine && query.includes("hover: hover"),
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    }) as unknown as MediaQueryList) as typeof window.matchMedia;
}

function providers(children: ReactElement): ReactElement {
  return <TestProviders server={mockServer({})}>{children}</TestProviders>;
}

/** The gallery box, with a measured width jsdom does not give it — every
 * rectangle in jsdom is zero, and a segment map over a zero-width box is
 * arithmetic about nothing. */
function galleryBox(width = 400): HTMLElement {
  const box = screen.getByTestId("listings-card-photos-gallery");
  vi.spyOn(box, "getBoundingClientRect").mockReturnValue({
    left: 0,
    top: 0,
    right: width,
    bottom: 300,
    width,
    height: 300,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  } as DOMRect);
  return box;
}

function active(box: HTMLElement): string | null {
  return box.getAttribute("data-gallery-active");
}

describe("the segment map", () => {
  it("divides the box into N equal segments and clamps both ends", () => {
    expect(segmentIndex(0, 400, 4)).toBe(0);
    expect(segmentIndex(150, 400, 4)).toBe(1);
    expect(segmentIndex(250, 400, 4)).toBe(2);
    expect(segmentIndex(399, 400, 4)).toBe(3);
    // A pointer reported one pixel past the edge is still the last photo,
    // not a photograph that does not exist.
    expect(segmentIndex(401, 400, 4)).toBe(3);
    expect(segmentIndex(-5, 400, 4)).toBe(0);
  });

  it("answers 0 for a strip with one photo or a box with no width", () => {
    expect(segmentIndex(200, 400, 1)).toBe(0);
    expect(segmentIndex(200, 0, 4)).toBe(0);
  });
});

describe("the swipe threshold", () => {
  it("ignores a drag shorter than the threshold — that is a tap that wobbled", () => {
    expect(swipeStep(SWIPE_MIN_PX - 1, 0)).toBe(0);
    expect(swipeStep(-(SWIPE_MIN_PX - 1), 0)).toBe(0);
  });

  it("holds the flick FLOOR at the boundary, not just under it", () => {
    /* A flick buys a photograph at any distance ABOVE the floor — and the
       floor is real. Measured by the walker on a 315px phone hero: an 8% flick
       does not commit, 15% and 20% do, which brackets 32px (10.2% of 315).
       That is `SWIPE_MIN_PX` doing its job, because a drag under it is a tap
       that wobbled and a tap on a card NAVIGATES — so a floor that drifts
       down does not turn a photograph, it opens a listing the reader did not
       ask for.

       Asserted AT the boundary in both directions, because "below fails" and
       "above succeeds" are two different claims and only the pair of them
       pins a number. The velocity is well over SWIPE_FLICK_VELOCITY here, so
       nothing but the floor can be refusing it. */
    const fast = SWIPE_FLICK_VELOCITY * 4;
    // One pixel under: refused however fast the finger was moving.
    expect(swipeStep(-(SWIPE_MIN_PX - 1), 0, 1000, fast)).toBe(0);
    expect(swipeStep(SWIPE_MIN_PX - 1, 0, 1000, fast)).toBe(0);
    // At the floor: a flick commits, even though 32 of a 1000px slide is far
    // below SWIPE_COMMIT_FRACTION — which is the whole point of the flick arm.
    expect(swipeStep(-SWIPE_MIN_PX, 0, 1000, fast)).toBe(1);
    expect(swipeStep(SWIPE_MIN_PX, 0, 1000, fast)).toBe(-1);
  });

  it("advances on a leftward drag and rewinds on a rightward one", () => {
    expect(swipeStep(-80, 4)).toBe(1);
    expect(swipeStep(80, 4)).toBe(-1);
  });

  it("declines a drag that is going DOWN the page", () => {
    // The one unacceptable outcome: a card in a feed that will not scroll.
    expect(swipeStep(-60, 200)).toBe(0);
    expect(swipeStep(-60, 60)).toBe(0);
    expect(swipeStep(0, 300)).toBe(0);
  });
});

describe("hover scrub, on a device that has a pointer", () => {
  it("shows the photo the cursor's segment names, and restores the first on leave", () => {
    pointerEnvironment(true);
    render(providers(<ListingCard listing={MANY} href="/l/7" />));
    const box = galleryBox();
    fireEvent.pointerMove(box, { clientX: 250, clientY: 10, pointerType: "mouse" });
    expect(active(box)).toBe("2");
    fireEvent.pointerMove(box, { clientX: 390, clientY: 10, pointerType: "mouse" });
    expect(active(box)).toBe("3");
    // A hover is a look, not an edit: the card is the card it was drawn as.
    fireEvent.pointerLeave(box, { pointerType: "mouse" });
    expect(active(box)).toBe("0");
  });

  it("does nothing at all on a card with one photograph", () => {
    pointerEnvironment(true);
    render(providers(<ListingCard listing={{ ...CARD, images: ["image/a"] }} href="/l/7" />));
    const box = galleryBox();
    fireEvent.pointerMove(box, { clientX: 390, clientY: 10, pointerType: "mouse" });
    expect(active(box)).toBe("0");
  });
});

describe("the two gates", () => {
  it("never scrubs on a device with no fine pointer", () => {
    // `(hover: hover) and (pointer: fine)` is false: a phone reporting a
    // stray mouse move must not change the photograph under a thumb.
    pointerEnvironment(false);
    render(providers(<ListingCard listing={MANY} href="/l/7" />));
    const box = galleryBox();
    fireEvent.pointerMove(box, { clientX: 390, clientY: 10, pointerType: "mouse" });
    expect(active(box)).toBe("0");
  });

  it("swipes on a pen even where the device also has a pointer", () => {
    // A pen device answers `hover: hover` AND delivers pen events. The
    // gates are per-GESTURE, not per-device.
    pointerEnvironment(true);
    render(providers(<ListingCard listing={MANY} href="/l/7" />));
    const box = galleryBox();
    fireEvent.pointerDown(box, { clientX: 300, clientY: 100, pointerType: "pen" });
    fireEvent.pointerMove(box, { clientX: 200, clientY: 104, pointerType: "pen" });
    expect(active(box)).toBe("1");
  });
});

describe("a drag that does not scroll the strip", () => {
  it("advances one photo per GESTURE, and rewinds the same way", () => {
    pointerEnvironment(false);
    render(providers(<ListingCard listing={MANY} href="/l/7" />));
    const box = galleryBox();
    fireEvent.pointerDown(box, { clientX: 300, clientY: 100, pointerType: "pen" });
    fireEvent.pointerMove(box, { clientX: 200, clientY: 102, pointerType: "pen" });
    expect(active(box)).toBe("1");
    // ONE PER GESTURE. The origin used to travel with each commit, so this
    // second 100px of the SAME drag took a second photograph — and a fling
    // across the card took as many as it crossed. See
    // `gallerySwipeThreshold.test.tsx` for the rule in full.
    fireEvent.pointerMove(box, { clientX: 100, clientY: 104, pointerType: "pen" });
    expect(active(box)).toBe("1");
    // A second photograph costs a second press.
    fireEvent.pointerUp(box, { pointerType: "pen" });
    fireEvent.pointerDown(box, { clientX: 100, clientY: 100, pointerType: "pen" });
    fireEvent.pointerMove(box, { clientX: 220, clientY: 100, pointerType: "pen" });
    expect(active(box)).toBe("0");
  });

  it("changes nothing on a VERTICAL drag", () => {
    pointerEnvironment(false);
    render(providers(<ListingCard listing={MANY} href="/l/7" />));
    const box = galleryBox();
    fireEvent.pointerDown(box, { clientX: 200, clientY: 300, pointerType: "pen" });
    fireEvent.pointerMove(box, { clientX: 190, clientY: 120, pointerType: "pen" });
    fireEvent.pointerMove(box, { clientX: 180, clientY: 40, pointerType: "pen" });
    expect(active(box)).toBe("0");
  });

  it("ignores a move that never began with a press", () => {
    pointerEnvironment(false);
    render(providers(<ListingCard listing={MANY} href="/l/7" />));
    const box = galleryBox();
    fireEvent.pointerMove(box, { clientX: 10, clientY: 100, pointerType: "pen" });
    expect(active(box)).toBe("0");
  });

  it("leaves a finger to the browser: no photograph is turned and nothing is scrolled", () => {
    pointerEnvironment(false);
    render(providers(<ListingCard listing={MANY} href="/l/7" />));
    const box = galleryBox();
    fireEvent.pointerDown(box, { clientX: 300, clientY: 100, pointerType: "touch" });
    fireEvent.pointerMove(box, { clientX: 100, clientY: 100, pointerType: "touch" });
    fireEvent.pointerUp(box, { pointerType: "touch" });
    expect(active(box)).toBe("0");
  });
});

describe("what the gestures do not cost", () => {
  it("keeps the card ONE link with ONE accessible name", () => {
    pointerEnvironment(true);
    const { container } = render(providers(<ListingCard listing={MANY} href="/l/7" />));
    // The earlier ruling, unchanged: one tab stop, one name, every anchor
    // leading to the same listing, and the heart still outside it.
    expect(screen.getAllByRole("link")).toHaveLength(1);
    for (const anchor of container.querySelectorAll("a[href]")) {
      expect(anchor.getAttribute("href")).toBe("/l/7");
    }
    const target = screen.getByTestId("listings-card-open");
    expect(target.contains(screen.getByTestId("listings-card-favorite"))).toBe(false);
  });

  it("leaves the strip a real, focusable scroll container for the keyboard", () => {
    pointerEnvironment(true);
    render(providers(<ListingCard listing={MANY} href="/l/7" />));
    const strip = screen
      .getByTestId("listings-card-photos")
      .querySelector("[data-stapel-carousel-strip]");
    expect(strip).not.toBeNull();
    // The gestures scroll this element; they do not replace it, which is
    // what keeps arrow keys, the reading order and the dots working.
    expect(strip?.getAttribute("tabindex")).toBe("0");
    expect(strip?.children).toHaveLength(PHOTOS.length);
  });
});

describe("a finger's own scroll is the source of truth (probe p23)", () => {
  /**
   * MEASURED ON THE STAND, with a real touch sequence: the strip received the
   * swipe and scrolled to 335.5px — and 284ms later the same code scrolled it
   * back to 0. Wheel and scripted scrolls ended at 307; every touch drag and
   * fling ended at 0, so a phone could not reach the second photograph of any
   * card.
   *
   * The cause was two disagreeing answers to "which photograph is on screen".
   * A native scroll moves the strip without telling this hook, so `active`
   * stayed 0 while the browser was showing 1 — and the hook's effect, on the
   * next render, imposed its stale answer by scrolling back. The strip's own
   * position is now what `active` follows for a native scroll, and the effect
   * only ever honours a move this hook ASKED for.
   */
  function strip(): HTMLElement {
    const found = screen
      .getByTestId("listings-card-photos")
      .querySelector<HTMLElement>("[data-stapel-carousel-strip]");
    if (found === null) throw new Error("no strip");
    return found;
  }

  /** jsdom gives every rectangle zero width, and `nearestSlideIndex` reads
   * rectangles — so the strip is placed at the origin and each slide at its
   * own offset, with `index` sitting exactly on the strip's leading edge. */
  function scrolledTo(index: number): ReturnType<typeof vi.fn> {
    const element = strip();
    const at = (left: number): DOMRect =>
      ({
        left,
        top: 0,
        right: left + 335.5,
        bottom: 300,
        width: 335.5,
        height: 300,
        x: left,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    vi.spyOn(element, "getBoundingClientRect").mockReturnValue(at(0));
    [...element.children].forEach((slide, i) => {
      vi.spyOn(slide, "getBoundingClientRect").mockReturnValue(at((i - index) * 335.5));
    });
    const scrollTo = vi.fn();
    (element as unknown as { scrollTo: unknown }).scrollTo = scrollTo;
    return scrollTo;
  }

  /** One animation frame — the carousel measures its position on a frame, not
   * on every scroll event. */
  async function frame(): Promise<void> {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 32));
    });
  }

  it("follows the strip after a native scroll, and does not scroll it back", async () => {
    pointerEnvironment(false);
    render(providers(<ListingCard listing={MANY} href="/l/7" />));
    const box = galleryBox();
    const scrollTo = scrolledTo(2);

    await act(async () => {
      fireEvent.scroll(strip());
    });
    await frame();

    // The browser's answer won, and nothing was scrolled anywhere.
    expect(active(box)).toBe("2");
    expect(scrollTo).not.toHaveBeenCalled();

    // …and the re-render that follows a finger lifting — the 284ms — leaves
    // it alone too. `pointerleave` fires for a touch pointer the moment it is
    // released, and the rewind it used to run is a HOVER rule.
    fireEvent.pointerUp(box, { pointerType: "pen" });
    fireEvent.pointerLeave(box, { pointerType: "pen" });
    await frame();
    expect(active(box)).toBe("2");
    expect(scrollTo).not.toHaveBeenCalledWith(
      expect.objectContaining({ left: 0 })
    );
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("still drives the strip for the pair's OWN controls", async () => {
    // The guard must not turn the gallery off: a hover scrub is this hook
    // asking, and it still scrolls.
    pointerEnvironment(true);
    render(providers(<ListingCard listing={MANY} href="/l/7" />));
    const box = galleryBox();
    const scrollTo = scrolledTo(0);
    await act(async () => {
      fireEvent.pointerMove(box, { clientX: 250, clientY: 10, pointerType: "mouse" });
    });
    expect(active(box)).toBe("2");
    expect(scrollTo).toHaveBeenCalled();
  });

  it("rewinds after a CURSOR leaves, which is what the rewind is for", async () => {
    pointerEnvironment(true);
    render(providers(<ListingCard listing={MANY} href="/l/7" />));
    const box = galleryBox();
    scrolledTo(0);
    await act(async () => {
      fireEvent.pointerMove(box, { clientX: 250, clientY: 10, pointerType: "mouse" });
    });
    expect(active(box)).toBe("2");
    await act(async () => {
      fireEvent.pointerLeave(box, { pointerType: "mouse" });
    });
    // A grid of forty tiles must be the same forty tiles after a cursor
    // crosses them.
    expect(active(box)).toBe("0");
  });
});

/**
 * The counter — "1 of 16", the thing the reference classifieds lead with and
 * this card did not have.
 *
 * The dots say WHERE in the strip a reader is and stop being countable at
 * about five; only a number says how deep the strip goes. On a phone, where
 * the whole strip is one photograph wide, that number is the only thing
 * saying a swipe is worth making — and the mobile walk measured dots moving
 * with a real swipe over a card that never said "of 4".
 */
describe("the photo counter", () => {
  function counter(): HTMLElement {
    return screen.getByTestId("listings-serp-photos-counter");
  }

  it("counts from one, over a card that has photographs to count", () => {
    render(providers(<ListingSerpCard listing={MANY} href="/l/7" />));
    expect(counter().textContent).toBe(`1 of ${String(PHOTOS.length)}`);
  });

  it("is announced without being asked for, and does not eat the gestures", () => {
    render(providers(<ListingSerpCard listing={MANY} href="/l/7" />));
    // A native scroll moves the strip with nothing else to report it, so the
    // counter is the announcement.
    expect(counter().getAttribute("aria-live")).toBe("polite");
    // The box under it owns the scrub and the swipe; a pill that swallowed a
    // pointer would make one corner of every photograph dead to both.
    expect(cardGalleryCss()).toContain("pointer-events:none");
  });

  it("follows the strip's own answer about where it is", async () => {
    render(providers(<ListingSerpCard listing={MANY} href="/l/7" />));
    const box = screen.getByTestId("listings-serp-photos-gallery");
    vi.spyOn(box, "getBoundingClientRect").mockReturnValue({
      left: 0, top: 0, right: 400, bottom: 300, width: 400, height: 300,
      x: 0, y: 0, toJSON: () => ({}),
    } as DOMRect);
    // A swipe, the way a finger makes one: past the threshold and further
    // across than down.
    await act(async () => {
      fireEvent.pointerDown(box, { clientX: 300, clientY: 10, pointerType: "pen" });
      fireEvent.pointerMove(box, {
        clientX: 300 - SWIPE_MIN_PX - 10,
        clientY: 10,
        pointerType: "pen",
      });
      fireEvent.pointerUp(box, { pointerType: "pen" });
    });
    expect(box.getAttribute("data-gallery-active")).toBe("1");
    expect(counter().textContent).toBe(`2 of ${String(PHOTOS.length)}`);
  });

  it("says nothing about a listing with one photograph", () => {
    render(providers(<ListingSerpCard listing={CARD} href="/l/7" />));
    // Neither peek nor dots nor a count: there is nothing to count, and "1 of
    // 1" is a control panel for a still picture.
    expect(screen.queryByTestId("listings-serp-photos-counter")).toBeNull();
  });
});
