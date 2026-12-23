import { useState } from "react";
import type { ReactElement } from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Image } from "../src/Image.js";
import type { StapelImage, VariantMeta } from "../src/tiers.js";

class MockResizeObserver {
  static instances: MockResizeObserver[] = [];

  callback: ResizeObserverCallback;
  observed: Element[] = [];

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
    MockResizeObserver.instances.push(this);
  }

  observe(el: Element): void {
    this.observed.push(el);
  }

  unobserve(): void {}

  disconnect(): void {}

  trigger(width: number, height: number): void {
    const entry = {
      target: this.observed[0],
      contentRect: { width, height },
      contentBoxSize: [{ inlineSize: width, blockSize: height }],
    } as unknown as ResizeObserverEntry;
    this.callback([entry], this as unknown as ResizeObserver);
  }
}


function lastObserver(): MockResizeObserver {
  const ro = MockResizeObserver.instances.at(-1);
  if (ro === undefined) {
    throw new Error("no ResizeObserver instance");
  }
  return ro;
}

const PREVIEW_TIERS = [160, 240, 480, 560, 720, 1080];

function portraitMeta(): StapelImage {
  const variants: VariantMeta[] = [
    { tier: "32", branch: null, url: "cdn://img/32.webp", width: 32, height: 43 },
    { tier: "64", branch: null, url: "cdn://img/64.webp", width: 64, height: 85 },
    { tier: "120", branch: null, url: "cdn://img/120.webp", width: 120, height: 160 },
  ];
  for (const tier of PREVIEW_TIERS) {
    variants.push(
      { tier: String(tier), branch: "w", url: `cdn://img/${tier}w.webp`, width: tier, height: Math.round(tier / 0.75) },
      { tier: String(tier), branch: "h", url: `cdn://img/${tier}h.webp`, width: Math.round(tier * 0.75), height: tier }
    );
  }
  variants.push({
    tier: "original",
    branch: null,
    url: "cdn://img/original.webp",
    width: 3024,
    height: 4032,
  });
  return {
    source: "cdn",
    url: "cdn://img/original.webp",
    mime: "image/webp",
    width: 3024,
    height: 4032,
    aspect: 0.75,
    square: false,
    preview_b64: "data:image/webp;base64,UklGRi4A",
    variants,
  };
}

