/**
 * THE FIRST SCREEN OF THE ONE-COLUMN PAGE: the photo is capped by the screen,
 * and the price is the largest text under it.
 *
 * jsdom lays nothing out, so these assert the rules and who they are applied
 * to; the heights themselves are a browser's to measure.
 */
import { MODAL_BODY_MAX_HEIGHT } from "@stapel/tokens-antd/skin";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  DETAIL_HERO_MAX,
  DETAIL_PRICE_CLASS,
  DETAIL_TITLE_CLASS,
  DETAIL_TYPE_DEFAULTS,
  LIGHTBOX_MAX_HEIGHT,
  LISTINGS_HERO_CLASS,
  ListingDetailPane,
  detailGalleryCss,
  detailRhythmCss,
} from "../src/default/index.js";
import type { ListingDetailPaneProps } from "../src/default/index.js";
import { TestProviders, mockServer } from "./harness.js";
import { detail, statusInfo } from "./fixtures.js";

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(HTMLImageElement.prototype, "decode");
});

async function mount(
  props: Partial<ListingDetailPaneProps>,
  images: string[] = ["image/a", "image/b"]
): Promise<void> {
  const server = mockServer({
    "/listings/7/status/": { body: statusInfo() },
    "/listings/7/": { body: detail({ images }) },
  });
  render(
    <TestProviders server={server} resolveImage>
      <ListingDetailPane id={7} {...props} />
    </TestProviders>
  );
  await screen.findByTestId("listings-detail-title");
}

describe("the hero's cap", () => {
  it("is the one-column page's, with a photo and without one", async () => {
    await mount({ layout: "column", galleryLayout: "hero" });
    expect(screen.getByTestId("listings-detail-hero").dataset["fit"]).toBe("screen");
    cleanup();
    await mount({ layout: "column", galleryLayout: "hero" }, []);
    expect(screen.getByTestId("listings-detail-hero").dataset["fit"]).toBe("screen");
  });

  it("is not the split's, where the title and the price are beside the photo", async () => {
    await mount({ layout: "split" });
    expect(screen.getByTestId("listings-detail-hero").dataset["fit"]).toBeUndefined();
  });

  it("is a maximum a host replaces with one custom property", () => {
    expect(DETAIL_HERO_MAX).toBe("max(15rem, 45svh)");
    expect(detailGalleryCss()).toContain(
      `.${LISTINGS_HERO_CLASS}[data-fit="screen"] > * {\n` +
        `  max-block-size: var(--stapel-listing-detail-hero-max, ${DETAIL_HERO_MAX});`
    );
  });
});

describe("the type under the photo", () => {
  const css = detailRhythmCss();

  it("sizes the price over the title at every width", () => {
    const [least = 0, base = 0, slope = 0, most = 0] = (
      /^clamp\((\d+)px, (\d+)px \+ ([\d.]+)vw, (\d+)px\)$/
        .exec(DETAIL_TYPE_DEFAULTS["price-size"])
        ?.slice(1) ?? []
    ).map(Number);
    const title = parseInt(DETAIL_TYPE_DEFAULTS["title-size"], 10);
    for (const width of [320, 360, 768, 1024, 1440]) {
      const price = Math.min(most, Math.max(least, base + (slope * width) / 100));
      expect(price, String(width)).toBeGreaterThan(title);
    }
  });

  it("reads both sizes from custom properties, past antd's own heading rule", () => {
    for (const [name, size] of Object.entries(DETAIL_TYPE_DEFAULTS)) {
      const own = name === "price-size" ? DETAIL_PRICE_CLASS : DETAIL_TITLE_CLASS;
      expect(css).toContain(
        `.${own}.${own}{font-size:var(--stapel-listing-detail-${name},${size});line-height:1.`
      );
    }
    expect(css).toMatch(new RegExp(`\\.${DETAIL_PRICE_CLASS}\\{[^}]*tabular-nums`));
  });

  it.each(["column", "split"] as const)(
    "puts the same two classes on them in the %s layout, whatever the level",
    async (layout) => {
      await mount({ layout, headingLevel: 1 });
      const title = screen.getByTestId("listings-detail-title");
      expect(title.tagName).toBe("H1");
      expect(title.classList.contains(DETAIL_TITLE_CLASS)).toBe(true);
      expect(
        screen.getByTestId("listings-detail-price").classList.contains(DETAIL_PRICE_CLASS)
      ).toBe(true);
    }
  );
});

describe("the lightbox's photo", () => {
  it("fits the dialog's body, so no part of it is behind a scroll", () => {
    // `MODAL_BODY_MAX_HEIGHT` is the body; its foot padding is antd's 24px.
    expect(MODAL_BODY_MAX_HEIGHT).toBe("calc(100dvh - 220px)");
    expect(LIGHTBOX_MAX_HEIGHT).toBe("min(78dvh, 100dvh - 244px)");
  });
});

describe("the photo's fit", () => {
  /** What the `<img>` itself is told: a box has no `object-fit` to obey. */
  async function fitIn(testId: string): Promise<string | undefined> {
    const box = await screen.findByTestId(testId);
    await waitFor(() => {
      expect(box.querySelector("img")).toBeTruthy();
    });
    return box.querySelector("img")?.style.objectFit;
  }

  it("crops in the hero and shows the whole picture in the lightbox", async () => {
    Object.defineProperty(HTMLImageElement.prototype, "decode", {
      value: () => Promise.resolve(),
      configurable: true,
    });
    await mount({ layout: "column", galleryLayout: "hero" });
    expect(await fitIn("listings-detail-hero")).toBe("cover");
    fireEvent.click(screen.getByTestId("listings-detail-hero"));
    expect(await fitIn("listings-detail-lightbox-stage")).toBe("contain");
  });
});
