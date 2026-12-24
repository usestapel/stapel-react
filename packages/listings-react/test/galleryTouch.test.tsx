/**
 * WHO GETS A FINGER ON A PHOTOGRAPH. A strip that scrolls is the browser's; a
 * stage that scrolls nothing reads the sideways drag itself and leaves the
 * vertical pan and the pinch. jsdom has no gestures: these are the
 * declarations and the handlers, the movement is a browser fact.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ListingDetailPane } from "../src/default/index.js";
import { cardGalleryCss } from "../src/default/cardGallery.js";
import { detailGalleryCss } from "../src/default/detailGallery.js";
import { relatedStripCss } from "../src/default/ListingRelated.js";
import { TestProviders, mockServer } from "./harness.js";
import { detail, statusInfo } from "./fixtures.js";

/** Every `touch-action` in a sheet, with the selector list that declares it. */
function touchActions(css: string): Record<string, string> {
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g);
  return Object.fromEntries(
    [...rules].flatMap((rule) => {
      const found = /touch-action:\s*([^;}]+)/.exec(rule[2] ?? "");
      return found ? [[(rule[1] ?? "").trim(), (found[1] ?? "").trim()]] : [];
    })
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("touch-action, per element", () => {
  it("gives a card's strip both pans and the pinch", () => {
    expect(touchActions(cardGalleryCss())).toEqual({
      ".stapel-listing-gallery [data-stapel-carousel-strip]": "manipulation",
    });
  });

  it("lets the pan leave a card strip that has nothing to scroll", () => {
    const css = cardGalleryCss();
    expect(css).toContain(
      '.stapel-listing-gallery:is([data-gallery-photos="0"],[data-gallery-photos="1"]) ' +
        "[data-stapel-carousel-strip]{overscroll-behavior-x:auto}"
    );
    expect(css).toContain(
      "@media (pointer: coarse){.stapel-listing-gallery [data-stapel-carousel-strip]{overscroll-behavior-x:auto}}"
    );
  });

  it("gives the page's strip the same, and keeps the lightbox stage's sideways drag", () => {
    expect(touchActions(detailGalleryCss())).toEqual({
      '.stapel-listings-detail-gallery[data-gallery-layout="strip"]': "manipulation",
      ".stapel-listings-lightbox-stage": "pan-y pinch-zoom",
    });
  });

  it("declares nothing on the rail, which the browser scrolls", () => {
    expect(touchActions(relatedStripCss())).toEqual({});
  });
});

/** The strip with the geometry jsdom does not lay out. */
async function strip(): Promise<{ node: HTMLElement; scrollTo: ReturnType<typeof vi.fn> }> {
  render(
    <TestProviders
      server={mockServer({
        "/listings/7/status/": { body: statusInfo() },
        "/listings/7/": { body: detail({ images: ["image/a", "image/b", "image/c"] }) },
      })}
      resolveImage
    >
      <ListingDetailPane id={7} galleryLayout="strip" />
    </TestProviders>
  );
  const node = await waitFor(() => screen.getByTestId("listings-detail-gallery"));
  const slide = node.firstElementChild as HTMLElement;
  vi.spyOn(slide, "getBoundingClientRect").mockReturnValue({ width: 300 } as DOMRect);
  const scrollTo = vi.fn();
  (node as unknown as { scrollTo: unknown }).scrollTo = scrollTo;
  return { node, scrollTo };
}

function drag(node: HTMLElement, pointerType: string): void {
  const fire = (type: string, x: number): void => {
    const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: 100 });
    Object.defineProperty(event, "pointerType", { value: pointerType });
    fireEvent(node, event);
  };
  fire("pointerdown", 280);
  fire("pointerup", 60);
}

describe("the page's strip", () => {
  it("does not move itself under a finger", async () => {
    const { node, scrollTo } = await strip();
    drag(node, "touch");
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("commits one photograph for a mouse drag, which scrolls nothing by itself", async () => {
    const { node, scrollTo } = await strip();
    drag(node, "mouse");
    expect(scrollTo).toHaveBeenCalledWith({ left: 300, behavior: "smooth" });
  });
});