describe("<Image>", () => {
  beforeEach(() => {
    MockResizeObserver.instances = [];
    vi.stubGlobal("ResizeObserver", MockResizeObserver);
    vi.stubGlobal("devicePixelRatio", 1);
    // jsdom does not load images; decode() must resolve so the swap commits.
    Object.defineProperty(window.HTMLImageElement.prototype, "decode", {
      configurable: true,
      writable: true,
      value: vi.fn().mockResolvedValue(undefined),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sets aspect-ratio on the container from metadata before any measurement", () => {
    const { container } = render(<Image meta={portraitMeta()} alt="photo" />);
    const root = container.firstElementChild as HTMLElement;
    expect(root.style.aspectRatio).toBe("0.75");
  });

  it("renders the blur-up preview from preview_b64 before the tier loads", () => {
    const meta = portraitMeta();
    const { container } = render(<Image meta={meta} alt="photo" />);
    const blur = container.querySelector("img[aria-hidden='true']");
    expect(blur).not.toBeNull();
    expect(blur?.getAttribute("src")).toBe(meta.preview_b64);
    // The real image has not been chosen yet — no measurement happened.
    expect(screen.queryByAltText("photo")).toBeNull();
  });

  it("degrades to the single url when there is no ladder (a link / unprocessed file)", async () => {
    const link: StapelImage = {
      source: "link",
      url: "https://cdn.example/oauth-avatar.png",
      mime: null,
      width: null,
      height: null,
      aspect: null,
      square: false,
      preview_b64: null,
      variants: [],
    };
    const { container } = render(<Image meta={link} alt="avatar" />);
    // No measurement needed — the single url shows immediately.
    const img = await screen.findByAltText("avatar");
    expect(img.getAttribute("src")).toBe("https://cdn.example/oauth-avatar.png");
    // No aspect known → no aspect-ratio pinned, no blur-up layer.
    const root = container.firstElementChild as HTMLElement;
    expect(root.style.aspectRatio).toBe("");
    expect(container.querySelector("img[aria-hidden='true']")).toBeNull();
  });

  it("picks the branch/tier from the measured slot (owner's case: portrait in a wide slot → w)", async () => {
    render(<Image meta={portraitMeta()} alt="photo" />);
    const ro = lastObserver();
    act(() => {
      ro.trigger(640, 360);
    });
    const img = await screen.findByAltText("photo");
    // cover, Ri 0.75 < Rs 1.78 → w; 640 > 560×1.1 → 720w.
    expect(img.getAttribute("src")).toBe("cdn://img/720w.webp");
  });

  it("upgrades on slot growth, after decode", async () => {
    render(<Image meta={portraitMeta()} alt="photo" />);
    const ro = lastObserver();
    act(() => {
      ro.trigger(300, 200);
    });
    // Needs 300×200 device px; the smallest variant cover draws at ≤ ×1.1 is
    // 480h (360×480) — 480w (480×640) would be 1.8× the pixels.
    await waitFor(() => {
      expect(screen.getByAltText("photo").getAttribute("src")).toBe("cdn://img/480h.webp");
    });
    act(() => {
      ro.trigger(700, 400);
    });
    await waitFor(() => {
      expect(screen.getByAltText("photo").getAttribute("src")).toBe("cdn://img/720w.webp");
    });
  });

  // THE OWNER'S CASE, verbatim: "small images must get small webp".
  //
  // A slot does not arrive at its final size. A card grid before its container
  // query resolves, a flex row before it wraps, a phone that starts in
  // landscape — the element is measured WIDE and then settles NARROW. While
  // the measurement was a per-axis high-water mark this was unrecoverable:
  // the first wide reading was kept for ever and a 96px thumbnail asked for
  // the tier a hero needs. Nothing is painted yet here, so re-picking smaller
  // is not a downgrade — it is the correct answer arriving.
  it("a slot that lays out wide and settles SMALL asks for the small tier", async () => {
    render(<Image meta={portraitMeta()} alt="photo" />);
    const ro = lastObserver();
    act(() => {
      ro.trigger(900, 1200); // the pre-layout box
      ro.trigger(96, 128); // …the box it actually renders at
    });
    const img = await screen.findByAltText("photo");
    // 96 CSS px x dpr 1 = 96 needed; the smallest tier that does not upscale
    // past the x1.1 tolerance is 120 (min-side, serves either axis).
    expect(img.getAttribute("src")).toBe("cdn://img/120.webp");
  });

  it("spends the device pixel ratio: the same small slot at 3x asks for 3x the pixels", async () => {
    vi.stubGlobal("devicePixelRatio", 3);
    render(<Image meta={portraitMeta()} alt="photo" />);
    act(() => {
      lastObserver().trigger(96, 128);
    });
    const img = await screen.findByAltText("photo");
    // 96×128 at 3x = 288×384 device px -> 480h (360×480); 240w (240×320) is
    // short by more than ×1.1.
    expect(img.getAttribute("src")).toBe("cdn://img/480h.webp");
  });

  it("re-picks on a resize, and only after the slot holds still", async () => {
    render(<Image meta={portraitMeta()} alt="photo" />);
    const ro = lastObserver();
    act(() => {
      ro.trigger(300, 400);
    });
    // A slot of the image's own aspect: 480h (360×480) fills it, not 480w.
    await waitFor(() => {
      expect(screen.getByAltText("photo").getAttribute("src")).toBe("cdn://img/480h.webp");
    });
    // A drag across the whole range: every intermediate width would otherwise
    // be its own tier decision, and its own fetch.
    act(() => {
      for (let w = 300; w <= 900; w += 25) {
        ro.trigger(w, 1200);
      }
    });
    await waitFor(() => {
      expect(screen.getByAltText("photo").getAttribute("src")).toBe("cdn://img/1080w.webp");
    });
  });

  it("never downgrades: a shrink keeps the already-rendered tier", async () => {
    render(<Image meta={portraitMeta()} alt="photo" />);
    const ro = lastObserver();
    act(() => {
      ro.trigger(640, 360);
    });
    await waitFor(() => {
      expect(screen.getByAltText("photo").getAttribute("src")).toBe("cdn://img/720w.webp");
    });
    act(() => {
      ro.trigger(200, 120);
    });
    // The slot really did shrink and the hook really does report it — the
    // guard that keeps the painted tier is the LOAD effect's, one layer up
    // from the ruler.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    expect(screen.getByAltText("photo").getAttribute("src")).toBe("cdn://img/720w.webp");
  });

  it("never swaps to a variant with no more pixels on either side, whatever its branch", async () => {
    render(<Image meta={portraitMeta()} alt="photo" />);
    const ro = lastObserver();
    act(() => {
      ro.trigger(500, 300);
    });
    await waitFor(() => {
      expect(screen.getByAltText("photo").getAttribute("src")).toBe("cdn://img/480w.webp");
    });
    act(() => {
      ro.trigger(300, 400); // alone this slot picks 480h (360×480), inside 480×640
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    expect(screen.getByAltText("photo").getAttribute("src")).toBe("cdn://img/480w.webp");
  });

  // The bug this pins: a host resolver is documented as
  // `resolveImage: (ref) => ({ … })`, called inline in render, so `meta` is a
  // FRESH object every render. Keying the load effect on that object made a
  // caller's re-render cancel the decode already in flight, and a screen that
  // re-renders while a photo loads showed an empty slot for ever — no image,
  // no error box.
  it("a caller re-rendering with a fresh equal meta object still commits the image", async () => {
    function Host(): ReactElement {
      const [tick, setTick] = useState(0);
      // A new object identity on every render, exactly like a host resolver.
      return (
        <div>
          <button type="button" onClick={() => { setTick((n) => n + 1); }}>
            {`re-render ${String(tick)}`}
          </button>
          <Image meta={portraitMeta()} alt="photo" />
        </div>
      );
    }
    // A decode that does not resolve until this test says so — otherwise the
    // mocked one settles in the same microtask and the race never happens.
    const pending: (() => void)[] = [];
    Object.defineProperty(window.HTMLImageElement.prototype, "decode", {
      configurable: true,
      writable: true,
      value: vi.fn().mockImplementation(
        () => new Promise<void>((resolve) => { pending.push(resolve); })
      ),
    });

    render(<Host />);
    const ro = lastObserver();
    act(() => {
      ro.trigger(640, 360);
    });
    // Past the slot's trailing debounce, so the pick has actually been made.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    // Three re-renders WHILE the decode is in flight — the shape that used to
    // cancel every attempt and leave the slot empty for ever.
    for (let i = 0; i < 3; i += 1) {
      act(() => {
        screen.getByRole("button").click();
      });
    }
    expect(pending.length).toBe(1);
    await act(async () => {
      for (const resolve of pending) resolve();
      await Promise.resolve();
    });
    const img = await screen.findByAltText("photo");
    expect(img.getAttribute("src")).toBe("cdn://img/720w.webp");
  });

  // An unmeasured ladder is the honest shape for a CDN-reference resolver that
  // cannot read variant metadata: every `width`/`height` is null. The
  // upgrade-only guard compared areas, both of which were 0, so `0 <= 0`
  // refused the very first upgrade and the image froze on nothing.
  it("upgrades a ladder whose variants report no width", async () => {
    const unmeasured: StapelImage = {
      source: "cdn",
      url: "cdn://ref/720w.webp",
      mime: "image/webp",
      width: null,
      height: null,
      aspect: null,
      square: false,
      preview_b64: null,
      variants: PREVIEW_TIERS.map((tier) => ({
        tier: String(tier),
        branch: "w" as const,
        url: `cdn://ref/${String(tier)}w.webp`,
        width: null,
        height: null,
      })),
    };
    render(<Image meta={unmeasured} alt="photo" />);
    const ro = lastObserver();
    act(() => {
      ro.trigger(200, 150);
    });
    await waitFor(() => {
      expect(screen.getByAltText("photo").getAttribute("src")).toBe("cdn://ref/240w.webp");
    });
    act(() => {
      ro.trigger(700, 525);
    });
    await waitFor(() => {
      expect(screen.getByAltText("photo").getAttribute("src")).toBe("cdn://ref/720w.webp");
    });
  });

  describe("another picture on the same mounted component", () => {
    /** An unmeasured ladder: the tier is all there is to compare. */
    function photo(id: string): StapelImage {
      return {
        source: "cdn",
        url: `cdn://${id}/original.webp`,
        mime: "image/webp",
        width: null,
        height: null,
        aspect: null,
        square: false,
        preview_b64: `data:image/webp;base64,${id}`,
        variants: PREVIEW_TIERS.map((tier) => ({
          tier: String(tier),
          branch: "w" as const,
          url: `cdn://${id}/${String(tier)}w.webp`,
          width: null,
          height: null,
        })),
      };
    }

    /** `decode()` that settles only when the test says so, by url. */
    function holdDecodes(): Map<string, { ok: () => void; fail: () => void }> {
      const held = new Map<string, { ok: () => void; fail: () => void }>();
      Object.defineProperty(window.HTMLImageElement.prototype, "decode", {
        configurable: true,
        writable: true,
        value: function decode(this: HTMLImageElement): Promise<void> {
          return new Promise<void>((resolve, reject) => {
            held.set(this.src, {
              ok: () => { resolve(); },
              fail: () => { reject(new DOMException("boom", "EncodingError")); },
            });
          });
        },
      });
      return held;
    }

    async function settle(run: () => void): Promise<void> {
      await act(async () => {
        run();
        await Promise.resolve();
      });
    }

    async function measure(width: number, height: number): Promise<void> {
      act(() => {
        lastObserver().trigger(width, height);
      });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 200));
      });
    }

    const src = (): string | null | undefined =>
      screen.queryByAltText("photo")?.getAttribute("src");

    it("loads the new picture at the same tier", async () => {
      const { rerender } = render(<Image meta={photo("one")} alt="photo" />);
      await measure(700, 525);
      expect(src()).toBe("cdn://one/720w.webp");
      rerender(<Image meta={photo("two")} alt="photo" />);
      await waitFor(() => {
        expect(src()).toBe("cdn://two/720w.webp");
      });
    });

    it("loads the new picture even when its pick is smaller", async () => {
      const link: StapelImage = {
        ...photo("small"),
        url: "cdn://small/only.webp",
        width: 100,
        height: 100,
        variants: [],
      };
      const { rerender } = render(<Image meta={portraitMeta()} alt="photo" />);
      await measure(700, 400);
      expect(src()).toBe("cdn://img/720w.webp");
      rerender(<Image meta={link} alt="photo" />);
      await waitFor(() => {
        expect(src()).toBe("cdn://small/only.webp");
      });
    });

    it("keeps the painted tier when the same picture is offered a lower one", async () => {
      const { rerender } = render(<Image meta={photo("one")} alt="photo" />);
      await measure(700, 525);
      rerender(<Image meta={photo("one")} alt="photo" />);
      await measure(200, 150);
      expect(src()).toBe("cdn://one/720w.webp");
    });

    it("shows the new picture's placeholder, not the old photo, while it loads", async () => {
      const held = holdDecodes();
      const { container, rerender } = render(<Image meta={photo("one")} alt="photo" />);
      await measure(700, 525);
      await settle(() => { held.get("cdn://one/720w.webp")?.ok(); });
      await waitFor(() => {
        expect(screen.getByAltText("photo").style.opacity).toBe("1");
      });

      rerender(<Image meta={photo("two")} alt="photo" />);
      expect(src()).toBeUndefined();
      expect(
        container.querySelector("img[aria-hidden='true']")?.getAttribute("src")
      ).toBe("data:image/webp;base64,two");

      await settle(() => { held.get("cdn://two/720w.webp")?.ok(); });
      expect(src()).toBe("cdn://two/720w.webp");
    });

    it("does not resurrect the old picture from an upgrade still in flight", async () => {
      const held = holdDecodes();
      const { rerender } = render(<Image meta={photo("one")} alt="photo" />);
      await measure(200, 150);
      await settle(() => { held.get("cdn://one/240w.webp")?.ok(); });
      await measure(700, 525); // the 720w upgrade of picture one is now in flight
      rerender(<Image meta={photo("two")} alt="photo" />);
      await settle(() => { held.get("cdn://two/720w.webp")?.ok(); });
      await settle(() => { held.get("cdn://one/720w.webp")?.ok(); });
      expect(src()).toBe("cdn://two/720w.webp");
    });

    it("reports the new picture's failure instead of keeping the old photo", async () => {
      const held = holdDecodes();
      const { rerender } = render(<Image meta={photo("one")} alt="photo" />);
      await measure(700, 525);
      await settle(() => { held.get("cdn://one/720w.webp")?.ok(); });
      rerender(<Image meta={photo("two")} alt="photo" />);
      await settle(() => { held.get("cdn://two/720w.webp")?.fail(); });
      expect(src()).toBeUndefined();
      expect(screen.getByTestId("stapel-image-error")).not.toBeNull();
    });

    it("does not carry one picture's error over to the next", async () => {
      const held = holdDecodes();
      const { rerender } = render(<Image meta={photo("one")} alt="photo" />);
      await measure(700, 525);
      await settle(() => { held.get("cdn://one/720w.webp")?.fail(); });
      expect(screen.getByTestId("stapel-image-error")).not.toBeNull();
      rerender(<Image meta={photo("two")} alt="photo" />);
      expect(screen.queryByTestId("stapel-image-error")).toBeNull();
      await settle(() => { held.get("cdn://two/720w.webp")?.ok(); });
      expect(src()).toBe("cdn://two/720w.webp");
    });
  });

  it("passes through img props and applies fit", async () => {
    render(<Image meta={portraitMeta()} alt="photo" fit="contain" loading="lazy" />);
    const ro = lastObserver();
    act(() => {
      ro.trigger(640, 360);
    });
    const img = await screen.findByAltText("photo");
    expect(img.getAttribute("loading")).toBe("lazy");
    expect((img as HTMLImageElement).style.objectFit).toBe("contain");
    // contain flips the axis for a portrait in a wide slot → h-branch (360 → 480h).
    expect(img.getAttribute("src")).toBe("cdn://img/480h.webp");
  });
});

