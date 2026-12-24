/**
 * The skin does not compete in the page's stacking order: a root that layers
 * its own parts is a stacking context at level 0, so a host overlay with any
 * positive `z-index` stays over it. A level of 0 (`auto`) is not enough for the
 * host: positioned blocks later in the document paint over it. jsdom
 * paints nothing; "the host's bar takes the press" is a browser fact.
 */
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CARD_QUERY_CLASS,
  cardTargetCss,
} from "../src/default/ListingCard.js";
import {
  RELATED_ARROW_CLASS,
  RELATED_FRAME_CLASS,
  relatedStripCss,
} from "../src/default/ListingRelated.js";
import {
  LISTINGS_GALLERY_CLASS,
  LISTINGS_GALLERY_FRAME_CLASS,
  detailGalleryCss,
} from "../src/default/detailGallery.js";
import { ListingComposerPage, MyListingsPane } from "../src/default/index.js";
import { render, screen, waitFor } from "@testing-library/react";
import { TestProviders, mockServer } from "./harness.js";
import { COUNTERS, MY_PAGE } from "./fixtures.js";

/** Every declaration block whose selector list names `selector` exactly. */
function declarations(css: string, selector: string): string {
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter((rule) => (rule[1] ?? "").split(",").some((one) => one.trim() === selector))
    .map((rule) => rule[2])
    .join(";");
}

describe("stacking", () => {
  it("isolates the card, which layers the heart and the photo counter", () => {
    expect(declarations(cardTargetCss(), `.${CARD_QUERY_CLASS}`)).toContain("isolation:isolate");
  });

  it("isolates the rail, which layers its arrows", () => {
    expect(declarations(relatedStripCss(), `.${RELATED_FRAME_CLASS}`)).toContain("isolation:isolate");
  });

  it("takes a hidden arrow off the rail, though the arrow's class sets a display", () => {
    expect(declarations(relatedStripCss(), `.${RELATED_ARROW_CLASS}[hidden]`)).toContain(
      "display:none"
    );
  });

  it("isolates the listing page's gallery, which layers its counter and actions", () => {
    const css = detailGalleryCss().replace(/\/\*[\s\S]*?\*\//g, "");
    for (const selector of [`.${LISTINGS_GALLERY_CLASS}`, `.${LISTINGS_GALLERY_FRAME_CLASS}`]) {
      expect(declarations(css, selector)).toMatch(/isolation:\s*isolate/);
    }
  });

  it("isolates the composer, where antd layers checkbox and input-group internals", () => {
    render(
      <TestProviders server={mockServer({})}>
        <ListingComposerPage features={[]} />
      </TestProviders>
    );
    expect(screen.getByTestId("listings-composer").style.isolation).toBe("isolate");
  });

  it("isolates the seller's list, where antd layers the tab strip and the spinner", async () => {
    render(
      <TestProviders
        server={mockServer({
          "/listings/my/counters/": { body: COUNTERS },
          "/listings/my/listings/": { body: MY_PAGE },
        })}
      >
        <MyListingsPane />
      </TestProviders>
    );
    const pane = await waitFor(() => screen.getByTestId("listings-mine"));
    expect(pane.style.isolation).toBe("isolate");
  });

  it("has these stacking roots and no other", () => {
    // What a host's `z-index: 1` is measured against: every place the skin
    // opens a stacking context of its own, all of them at page level 0.
    const dir = `${process.cwd()}/src/default`;
    const roots = readdirSync(dir).flatMap((file) => {
      const code = readFileSync(`${dir}/${file}`, "utf8").replace(
        /\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm,
        ""
      );
      return [...code.matchAll(/isolation:\s*"?isolate/g)].map(() => file);
    });
    expect(roots.sort()).toEqual([
      "ListingCard.tsx",
      "ListingComposerPage.tsx",
      "ListingRelated.tsx",
      "MyListingsPane.tsx",
      "detailGallery.ts",
    ]);
  });

  it("layers nothing that has not been looked at", () => {
    // A new z-index needs an isolating root (above) or is a page-level overlay
    // (the condensed bar, fixed over the page it condenses).
    const dir = `${process.cwd()}/src/default`;
    const layered = readdirSync(dir)
      .flatMap((file) => {
        const code = readFileSync(`${dir}/${file}`, "utf8").replace(
          /\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm,
          ""
        );
        return [...code.matchAll(/(?:z-index|zIndex):\s*(\d+)/g)].map(
          (found) => `${file} ${String(found[1])}`
        );
      });
    expect(layered.sort()).toEqual([
      "ListingRelated.tsx 1",
      "actionRow.ts 2",
      "cardGallery.ts 1",
      "condensedBar.ts 20",
      "detailGallery.ts 1",
    ]);
  });
});
