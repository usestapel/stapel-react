/**
 * The pager and the carousel. jsdom lays nothing out, so the strip here is a
 * small model of one: `scrollTo` moves it, the rectangles follow, and a
 * `scroll` event says so. What a real browser adds (native touch scrolling,
 * the snap) is not under test.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  ImageCarousel,
  ImagePager,
  SWIPE_COMMIT_FRACTION,
  SWIPE_FLICK_VELOCITY,
  SWIPE_MIN_PX,
  DRAG_SLOP_PX,
  segmentIndex,
  settleIndex,
  swipeStep,
} from "../src/default/gallery.js";
import type { ImageCarouselProps, ImagePagerProps } from "../src/default/gallery.js";
import type { StapelImage } from "../src/index.js";

const BOX = 400;

/** jsdom has no `PointerEvent`; the clock is an input, because speed is. */
class TestPointerEvent extends MouseEvent {
  public readonly pointerType: string;
  public readonly pointerId: number;
  readonly #stamp: number | undefined;
  public constructor(type: string, init: PointerEventInit & { timeStamp?: number } = {}) {
    super(type, init);
    this.pointerType = init.pointerType ?? "";
    this.pointerId = init.pointerId ?? 1;
    this.#stamp = init.timeStamp;
  }
  public override get timeStamp(): number {
    return this.#stamp ?? super.timeStamp;
  }
}

