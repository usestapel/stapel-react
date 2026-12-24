/**
 * THE GRID TILE: price first, no outline, and a photograph that carries the
 * shape.
 *
 * jsdom evaluates no `@container` and lays nothing out, so these tests read
 * the sheet's text and the DOM it applies to. "The price is on one line" and
 * "the ring is not under the photo" are browser facts.
 */
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { ListingCard, ListingSerpCard } from "../src/default/index.js";
import {
  CARD_PRICE_CLASS,
  CARD_QUERY_CLASS,
  CARD_TITLE_CLASS,
  LISTING_CARD_ROW_MIN,
  cardTargetCss,
} from "../src/default/ListingCard.js";
import { actionRowCss } from "../src/default/actionRow.js";
import { LOCATION_CLAMP_CLASS } from "../src/default/titleClamp.js";
import { TestProviders, mockServer } from "./harness.js";
import { CARD } from "./fixtures.js";

const TILE = "stapel-listing-card-tile";
const css = cardTargetCss();

/** The body of the first at-rule opening with `head` that mentions `needle`. */
function block(head: string, needle = ""): string {
  for (let from = css.indexOf(head); from !== -1; from = css.indexOf(head, from + 1)) {
    let depth = 0;
    for (let at = css.indexOf("{", from); at < css.length; at += 1) {
      if (css[at] === "{") depth += 1;
      if (css[at] === "}") depth -= 1;
      if (depth === 0) {
        const found = css.slice(from, at + 1);
        if (found.includes(needle)) return found;
        break;
      }
    }
  }
  return "";
}

const tile = block(`@container not (min-width:${String(LISTING_CARD_ROW_MIN)}px)`);

function size(name: string, className: string): number {
  const rule = new RegExp(
    `\\.${TILE} \\.${className}\\{font-size:var\\(--stapel-listing-card-${name},(\\d+)px\\)`
  ).exec(tile);
  return Number(rule?.[1]);
}

const providers = (node: ReactElement): ReactElement => (
  <TestProviders server={mockServer({
      "/listings/7/favorite/": { body: { favorited: true, listing_id: 7 } },
    })}>
    {node}
  </TestProviders>
);

describe("the tile's type", () => {
  it("sets the price over the title, and the title over the place and the specs", () => {
    const price = size("price-size", CARD_PRICE_CLASS);
    const title = size("title-size", CARD_TITLE_CLASS);
    const meta = size("meta-size", LOCATION_CLAMP_CLASS);
    expect(price).toBeGreaterThan(title);
    expect(title).toBeGreaterThan(meta);
    expect([price, title, meta]).toEqual([20, 15, 13]);
  });

  it("draws prices in figures of one width", () => {
    expect(tile).toContain("font-variant-numeric:tabular-nums");
  });

  it("is on the grid card only, not on the results row", () => {
    const { container } = render(
      providers(
        <>
          <ListingCard listing={CARD} href="/l/7" />
          <ListingSerpCard listing={CARD} href="/l/7" />
        </>
      )
    );
    const tiles = container.querySelectorAll(`.${TILE}`);
    expect([...tiles].map((one) => one.getAttribute("data-testid"))).toEqual(["listings-card"]);
    // The surface depends on the card's width, so the box that is asked for
    // the width has to be outside the surface.
    expect(tiles[0]?.closest(`.${CARD_QUERY_CLASS}`)).not.toBeNull();
  });
});

describe("the tile's surface", () => {
  it("has no outline, no fill and no shadow, hovered or not", () => {
    expect(tile).toContain(`.${TILE}.${TILE}{border:0;background:none;box-shadow:none;`);
    // It ties the hover rule on specificity, so it has to come after it.
    expect(css.indexOf(tile)).toBeGreaterThan(css.indexOf(":hover{box-shadow"));
  });

  it("rounds the photograph on all four corners, from the radius scale", () => {
    expect(tile).toContain(
      "border-radius:var(--stapel-listing-card-photo-radius,var(--stapel-radius-xl))"
    );
  });

  it("squares the photograph on a narrow card and keeps 4:3 on a wide one", () => {
    expect(tile).toContain("--listing-photo-ratio:var(--stapel-listing-card-photo-ratio,4 / 3)");
    expect(block("@container (max-width:239.98px)")).toContain(
      "--listing-photo-ratio:var(--stapel-listing-card-photo-ratio,1)"
    );
  });

  it("rings the whole tile on keyboard focus", () => {
    expect(tile).toContain(
      ":has(.stapel-listing-card-target:focus-visible){outline:2px solid var(--listing-card-focus)"
    );
  });
});

describe("the tile's movement", () => {
  it("grows the picture under a pointer that hovers, inside the slide", () => {
    const hover = block("@media (hover:hover)");
    expect(hover).toContain(
      `.${TILE}:hover .stapel-carousel-slide>*{transform:var(--listing-photo-zoom,none)}`
    );
    expect(tile).toContain("--listing-photo-zoom:scale(var(--stapel-listing-card-photo-zoom,1.04))");
  });

  it("stands still for a person who asked for less motion", () => {
    const still = block("@media (prefers-reduced-motion:reduce)", "--listing-photo-zoom");
    expect(still).toContain("--listing-photo-zoom:none");
    expect(still).toMatch(/\.stapel-carousel-slide>\*\{transition:none\}/);
    expect(still).toMatch(/\[data-pop\] svg,\.stapel-listing-card-skeleton\{animation:none\}/);
    // Equal specificity, so the later rule is the one that holds.
    expect(css.indexOf(still)).toBeGreaterThan(css.indexOf(tile));
  });
});

describe("the card inside its wrapper", () => {
  it("fills whatever height the wrapper is given", () => {
    expect(css).toMatch(
      new RegExp(`\\.${CARD_QUERY_CLASS}\\{[^}]*display:grid;grid-template-columns:minmax\\(0,1fr\\)`)
    );
  });
});

describe("the heart on the tile", () => {
  it("has a pop to play", () => {
    const name = /\[data-pop\] svg\{animation:([\w-]+)/.exec(tile)?.[1] ?? "";
    expect(name).not.toBe("");
    expect(css).toMatch(new RegExp(`@keyframes ${name}\\{[^}]*transform:scale\\(`));
  });

  it("pops when a press fills it, and not because the card was saved already", () => {
    render(providers(<ListingCard listing={CARD} href="/l/7" />));
    const heart = screen.getByTestId("listings-card-favorite");
    expect(heart.hasAttribute("data-pop")).toBe(false);
    fireEvent.click(heart);
    expect(screen.getByTestId("listings-card-favorite").hasAttribute("data-pop")).toBe(true);
  });

  it("does not pop on a card that arrives saved", () => {
    render(providers(<ListingCard listing={{ ...CARD, is_favorited: true }} href="/l/7" />));
    expect(screen.getByTestId("listings-card-favorite").hasAttribute("data-pop")).toBe(false);
  });

  it("is a 44px target on a phone", () => {
    render(providers(<ListingCard listing={CARD} href="/l/7" />));
    expect(screen.getByTestId("listings-card-favorite").className).toContain(
      "stapel-listing-card-action"
    );
    expect(actionRowCss()).toMatch(
      /@media \(max-width:767px\)\{(\.stapel-listing-card-action)+\{min-inline-size:44px;min-block-size:44px/
    );
  });
});
