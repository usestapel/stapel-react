/**
 * The loading grid is the grid. What is compared is the DOM and the styles the
 * two share: jsdom has no layout, so equal boxes are a browser fact.
 */
import { describe, expect, it } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import {
  FavoritesPane,
  ListingBoardPane,
  ListingCardSkeleton,
} from "../src/default/index.js";
import { ListingGridSkeleton } from "../src/default/ListingCardSkeleton.js";
import { TestProviders, mockServer } from "./harness.js";
import { PAGE } from "./fixtures.js";

const board = (
  <TestProviders server={mockServer({ "/listings/": { body: PAGE } })}>
    <ListingBoardPane hrefFor={(id) => `/l/${String(id)}`} />
  </TestProviders>
);

/** Every class of ours from the size container down to `selector`. */
function path(root: Element | null, selector: string): string[] {
  const out: string[] = [];
  for (let at = root?.querySelector(selector) ?? null; at !== null && at !== root; at = at.parentElement) {
    out.push([...at.classList].filter((one) => /^stapel-listing-card-(?!hover|skel)|^ant-card/.test(one)).sort().join(" "));
  }
  return out;
}

describe("the board while its first page loads", () => {
  it("draws the cards' own columns and photo box, then the cards", async () => {
    render(board);
    const loading = screen.getByTestId("listings-board-loading");
    const columns = loading.style.gridTemplateColumns;
    const gap = loading.style.gap;
    const ghost = screen.getAllByTestId("listings-card-skeleton")[0] ?? null;
    const box = ghost?.querySelector<HTMLElement>(".stapel-listing-card-media");
    const ratio = box?.getAttribute("style") ?? "";
    const shape = path(ghost, ".stapel-listing-card-media");

    const grid = await screen.findByTestId("listings-board-grid");
    expect(columns).toContain("repeat(auto-fill");
    expect(grid.style.gridTemplateColumns).toBe(columns);
    expect(grid.style.gap).toBe(gap);

    const card = screen.getAllByTestId("listings-card")[0]?.parentElement ?? null;
    expect(path(card, ".stapel-listing-card-media")).toEqual(shape);
    expect(ratio).toContain("var(--listing-photo-ratio,4 / 3)");
    expect(card?.querySelector("[data-stapel-carousel]")?.getAttribute("style")).toContain(
      "--skin-carousel-ratio: var(--listing-photo-ratio,4 / 3)"
    );
    await waitFor(() => expect(screen.queryByTestId("listings-card-skeleton")).toBeNull());
  });

  it("is one busy status, and its cards say nothing", () => {
    render(board);
    const status = screen.getByRole("status");
    expect(status.getAttribute("aria-busy")).toBe("true");
    expect(status.getAttribute("aria-label")).toBeTruthy();
    expect(status.getAttribute("data-stapel-load-state")).toBe("loading");
    const ghosts = screen.getAllByTestId("listings-card-skeleton");
    expect(ghosts.length).toBeGreaterThan(6);
    for (const ghost of ghosts) {
      expect(ghost.getAttribute("aria-hidden")).toBe("true");
      expect(ghost.querySelector("a,button,[tabindex]")).toBeNull();
    }
    expect(screen.queryAllByRole("img")).toHaveLength(0);
  });
});

describe("the board's page size", () => {
  it("is how many cards it draws while it loads", () => {
    render(
      <TestProviders server={mockServer({ "/listings/": { body: PAGE } })}>
        <ListingBoardPane limit={3} hrefFor={(id) => `/l/${String(id)}`} />
      </TestProviders>
    );
    expect(screen.getAllByTestId("listings-card-skeleton")).toHaveLength(3);
  });
});

describe("the favourites while they load", () => {
  it("draws one row of card placeholders when it cannot know how many are coming", () => {
    render(
      <TestProviders server={mockServer({ "/favorites/": { body: PAGE } })}>
        <FavoritesPane />
      </TestProviders>
    );
    const loading = screen.getByTestId("listings-favorites-loading");
    expect(loading.getAttribute("aria-busy")).toBe("true");
    expect(loading.querySelectorAll('[data-testid="listings-card-skeleton"]')).toHaveLength(4);
  });
});

describe("in forced colours", () => {
  it("outlines the placeholders, which lose their fill", () => {
    const { container } = render(<ListingCardSkeleton />);
    expect(container.ownerDocument.head.textContent).toMatch(
      /@media \(forced-colors:active\)\{[^}]*outline:1px solid CanvasText/
    );
  });
});

describe("<ListingGridSkeleton>", () => {
  it("draws no more cards than the page will hold", () => {
    render(<ListingGridSkeleton label="Loading" count={4} />);
    expect(screen.getAllByTestId("listings-card-skeleton")).toHaveLength(4);
  });

  it("stops at a screenful of a long page", () => {
    render(<ListingGridSkeleton label="Loading" count={100} />);
    expect(screen.getAllByTestId("listings-card-skeleton")).toHaveLength(20);
  });
});

describe("<ListingCardSkeleton>", () => {
  it("holds a price, a title and a place at the card's own type", () => {
    const { container } = render(<ListingCardSkeleton />);
    const bones = [...container.querySelectorAll(".stapel-listing-card-bone")];
    expect(bones.map((bone) => [...bone.classList].find((one) => /price|title|line-clamp/.test(one)))).toEqual([
      "stapel-listing-card-price",
      "stapel-listing-card-title",
      "stapel-listing-line-clamp",
    ]);
  });
});
