/**
 * The trail on a narrow window and the catalogue's type scale. jsdom lays
 * nothing out, so this holds the semantics, the scroll calls and the rules as
 * written; the boxes are measured in `test/browser/crumbs.test.ts`.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { CatalogPage, CategoryBreadcrumbsBar } from "../src/default/index.js";
import { TestProviders, mockServer, rowRoutes } from "./harness.js";
import { FEATURES, FULL_PAGE, USLUGI_CURRENT, USLUGI_ROWS } from "./fixtures.js";

const SERVER = {
  "/categories/carousel/": { body: FULL_PAGE.results.slice(0, 2) },
  "/features/": { body: FEATURES },
  "/categories/": { body: FULL_PAGE },
  ...rowRoutes(USLUGI_ROWS),
};

/** The text of every hoisted or in-place style element. */
const sheets = (): string =>
  [...document.querySelectorAll("style")].map((s) => s.textContent ?? "").join("\n");

const scrollIntoView = vi.fn();
const original = {
  scrollWidth: Object.getOwnPropertyDescriptor(Element.prototype, "scrollWidth"),
  scrollIntoView: Element.prototype.scrollIntoView,
};
beforeAll(() => {
  Object.defineProperty(Element.prototype, "scrollWidth", { configurable: true, get: () => 900 });
  Element.prototype.scrollIntoView = scrollIntoView;
});
afterAll(() => {
  if (original.scrollWidth) Object.defineProperty(Element.prototype, "scrollWidth", original.scrollWidth);
  Element.prototype.scrollIntoView = original.scrollIntoView;
});
afterEach(cleanup);

async function trail(): Promise<HTMLElement> {
  render(
    <TestProviders server={mockServer(SERVER)}>
      <CategoryBreadcrumbsBar categoryId={USLUGI_CURRENT.id} />
    </TestProviders>
  );
  return waitFor(() => screen.getByTestId("categories-breadcrumbs"));
}

describe("<CategoryBreadcrumbsBar> as one line", () => {
  it("is a named nav over an ordered list, with the last crumb current", async () => {
    const nav = await trail();
    expect(nav.tagName).toBe("NAV");
    expect(nav.getAttribute("aria-label")).toBe("You are here");
    const items = nav.querySelectorAll("ol > li:not([aria-hidden])");
    const current = nav.querySelectorAll('[aria-current="page"]');
    expect(current).toHaveLength(1);
    expect(items[items.length - 1]?.contains(current[0] ?? null)).toBe(true);
  });

  it("opens scrolled to its end", async () => {
    const nav = await trail();
    expect(nav.querySelector("ol")?.scrollLeft).toBe(900);
  });

  it("scrolls a focused crumb into view", async () => {
    const nav = await trail();
    scrollIntoView.mockClear();
    fireEvent.focus(nav.querySelector("a") as HTMLElement);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest", inline: "nearest" });
  });

  it("holds one line in the trail's own type while it loads", () => {
    const never = () => new Promise<Response>(() => undefined);
    render(
      <TestProviders server={{ ...mockServer(SERVER), fetch: never as typeof fetch }}>
        <CategoryBreadcrumbsBar categoryId={USLUGI_CURRENT.id} />
      </TestProviders>
    );
    const hold = screen.getByTestId("categories-breadcrumbs-loading").closest<HTMLElement>(
      ".stapel-categories-crumbs-hold"
    );
    expect(hold?.style.fontSize).not.toBe("");
    expect(hold?.style.lineHeight).not.toBe("");
  });

  it("states its narrow rules through custom properties", async () => {
    await trail();
    const css = sheets();
    expect(css).toContain("@media (max-width:767px)");
    expect(css).toContain("overscroll-behavior-x:contain");
    // The row is one text line unless a host says otherwise, and the fade has
    // an opaque stop without the token sheet.
    expect(css).toContain("var(--stapel-categories-crumbs-row,1lh)");
    expect(css).toContain("var(--stapel-text,CanvasText)");
    for (const name of ["tap", "row", "gap", "fade"]) {
      expect(css).toContain(`var(--stapel-categories-crumbs-${name},`);
    }
  });
});

describe("the catalogue's three type steps", () => {
  it("sizes title, group heading and item by custom property, keeping the levels", async () => {
    render(
      <TestProviders server={mockServer(SERVER)}>
        <CatalogPage />
      </TestProviders>
    );
    await waitFor(() => screen.getByTestId("categories-tree-list"));
    const page = screen.getByTestId("categories-catalog-page");
    expect(page.querySelector("h3")?.classList).toContain("stapel-categories-page-title");
    expect(page.querySelector("h5")?.classList).toContain("stapel-categories-group-heading");
    const css = sheets();
    for (const name of ["title", "group", "item"]) {
      expect(css).toContain(`var(--stapel-categories-${name}-size,`);
    }
    // Scoped: a strip or a pane mounted elsewhere keeps its own size.
    expect(css).toContain(".stapel-categories-catalog .stapel-categories-group-heading{");
  });
});