function finePointer(fine: boolean): void {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: fine && query.includes("hover: hover"),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

/** The animation frames asked for; the strip measures itself in one. */
let frames: (() => void)[] = [];
function nextFrame(): void {
  const due = frames;
  frames = [];
  act(() => {
    for (const run of due) run();
  });
}

beforeEach(() => {
  vi.stubGlobal("PointerEvent", TestPointerEvent);
  vi.stubGlobal("ResizeObserver", class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  });
  frames = [];
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => frames.push(run));
  finePointer(true);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function picture(name: string): StapelImage {
  return {
    source: "link",
    url: `https://cdn.example/${name}.jpg`,
    mime: "image/jpeg",
    width: 800,
    height: 600,
    aspect: 4 / 3,
    square: false,
    preview_b64: null,
    variants: [],
    kind: "image",
    preview_kind: "blur",
    duration_ms: null,
    poster_url: null,
    meta_status: "ok",
    meta_reason: null,
  };
}
const FOUR = ["a", "b", "c", "d"].map(picture);
const alt = ({ number, total }: { number: number; total: number }): string =>
  `Photo ${String(number)} of ${String(total)}`;

/** Give the strip a geometry: slides `slide` wide, side by side. A scroll is
 * measured at once, or with `atOnce` false in the next frame, as in a browser. */
function layOut(slide: number, rtl = false, atOnce = true): ReturnType<typeof vi.fn> {
  const box = screen.getByTestId("g");
  const strip = box.querySelector<HTMLElement>("[data-stapel-carousel-strip]");
  if (strip === null) throw new Error("no strip");
  if (rtl) box.style.direction = strip.style.direction = "rtl";
  let scrolled = 0;
  const rect = (left: number, width: number): DOMRect =>
    ({ left, width, right: left + width, top: 0, bottom: 300, height: 300 }) as DOMRect;
  vi.spyOn(box, "getBoundingClientRect").mockReturnValue(rect(0, BOX));
  vi.spyOn(strip, "getBoundingClientRect").mockReturnValue(rect(0, BOX));
  const end = strip.children.length * slide - BOX;
  Object.defineProperty(strip, "scrollWidth", { value: end + BOX, configurable: true });
  Object.defineProperty(strip, "clientWidth", { value: BOX, configurable: true });
  const go = (left: number): void => {
    scrolled = rtl ? Math.max(-end, Math.min(0, left)) : Math.min(end, Math.max(0, left));
    fireEvent.scroll(strip);
    if (atOnce) nextFrame();
  };
  Object.defineProperty(strip, "scrollLeft", { get: () => scrolled, set: go, configurable: true });
  [...strip.children].forEach((child, i) => {
    vi.spyOn(child, "getBoundingClientRect").mockImplementation(() =>
      rect((rtl ? BOX - slide - i * slide : i * slide) - scrolled, slide)
    );
  });
  const scrollTo = vi.fn((to: ScrollToOptions) => {
    go(to.left ?? 0);
  });
  Object.defineProperty(strip, "scrollTo", { value: scrollTo, configurable: true });
  return scrollTo;
}

function pager(props: Partial<ImagePagerProps> = {}): HTMLElement {
  render(<ImagePager images={FOUR} alt={alt} label="Photos" data-testid="g" {...props} />);
  layOut(BOX);
  return screen.getByTestId("g");
}
function carousel(props: Partial<ImageCarouselProps> = {}): HTMLElement {
  render(<ImageCarousel images={FOUR} alt={alt} label="Photos" data-testid="g" {...props} />);
  layOut(344);
  return screen.getByTestId("g");
}
const active = (): string | null => screen.getByTestId("g").getAttribute("data-gallery-active");
const dots = (): number => document.querySelectorAll("[data-stapel-carousel-dot]").length;
const hover = (x: number, pointerType = "mouse"): void => {
  fireEvent.pointerMove(screen.getByTestId("g"), { clientX: x, clientY: 50, pointerType });
};

describe("the rules", () => {
  it("divides the box into equal zones, clamped at both ends", () => {
    expect([0, 99, 100, 250, 399, 400, -5].map((x) => segmentIndex(x, BOX, 4))).toEqual([
      0, 0, 1, 2, 3, 3, 0,
    ]);
  });

  it("prices a photograph at a fraction of the slide, or a flick", () => {
    const enough = BOX * SWIPE_COMMIT_FRACTION;
    expect(swipeStep(-enough, 0, BOX, 0)).toBe(1);
    expect(swipeStep(enough, 0, BOX, 0)).toBe(-1);
    expect(swipeStep(-(enough - 1), 0, BOX, 0)).toBe(0);
    expect(swipeStep(-40, 0, BOX, SWIPE_FLICK_VELOCITY)).toBe(1);
    expect(swipeStep(-(SWIPE_MIN_PX - 1), 0, BOX, 9)).toBe(0);
    expect(swipeStep(-200, 180, BOX, 9)).toBe(0);
  });
});

describe("<ImagePager>", () => {
  it("shows the photograph of the zone the mouse is over, and rewinds when it leaves", () => {
    const seen: number[] = [];
    const box = pager({ onIndexChange: (i) => seen.push(i) });
    hover(250);
    expect(active()).toBe("2");
    expect(box.getAttribute("data-scrubbing")).toBe("true");
    fireEvent.pointerOut(box, { pointerType: "mouse", relatedTarget: document.body });
    expect(active()).toBe("0");
    expect(seen).toEqual([2, 0]);
  });

  it.each([
    ["the last zone", false, 150, 390, 3],
    ["the last zone, right to left", true, 250, 10, 3],
    ["the first zone again", false, 150, 10, 0],
  ])("follows a mouse that reaches %s before the strip has reported the zone before", (_, rtl, first, second, zone) => {
    render(<ImagePager images={FOUR} alt={alt} label="Photos" data-testid="g" />);
    const scrollTo = layOut(BOX, rtl, false);
    hover(first);
    expect(active()).toBe("1");
    // One frame of a browser: the mouse's move, and after it the strip's report.
    act(() => {
      hover(second);
      nextFrame();
    });
    nextFrame();
    expect(active()).toBe(String(zone));
    expect(scrollTo).toHaveBeenLastCalledWith({ left: (rtl ? -zone : zone) * BOX, behavior: "auto" });
  });

  it("reports a rewind once, not the photographs it passes", () => {
    const seen: number[] = [];
    const box = pager({ onIndexChange: (i) => seen.push(i), counter: true });
    hover(390);
    const strip = screen.getByTestId("g-strip").querySelector("ul") as HTMLElement;
    // A smooth scroll: nothing moves at the call, the strip passes 2 and 1.
    Object.defineProperty(strip, "scrollTo", { value: () => undefined, configurable: true });
    fireEvent.pointerOut(box, { pointerType: "mouse", relatedTarget: document.body });
    for (const left of [2 * BOX, BOX]) strip.scrollLeft = left;
    expect(screen.getByTestId("g-counter").textContent).toBe("1 / 4");
    strip.scrollLeft = 0;
    expect(seen).toEqual([3, 0]);
    // The hold ends with the move.
    strip.scrollLeft = BOX;
    expect(seen).toEqual([3, 0, 1]);
  });

  it("says where the strip stopped when an animated move is taken over", () => {
    const box = pager();
    hover(390);
    const strip = screen.getByTestId("g-strip").querySelector("ul") as HTMLElement;
    Object.defineProperty(strip, "scrollTo", { value: () => undefined, configurable: true });
    fireEvent.pointerOut(box, { pointerType: "mouse", relatedTarget: document.body });
    strip.scrollLeft = 2 * BOX;
    fireEvent.pointerDown(box, { pointerType: "touch" });
    expect(active()).toBe("2");
  });

  it("does not scrub for a finger", () => {
    pager();
    hover(250, "touch");
    expect(active()).toBe("0");
  });

  it("does not scrub on a device without a fine pointer", () => {
    finePointer(false);
    pager();
    hover(250);
    expect(active()).toBe("0");
  });

  it("does not scrub when the host turns it off", () => {
    pager({ hoverScrub: false });
    hover(250);
    expect(active()).toBe("0");
  });

  it("counts the zones from the right in a right-to-left box", () => {
    render(<ImagePager images={FOUR} alt={alt} label="Photos" data-testid="g" />);
    layOut(BOX, true);
    hover(390);
    expect(active()).toBe("0");
    hover(10);
    expect(active()).toBe("3");
  });

  it("turns one photograph for a pen that is flicked, however far it goes", () => {
    const box = pager();
    const at = (clientX: number, timeStamp: number): object => ({
      clientX, clientY: 50, pointerType: "pen", timeStamp,
    });
    fireEvent.pointerDown(box, at(300, 1000));
    fireEvent.pointerMove(box, at(260, 1040));
    expect(active()).toBe("1");
    fireEvent.pointerMove(box, at(10, 1080));
    fireEvent.pointerUp(box, at(10, 1080));
    expect(active()).toBe("1");
  });

  it("leaves a finger to the browser and follows the strip", () => {
    const box = pager({ counter: true });
    fireEvent.pointerDown(box, { clientX: 300, clientY: 50, pointerType: "touch" });
    fireEvent.pointerMove(box, { clientX: 20, clientY: 50, pointerType: "touch" });
    fireEvent.pointerUp(box, { clientX: 20, clientY: 50, pointerType: "touch" });
    expect(active()).toBe("0");
    act(() => {
      screen.getByTestId("g-strip").querySelector("ul")?.scrollTo({ left: BOX });
    });
    expect(active()).toBe("1");
    expect(screen.getByTestId("g-counter").textContent).toBe("2 / 4");
  });

  it("draws the dots by default and no counter, and each on request", () => {
    pager();
    expect(dots()).toBe(4);
    expect(screen.queryByTestId("g-counter")).toBeNull();
  });

  it("drops the dots, and writes the counter in the host's words", () => {
    pager({ selector: false, counter: ({ number, total }) => `${String(number)} of ${String(total)}` });
    expect(dots()).toBe(0);
    expect(screen.getByTestId("g-counter").textContent).toBe("1 of 4");
  });

  it("keeps the built-in counter left to right, for a right-to-left page", () => {
    pager({ counter: true });
    expect(screen.getByTestId("g-counter").firstElementChild?.getAttribute("dir")).toBe("ltr");
  });

  it("gives one photograph no dots, no counter and no gesture", () => {
    render(
      <ImagePager images={FOUR.slice(0, 1)} alt={alt} label="Photos" counter data-testid="g" />
    );
    layOut(BOX);
    hover(390);
    expect(active()).toBe("0");
    expect(dots()).toBe(0);
    expect(screen.queryByTestId("g-counter")).toBeNull();
  });

  it("renders nothing for an empty list", () => {
    const { container } = render(<ImagePager images={[]} alt={alt} label="Photos" />);
    expect(container.childElementCount).toBe(0);
  });

  it("goes where a changed `index` says, and stays where the person moves on to", () => {
    const { rerender } = render(
      <ImagePager images={FOUR} alt={alt} label="Photos" index={0} data-testid="g" />
    );
    const scrollTo = layOut(BOX);
    rerender(<ImagePager images={FOUR} alt={alt} label="Photos" index={2} data-testid="g" />);
    expect(active()).toBe("2");
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 2 * BOX, behavior: "smooth" });
    act(() => {
      screen.getByTestId("g-strip").querySelector("ul")?.scrollTo({ left: 3 * BOX });
    });
    expect(active()).toBe("3");
  });

  it("wraps the ready picture in the host's own slide", () => {
    pager({
      renderSlide: (ready, { number }) => <a href={`#p${String(number)}`}>{ready}</a>,
    });
    const link = document.querySelector("a[href='#p2']");
    expect(link?.querySelector("img, [data-testid]")).not.toBeNull();
  });
});

