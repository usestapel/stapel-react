/**
 * The skin does not compete in the page's stacking order: a root that layers
 * its own parts is a stacking context, so a host's bar stays over it. jsdom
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
