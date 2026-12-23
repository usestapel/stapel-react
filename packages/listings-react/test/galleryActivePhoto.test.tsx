/**
 * The picture on screen follows the active photograph.
 *
 * `data-photo` is state, not pixels: `<Image>` only ever upgrades within one
 * picture, so a reused instance kept the first photograph while every stored
 * fact said the second. These assert the committed `<img src>`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ListingDetailPane } from "../src/default/index.js";
import { TestProviders, mockServer } from "./harness.js";
import { detail, statusInfo } from "./fixtures.js";

// A browser animates the dialog in, and antd mounts its content a few frames
// after the dialog itself. jsdom reports no motion support, which mounts both
// at once and hides anything that depends on the order. Read by the motion
// library at import time, hence hoisted.
vi.hoisted(() => {
  const target = window as unknown as Record<string, unknown>;
  target["AnimationEvent"] ??= class extends Event {};
  target["TransitionEvent"] ??= class extends Event {};
  const style = Object.getPrototypeOf(
    document.createElement("div").style
  ) as object;
  for (const name of ["animation", "transition"]) {
    if (!(name in style)) {
      Object.defineProperty(style, name, { value: "", writable: true });
    }
  }
});

// jsdom has no `decode`, and without it a load waits for an event that never
// fires.
const proto = HTMLImageElement.prototype as { decode?: () => Promise<void> };
const realDecode = proto.decode;
beforeEach(() => {
  proto.decode = () => Promise.resolve();
});
afterEach(() => {
  if (realDecode === undefined) delete proto.decode;
  else proto.decode = realDecode;
});

function srcIn(testId: string): string | null {
  // The sharp picture is the last `<img>`; a placeholder may precede it.
  const drawn = screen.getByTestId(testId).querySelectorAll("img");
  return drawn[drawn.length - 1]?.getAttribute("src") ?? null;
}

async function showsPhoto(testId: string, ref: string): Promise<void> {
  await waitFor(
    () => {
      expect(srcIn(testId)).toBe(`https://cdn.test/${ref}`);
    },
    { timeout: 2000 }
  );
}

async function heroPage(): Promise<void> {
  render(
    <TestProviders
      server={mockServer({
        "/listings/7/status/": { body: statusInfo() },
        "/listings/7/": {
          body: detail({ images: ["image/a", "image/b", "image/c"] }),
        },
      })}
      resolveImage
    >
      <ListingDetailPane id={7} layout="split" galleryLayout="hero" />
    </TestProviders>
  );
  await waitFor(() => {
    expect(screen.getByTestId("listings-detail-hero")).toBeTruthy();
  });
  await showsPhoto("listings-detail-hero", "image/a");
}

describe("the picture follows the active photograph", () => {
  it("redraws the hero when a thumbnail is pressed", async () => {
    await heroPage();
    fireEvent.click(
      screen.getAllByTestId("listings-detail-thumb")[1] as HTMLElement
    );
    await showsPhoto("listings-detail-hero", "image/b");
  });

  it("redraws the lightbox stage on next", async () => {
    await heroPage();
    fireEvent.click(screen.getByTestId("listings-detail-hero"));
    await showsPhoto("listings-detail-lightbox-stage", "image/a");
    fireEvent.click(screen.getByTestId("listings-detail-lightbox-next"));
    await showsPhoto("listings-detail-lightbox-stage", "image/b");
  });
});

describe("the lightbox's keys", () => {
  it("answer the first ArrowRight after opening, where focus actually is", async () => {
    await heroPage();
    fireEvent.click(screen.getByTestId("listings-detail-hero"));
    const stage = await screen.findByTestId("listings-detail-lightbox-stage");
    const dialog = stage.closest('[role="dialog"]') as HTMLElement;
    await waitFor(
      () => {
        expect(dialog.contains(document.activeElement)).toBe(true);
      },
      { timeout: 2000 }
    );
    fireEvent.keyDown(document.activeElement as HTMLElement, {
      key: "ArrowRight",
    });
    expect(
      screen.getByTestId("listings-detail-lightbox-counter").textContent
    ).toBe("2 of 3");
  });
});