describe("settleIndex", () => {
  const rests = [0, 344, 688, 976];
  const at = (offset: number, velocity = 0, travel = offset): number =>
    settleIndex(rests, offset, velocity, travel);

  it("goes to the nearest rest without a flick", () => {
    expect([0, 137, 171, 173, 206, 560, 900].map((offset) => at(offset))).toEqual([
      0, 0, 0, 1, 1, 2, 3,
    ]);
  });

  it("goes to the next rest in a flick's own direction", () => {
    expect(at(40, 0.5)).toBe(1);
    expect(at(40, 0.49)).toBe(0);
    expect(at(600, 1)).toBe(2);
    expect(at(300, -1)).toBe(0);
    expect(at(360, -1)).toBe(1);
  });

  it("makes a flick worth one photograph from where the drag began", () => {
    expect(settleIndex(rests, 200, 1, 40, 1)).toBe(2);
    expect(settleIndex(rests, 500, -1, -40, 1)).toBe(0);
    expect(settleIndex(rests, 976, 1, 40, 3)).toBe(3);
  });

  it("asks a flick for 32px of travel, and does not wrap", () => {
    expect(at(31, 2)).toBe(0);
    expect(at(976, 2)).toBe(3);
    expect(at(0, -2, 50)).toBe(0);
  });
});

