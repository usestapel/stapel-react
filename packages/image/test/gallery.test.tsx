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
  segmentIndex,
  swipeStep,
} from "../src/default/gallery.js";
import type { ImageCarouselProps, ImagePagerProps } from "../src/default/gallery.js";
import type { StapelImage } from "../src/index.js";

const BOX = 400;

/** jsdom has no `PointerEvent`; the clock is an input, because speed is. */
class TestPointerEvent extends MouseEvent {
  public readonly pointerType: string;
  readonly #stamp: number | undefined;
  public constructor(type: string, init: PointerEventInit & { timeStamp?: number } = {}) {
    super(type, init);
    this.pointerType = init.pointerType ?? "";
    this.#stamp = init.timeStamp;
  }
  public override get timeStamp(): number {
    return this.#stamp ?? super.timeStamp;
  }
}

function finePointer(fine: boolean): void {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: fine,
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

/** Give the strip a geometry: slides `slide` wide, side by side. */
function layOut(slide: number, rtl = false): ReturnType<typeof vi.fn> {
  const box = screen.getByTestId("g");
  const strip = box.querySelector<HTMLElement>("[data-stapel-carousel-strip]");
  if (strip === null) throw new Error("no strip");
  if (rtl) box.style.direction = strip.style.direction = "rtl";
  let scrolled = 0;
  const rect = (left: number, width: number): DOMRect =>
    ({ left, width, right: left + width, top: 0, bottom: 300, height: 300 }) as DOMRect;
  vi.spyOn(box, "getBoundingClientRect").mockReturnValue(rect(0, BOX));
  vi.spyOn(strip, "getBoundingClientRect").mockReturnValue(rect(0, BOX));
  Object.defineProperty(strip, "scrollLeft", { get: () => scrolled, configurable: true });
  [...strip.children].forEach((child, i) => {
    vi.spyOn(child, "getBoundingClientRect").mockImplementation(() =>
      rect((rtl ? BOX - slide - i * slide : i * slide) - scrolled, slide)
    );
  });
  const scrollTo = vi.fn((to: ScrollToOptions) => {
    scrolled = to.left ?? 0;
    fireEvent.scroll(strip);
    nextFrame();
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

describe("<ImageCarousel>", () => {
  const drag = (dx: number, pointerType = "mouse"): void => {
    const box = screen.getByTestId("g");
    fireEvent.pointerDown(box, { clientX: 300, clientY: 50, pointerType });
    fireEvent.pointerUp(box, { clientX: 300 + dx, clientY: 50, pointerType });
  };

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

  it("turns one photograph for a mouse drag and settles there, both ways", () => {
    const seen: number[] = [];
    carousel({ onIndexChange: (i) => seen.push(i) });
    drag(-900);
    expect(active()).toBe("1");
    drag(-200);
    expect(active()).toBe("2");
    drag(200);
    expect(active()).toBe("1");
    expect(seen).toEqual([1, 2, 1]);
  });

  it("does not wrap at the ends", () => {
    carousel();
    drag(200);
    expect(active()).toBe("0");
  });

  it("refuses a slow drag short of 30% of a slide, and takes the same one flicked", () => {
    let clock = 0;
    vi.spyOn(performance, "now").mockImplementation(() => clock);
    const box = carousel();
    const pull = (ms: number): void => {
      fireEvent.pointerDown(box, { clientX: 300, clientY: 50, pointerType: "mouse" });
      clock += ms;
      fireEvent.pointerUp(box, { clientX: 240, clientY: 50, pointerType: "mouse" });
    };
    pull(1000);
    expect(active()).toBe("0");
    pull(100);
    expect(active()).toBe("1");
  });

  it("does not move itself under a finger", () => {
    carousel();
    drag(-200, "touch");
    expect(active()).toBe("0");
  });

  it("leaves the mouse alone when the host turns the drag off", () => {
    carousel({ mouseDrag: false });
    drag(-200);
    expect(active()).toBe("0");
  });

  it("goes forward for a drag to the right in a right-to-left strip", () => {
    render(<ImageCarousel images={FOUR} alt={alt} label="Photos" data-testid="g" />);
    layOut(344, true);
    drag(200);
    expect(active()).toBe("1");
    drag(-200);
    expect(active()).toBe("0");
  });

  it("does not open a slide's link with the click that ends a drag", () => {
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
    drag(-200);
    fireEvent.click(link, { detail: 1 });
    expect(opened).not.toHaveBeenCalled();
    fireEvent.click(link, { detail: 1 });
    expect(opened).toHaveBeenCalledTimes(1);
    drag(-200);
    fireEvent.click(link, { detail: 0 });
    expect(opened).toHaveBeenCalledTimes(2);
  });

  it("opens on `index` without an animation", () => {
    const scrollTo = vi.fn();
    Element.prototype.scrollTo = scrollTo as unknown as typeof Element.prototype.scrollTo;
    render(<ImageCarousel images={FOUR} alt={alt} label="Photos" index={2} data-testid="g" />);
    expect(scrollTo).toHaveBeenCalledWith({ left: 0, behavior: "instant" });
    delete (Element.prototype as { scrollTo?: unknown }).scrollTo;
  });
});