/**
 * P-3 from the live storefront walk: `loader.onerror = commit` treated a load
 * that never arrived as a load that did, so a dead CDN url rendered as an
 * `<img>` the browser had already refused — the torn-page glyph, sized to the
 * slot, with nothing the caller could say instead.
 */
describe("<Image> when the variant will not load", () => {
  beforeEach(() => {
    MockResizeObserver.instances = [];
    vi.stubGlobal("ResizeObserver", MockResizeObserver);
    vi.stubGlobal("devicePixelRatio", 1);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** jsdom fetches nothing: a rejected `decode()` IS the failure a browser
   * reports for a url that does not resolve. */
  function stubDecode(result: "resolve" | "reject"): void {
    Object.defineProperty(window.HTMLImageElement.prototype, "decode", {
      configurable: true,
      writable: true,
      value:
        result === "resolve"
          ? vi.fn().mockResolvedValue(undefined)
          : vi.fn().mockRejectedValue(new DOMException("boom", "EncodingError")),
    });
  }

  it("renders the neutral placeholder with the alt text, not a broken img", async () => {
    stubDecode("reject");
    const { container } = render(<Image meta={portraitMeta()} alt="Bosch drill" />);
    act(() => {
      lastObserver().trigger(640, 360);
    });
    const placeholder = await screen.findByTestId("stapel-image-error");
    expect(placeholder.textContent).toContain("Bosch drill");
    expect(placeholder.querySelector("svg")).not.toBeNull();
    // No <img> pointed at the url that failed, and no blur-up standing in for
    // an image that is not coming.
    expect(screen.queryByAltText("Bosch drill")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    // It is announced as an image with the description the caller wrote.
    expect(placeholder.getAttribute("role")).toBe("img");
    expect(placeholder.getAttribute("aria-label")).toBe("Bosch drill");
  });

  it("hands `renderError` the alt, the meta and the url that failed", async () => {
    stubDecode("reject");
    const meta = portraitMeta();
    render(
      <Image
        meta={meta}
        alt="Bosch drill"
        renderError={({ alt, meta: got, url }) => (
          <div data-testid="own-error">
            {alt}|{String(got === meta)}|{url}
          </div>
        )}
      />
    );
    act(() => {
      lastObserver().trigger(640, 360);
    });
    const own = await screen.findByTestId("own-error");
    expect(own.textContent).toBe("Bosch drill|true|cdn://img/720w.webp");
    expect(screen.queryByTestId("stapel-image-error")).toBeNull();
  });

  it("a failed UPGRADE leaves the tier already on screen alone", async () => {
    stubDecode("resolve");
    render(<Image meta={portraitMeta()} alt="photo" />);
    const ro = lastObserver();
    act(() => {
      ro.trigger(300, 200);
    });
    await waitFor(() => {
      expect(screen.getByAltText("photo").getAttribute("src")).toBe(
        "cdn://img/480h.webp"
      );
    });

    stubDecode("reject");
    act(() => {
      ro.trigger(700, 400);
    });
    await waitFor(() => {
      expect(screen.queryByAltText("photo")).not.toBeNull();
    });
    // The bigger tier never arrived; the person keeps looking at the one that did.
    expect(screen.getByAltText("photo").getAttribute("src")).toBe(
      "cdn://img/480h.webp"
    );
    expect(screen.queryByTestId("stapel-image-error")).toBeNull();
  });

  it("a later successful tier clears the error", async () => {
    stubDecode("reject");
    render(<Image meta={portraitMeta()} alt="photo" />);
    const ro = lastObserver();
    act(() => {
      ro.trigger(300, 200);
    });
    await screen.findByTestId("stapel-image-error");

    stubDecode("resolve");
    act(() => {
      ro.trigger(700, 400);
    });
    await waitFor(() => {
      expect(screen.getByAltText("photo").getAttribute("src")).toBe(
        "cdn://img/720w.webp"
      );
    });
    expect(screen.queryByTestId("stapel-image-error")).toBeNull();
  });
});