describe("<ImageCarousel>", () => {
  const SLIDE = 344;
  /** Press, move in two steps, and hold still so that no flick is left. */
  let clock = 1000;
  const at = (x: number, more: object = {}): object => ({
    clientX: x, clientY: 50, pointerId: 1, pointerType: "mouse", buttons: 1, timeStamp: clock, ...more,
  });
  const press = (x = 300, more: object = {}): void => {
    clock += 1000;
    fireEvent.pointerDown(screen.getByTestId("g"), at(x, more));
  };
  const move = (x: number, ms = 200, target: Element = screen.getByTestId("g")): void => {
    clock += ms;
    fireEvent.pointerMove(target, at(x));
  };
  const lift = (x: number, ms = 200, target: Element = screen.getByTestId("g")): void => {
    clock += ms;
    fireEvent.pointerUp(target, at(x, { buttons: 0 }));
    nextFrame();
  };
  const drag = (dx: number): void => {
    press();
    move(300 + dx / 2);
    move(300 + dx);
    lift(300 + dx);
  };
  const strip = (): HTMLElement =>
    screen.getByTestId("g-strip").querySelector("ul") as HTMLElement;

  it("leaves 14% to the neighbour, without dots", () => {
    carousel();
    expect(screen.getByTestId("g-strip").getAttribute("data-stapel-carousel-peek")).toBe("14%");
    expect(dots()).toBe(0);
  });

  it("gives a lone photograph the whole strip", () => {
    render(<ImageCarousel images={FOUR.slice(0, 1)} alt={alt} label="Photos" data-testid="g" />);
    expect(screen.getByTestId("g-strip").getAttribute("data-stapel-carousel-peek")).toBe("0px");
  });

  it("takes the host's peek", () => {
    carousel({ peek: "48px" });
    expect(screen.getByTestId("g-strip").getAttribute("data-stapel-carousel-peek")).toBe("48px");
  });

  it("follows the mouse one to one, with the snap off, and clamps at the ends", () => {
    carousel();
    press();
    move(300 - 50);
    expect(strip().scrollLeft).toBe(50);
    expect(strip().style.scrollSnapType).toBe("none");
    move(300 - 210);
    expect(strip().scrollLeft).toBe(210);
    move(300 + 80);
    expect(strip().scrollLeft).toBe(0);
    lift(380);
    expect(strip().style.scrollSnapType).toBe("");
    expect(active()).toBe("0");
  });

  it("settles on the nearest photograph: 20% and 40% go back, 60% goes on", () => {
    const seen: number[] = [];
    carousel({ onIndexChange: (i) => seen.push(i) });
    drag(-0.2 * SLIDE);
    expect(strip().scrollLeft).toBe(0);
    drag(-0.4 * SLIDE);
    expect(strip().scrollLeft).toBe(0);
    drag(-0.6 * SLIDE);
    expect(strip().scrollLeft).toBe(SLIDE);
    drag(0.6 * SLIDE);
    expect(strip().scrollLeft).toBe(0);
    expect(seen).toEqual([1, 0]);
  });

  it("turns a photograph for a short quick flick, either way", () => {
    carousel();
    press();
    move(280, 16);
    move(260, 16);
    lift(255, 8);
    expect(active()).toBe("1");
    press();
    move(320, 16);
    lift(345, 16);
    expect(active()).toBe("0");
  });

  it("counts a flick made during the settling from the photograph it is bound for", () => {
    carousel();
    const box = strip();
    // A smooth scroll that has gone 100px of its 344 when the mouse comes back.
    const slow = (to: ScrollToOptions): void => {
      box.scrollLeft += Math.sign((to.left ?? 0) - box.scrollLeft) * 100;
    };
    Object.defineProperty(box, "scrollTo", { value: slow, configurable: true });
    const flick = (dx: number): void => {
      press();
      move(300 + dx / 2, 16);
      clock += 16;
      fireEvent.pointerUp(box, at(300 + dx, { buttons: 0 }));
    };
    flick(-40);
    expect(active()).toBe("1");
    flick(-40);
    expect(active()).toBe("2");
    // The strip has not reached photograph 1 yet: back is where 0 rests.
    flick(40);
    expect(active()).toBe("0");
  });

  describe("reports while a drag takes over a settle", () => {
    const seen: number[] = [];
    /** A smooth scroll that goes 30px and is then caught by the next press. */
    const slowCarousel = (): HTMLElement => {
      seen.length = 0;
      carousel({ onIndexChange: (i) => seen.push(i) });
      const box = strip();
      const slow = (to: ScrollToOptions): void => {
        box.scrollLeft += Math.sign((to.left ?? 0) - box.scrollLeft) * 30;
      };
      Object.defineProperty(box, "scrollTo", { value: slow, configurable: true });
      return box;
    };
    const flick = (dx: number): void => {
      press();
      move(300 + dx * 0.9, 16);
      lift(300 + dx, 16);
    };

    it("counts up for quick flicks forward, though the strip lags behind", () => {
      const box = slowCarousel();
      flick(-40);
      flick(-40);
      expect(box.scrollLeft).toBe(140);
      // This drag carries the strip over the border between 0 and 1.
      flick(-40);
      expect(box.scrollLeft).toBe(210);
      expect(seen).toEqual([1, 2, 3]);
      expect(active()).toBe("3");
    });

    it("counts down for quick flicks back", () => {
      const box = slowCarousel();
      box.scrollLeft = 3 * SLIDE;
      expect(seen).toEqual([3]);
      flick(40);
      flick(40);
      flick(40);
      expect(seen).toEqual([3, 2, 1, 0]);
    });

    it("keeps the target until the release, and then says where the strip settles", () => {
      const box = slowCarousel();
      flick(-40);
      press();
      move(300 + 50);
      expect(box.scrollLeft).toBe(20);
      expect(seen).toEqual([1]);
      lift(350);
      expect(seen).toEqual([1, 0]);
      expect(active()).toBe("0");
    });

    it("does not report the photographs such a drag passes", () => {
      const box = slowCarousel();
      flick(-40);
      press();
      move(300 - 500);
      expect(box.scrollLeft).toBe(570);
      move(300 - 280);
      lift(300 - 280);
      expect(seen).toEqual([1]);
      expect(active()).toBe("1");
    });

    it("reports nothing for a cancel: the strip goes on to the target", () => {
      slowCarousel();
      flick(-40);
      press();
      move(300 - 500);
      fireEvent.pointerCancel(document.body, at(-200));
      nextFrame();
      expect(seen).toEqual([1]);
      expect(active()).toBe("1");
    });

    it("says where the strip is when another press ends the drag without a release", () => {
      slowCarousel();
      flick(-40);
      press();
      move(300 - 500);
      expect(seen).toEqual([1]);
      press(300, { pointerType: "touch", pointerId: 2 });
      expect(seen).toEqual([1, 2]);
    });

    it("follows the strip again in a drag that starts at rest", () => {
      const box = slowCarousel();
      flick(-40);
      box.scrollLeft = SLIDE;
      nextFrame();
      press();
      move(300 - 200);
      expect(seen).toEqual([1, 2]);
      move(300);
      expect(seen).toEqual([1, 2, 1]);
    });
  });

  it("settles smoothly, and at once under reduced motion", () => {
    carousel();
    const smooth = vi.spyOn(strip(), "scrollTo");
    drag(-250);
    expect(smooth).toHaveBeenLastCalledWith({ left: SLIDE, behavior: "smooth" });
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion") }));
    drag(250);
    expect(smooth).toHaveBeenLastCalledWith({ left: 0, behavior: "instant" });
  });

  it("captures the pointer once it is a drag, and hears a release outside the box", () => {
    const box = carousel();
    const capture = vi.fn();
    Object.defineProperty(box, "setPointerCapture", { value: capture });
    press();
    move(300 - DRAG_SLOP_PX + 1);
    expect(capture).not.toHaveBeenCalled();
    move(60, 200, document.body);
    expect(capture).toHaveBeenCalledWith(1);
    lift(60, 200, document.body);
    expect(active()).toBe("1");
    move(300);
    expect(strip().scrollLeft).toBe(SLIDE);
  });

  it("ends a drag whose release nobody reported at the next move", () => {
    carousel();
    press();
    move(60);
    clock += 200;
    fireEvent.pointerMove(document.body, at(60, { buttons: 0 }));
    nextFrame();
    expect(active()).toBe("1");
    expect(strip().style.scrollSnapType).toBe("");
  });

  it("goes back to the photograph it started on when the pointer is cancelled", () => {
    carousel();
    press();
    move(60);
    expect(active()).toBe("1");
    fireEvent.pointerCancel(document.body, at(60));
    nextFrame();
    expect(active()).toBe("0");
    expect(strip().scrollLeft).toBe(0);
  });

  it("reads neither a finger, a pen nor another button", () => {
    carousel();
    for (const more of [{ pointerType: "touch" }, { pointerType: "pen" }, { button: 2 }]) {
      press(300, more);
      move(60);
      expect(strip().scrollLeft).toBe(0);
    }
  });

  it("leaves the mouse alone when the host turns the drag off", () => {
    carousel({ mouseDrag: false });
    drag(-250);
    expect(strip().scrollLeft).toBe(0);
  });

  it("follows the mouse in a right-to-left strip, where forward is to the right", () => {
    render(<ImageCarousel images={FOUR} alt={alt} label="Photos" data-testid="g" />);
    layOut(SLIDE, true);
    press();
    move(400);
    expect(strip().scrollLeft).toBe(-100);
    move(550);
    lift(550);
    expect(strip().scrollLeft).toBe(-SLIDE);
    expect(active()).toBe("1");
    press();
    move(275, 16);
    lift(250, 16);
    expect(active()).toBe("0");
  });

  it("opens a slide's link for a press under the slop, and not after a drag", () => {
    const opened = vi.fn((event: { preventDefault: () => void }) => {
      event.preventDefault();
    });
    carousel({
      renderSlide: (ready, { number }) => (
        <a href="#x" data-testid={`link-${String(number)}`} onClick={opened}>
          {ready}
        </a>
      ),
    });
    const link = screen.getByTestId("link-1");
    drag(-(DRAG_SLOP_PX - 1));
    fireEvent.click(link, { detail: 1 });
    expect(opened).toHaveBeenCalledTimes(1);
    drag(-DRAG_SLOP_PX);
    fireEvent.click(link, { detail: 1 });
    expect(opened).toHaveBeenCalledTimes(1);
    drag(-200);
    fireEvent.click(link, { detail: 0 });
    expect(opened).toHaveBeenCalledTimes(2);
  });

  it("starts no native drag and no text selection", () => {
    const box = carousel();
    expect(fireEvent.dragStart(box)).toBe(false);
    const select = (): boolean =>
      document.dispatchEvent(new Event("selectstart", { cancelable: true, bubbles: true }));
    expect(select()).toBe(true);
    press();
    expect(select()).toBe(false);
    lift(300);
    expect(select()).toBe(true);
  });

  it("opens on `index` without an animation", () => {
    const scrollTo = vi.fn();
    Element.prototype.scrollTo = scrollTo as unknown as typeof Element.prototype.scrollTo;
    render(<ImageCarousel images={FOUR} alt={alt} label="Photos" index={2} data-testid="g" />);
    expect(scrollTo).toHaveBeenCalledWith({ left: 0, behavior: "instant" });
    delete (Element.prototype as { scrollTo?: unknown }).scrollTo;
  });
});
