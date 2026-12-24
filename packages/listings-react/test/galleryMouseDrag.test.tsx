/**
 * A mouse drag pages the photographs. A browser answers a press-and-move on an
 * image with its own drag, which ends the pointer gesture in `pointercancel`,
 * so the surfaces that read the drag turn that off.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ListingDetailPane } from "../src/default/index.js";
import { TestProviders, mockServer } from "./harness.js";
import { detail, statusInfo } from "./fixtures.js";

const PHOTOS = ["image/a", "image/b", "image/c"];

/** jsdom ships no `PointerEvent`. */
class TestPointerEvent extends MouseEvent {
  public readonly pointerType: string;
  public constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.pointerType = init.pointerType ?? "";
  }
}
(window as unknown as { PointerEvent: unknown }).PointerEvent = TestPointerEvent;

// jsdom has no `decode`, and without it the sharp `<img>` is never committed.
const proto = HTMLImageElement.prototype as { decode?: () => Promise<void> };
const realDecode = proto.decode;
beforeEach(() => {
  proto.decode = () => Promise.resolve();
});
afterEach(() => {
  if (realDecode === undefined) delete proto.decode;
  else proto.decode = realDecode;
  vi.restoreAllMocks();
});

async function page(layout: "hero" | "strip"): Promise<void> {
  render(
    <TestProviders
      server={mockServer({
        "/listings/7/status/": { body: statusInfo() },
        "/listings/7/": { body: detail({ images: PHOTOS }) },
      })}
      resolveImage
    >
      <ListingDetailPane id={7} galleryLayout={layout} />
    </TestProviders>
  );
  await screen.findByTestId("listings-detail-gallery");
}

/** The `<img>` of one photograph inside a surface, once it is committed. */
async function photo(surface: HTMLElement, ref: string): Promise<HTMLImageElement> {
  return await waitFor(() => {
    const img = surface.querySelector<HTMLImageElement>(`img[src$="${ref}"]`);
    if (img === null) throw new Error("no image yet");
    return img;
  });
}

function mouseDrag(target: Element, from: number, to: number): void {
  const fire = (type: string, x: number): void => {
    fireEvent(
      target,
      new TestPointerEvent(type, {
        clientX: x,
        clientY: 200,
        pointerType: "mouse",
        bubbles: true,
      })
    );
  };
  act(() => {
    fire("pointerdown", from);
    fire("pointermove", to);
    fire("pointerup", to);
  });
}

describe("the lightbox stage under a mouse", () => {
  async function openStage(): Promise<HTMLElement> {
    await page("hero");
    fireEvent.click(screen.getByTestId("listings-detail-hero"));
    return await screen.findByTestId("listings-detail-lightbox-stage");
  }

  it("draws a photograph that is not draggable", async () => {
    const stage = await openStage();
    const img = await photo(stage, "image/a");
    expect(img.getAttribute("draggable")).toBe("false");
  });

  it("refuses a native drag and pages to the next photograph", async () => {
    const stage = await openStage();
    const img = await photo(stage, "image/a");
    // `false` from `fireEvent` is a default that was prevented.
    expect(fireEvent.dragStart(img)).toBe(false);
    mouseDrag(img, 300, 180);
    await waitFor(() => {
      expect(
        screen.getByTestId("listings-detail-lightbox-counter").textContent
      ).toBe("2 of 3");
    });
  });
});

describe("the detail strip under a mouse", () => {
  it("draws photographs that are not draggable, refuses a drag and pages", async () => {
    await page("strip");
    const strip = screen.getByTestId("listings-detail-gallery");
    const img = await photo(strip, "image/a");
    expect(img.getAttribute("draggable")).toBe("false");
    expect(fireEvent.dragStart(img)).toBe(false);
    const scrollTo = vi.fn();
    (strip as unknown as { scrollTo: unknown }).scrollTo = scrollTo;
    for (const child of strip.children) {
      vi.spyOn(child, "getBoundingClientRect").mockReturnValue({
        width: 300,
      } as DOMRect);
    }
    mouseDrag(img, 300, 100);
    expect(scrollTo).toHaveBeenCalledWith({ left: 300, behavior: "smooth" });
  });
});
