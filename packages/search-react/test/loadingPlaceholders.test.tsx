/**
 * What stands in the results' place while they load.
 *
 * The placeholders have to be laid out by the SAME declarations the results
 * will be, or the page re-flows when the answer lands. jsdom lays nothing out,
 * so these compare the two nodes' styles, classes and cells rather than boxes.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import type { ComponentProps, ReactElement } from "react";
import {
  RESULTS_COLUMNS_CLASS,
  RESULTS_SKELETON_MAX,
  SearchPage,
  SearchResultsPane,
  resultSkeletonCss,
} from "../src/default/index.js";
import type { SearchParamsAdapter } from "../src/index.js";
import { searchResponse } from "./fixtures.js";
import { TestHarness, TestProviders, mockServer, useTestParams } from "./harness.js";

afterEach(cleanup);

type PaneProps = ComponentProps<typeof SearchResultsPane>;

function mount(props: PaneProps = {}, search = "type=listing"): void {
  render(
    <TestHarness
      server={mockServer({ "/query": { body: searchResponse() } })}
      initialSearch={search}
    >
      <SearchResultsPane {...props} />
    </TestHarness>
  );
}

const skeleton = (): HTMLElement => screen.getByTestId("search-results-skeleton");
const cells = (grid: HTMLElement): Element[] =>
  [...grid.children].filter((node) => node.tagName !== "STYLE");

describe("the placeholders stand in the results' own layout", () => {
  const LAYOUTS: Readonly<Record<string, PaneProps>> = {
    "the auto-fill grid": {},
    "a fixed column count": { columns: 2 },
    "a responsive column map": { columns: { phone: 1, tablet: 2 } },
    "the list": { layout: "list" },
    "the list, whatever the columns say": { layout: "list", columns: 3 },
  };
  for (const [name, props] of Object.entries(LAYOUTS)) {
    it(name, async () => {
      mount(props);
      const before = skeleton();
      const { style, layout, columns } = {
        style: before.getAttribute("style"),
        layout: before.dataset["layout"],
        columns: before.dataset["columns"],
      };
      const tracked = before.classList.contains(RESULTS_COLUMNS_CLASS);
      const grid = await screen.findByTestId("search-results-grid");
      expect(style).toContain("grid");
      expect(grid.getAttribute("style")).toBe(style);
      expect(grid.dataset["layout"]).toBe(layout);
      expect(grid.dataset["columns"]).toBe(columns);
      expect(grid.classList.contains(RESULTS_COLUMNS_CLASS)).toBe(tracked);
      expect(screen.queryByTestId("search-results-skeleton")).toBeNull();
    });
  }

  it("draws a page's worth when the page size is known, and never past the cap", () => {
    mount({}, "type=listing&limit=6");
    expect(cells(skeleton())).toHaveLength(6);
    cleanup();
    mount({}, "type=listing&limit=96");
    expect(cells(skeleton())).toHaveLength(RESULTS_SKELETON_MAX);
    cleanup();
    mount();
    expect(cells(skeleton())).toHaveLength(RESULTS_SKELETON_MAX);
  });

  it("holds the compact header's count line, so the feed does not drop when the number lands", async () => {
    mount({ header: "compact" });
    expect(screen.getByTestId("search-count-pending").getAttribute("aria-hidden")).toBe("true");
    await screen.findByTestId("search-count");
    expect(screen.queryByTestId("search-count-pending")).toBeNull();
  });
});

describe("renderCardSkeleton — the host's own placeholder", () => {
  it("fills the pane's cells and is told the arrangement", () => {
    const seen: string[] = [];
    mount(
      {
        layout: "list",
        renderCardSkeleton: (layout) => {
          seen.push(layout);
          return <div data-testid="host-skeleton" />;
        },
      },
      "type=listing&limit=3"
    );
    expect(within(skeleton()).getAllByTestId("host-skeleton")).toHaveLength(3);
    expect(screen.queryByTestId("search-card-skeleton")).toBeNull();
    expect(new Set(seen)).toEqual(new Set(["list"]));
  });

  it("reaches the pane through <SearchPage>", () => {
    function Page(): ReactElement {
      const adapter: SearchParamsAdapter = useTestParams("type=listing&limit=2");
      return (
        <SearchPage
          adapter={adapter}
          defaultType="listing"
          renderCardSkeleton={() => <div data-testid="host-skeleton" />}
        />
      );
    }
    render(
      <TestProviders server={mockServer({ "/query": { body: searchResponse() } })}>
        <Page />
      </TestProviders>
    );
    expect(screen.getAllByTestId("host-skeleton")).toHaveLength(2);
  });

  it("stays out of an arrangement the pane does not draw", () => {
    mount({
      renderResults: () => <div data-testid="own-layout" />,
      renderCardSkeleton: () => <div data-testid="host-skeleton" />,
    });
    expect(screen.queryByTestId("search-results-skeleton")).toBeNull();
    expect(screen.queryByTestId("host-skeleton")).toBeNull();
    expect(screen.getByTestId("search-loading").querySelector(".ant-skeleton")).not.toBeNull();
  });
});

describe("the loading region, to a screen reader", () => {
  it("is one busy status with a name, and nothing inside it can be read or focused", () => {
    mount({ renderCardSkeleton: () => <a href="/x">card</a> });
    const region = screen.getByTestId("search-loading");
    expect(region.getAttribute("role")).toBe("status");
    expect(region.getAttribute("aria-busy")).toBe("true");
    expect(region.getAttribute("aria-label")).toBeTruthy();
    expect(region.querySelector('[role="status"], [aria-busy]')).toBeNull();
    expect(skeleton().getAttribute("aria-hidden")).toBe("true");
    expect(skeleton().hasAttribute("inert")).toBe(true);
  });

  it("outlines the photo and the bars where forced colours drop their fill", () => {
    const css = resultSkeletonCss();
    const forced = css.slice(css.indexOf("@media (forced-colors:active)"));
    expect(forced).toContain("-bone,.stapel-search-skeleton-photo");
    expect(forced).toContain("border:1px solid CanvasText");
    expect(forced).toContain("clip-path:none");
  });

  it("moves only for a reader who has not asked for less motion", () => {
    const css = resultSkeletonCss();
    const gate = css.indexOf("@media (prefers-reduced-motion:no-preference){");
    expect(gate).toBeGreaterThan(-1);
    expect(css.indexOf("animation:")).toBeGreaterThan(gate);
  });
});

describe("a refetch over rows already on screen", () => {
  it("keeps the rows and draws no placeholder", async () => {
    let release: (() => void) | undefined;
    let calls = 0;
    const base = mockServer({ "/query": { body: searchResponse() } });
    const server = {
      ...base,
      fetch: (async (...args: Parameters<typeof base.fetch>) => {
        calls += 1;
        if (calls > 1) await new Promise<void>((resolve) => (release = resolve));
        return base.fetch(...args);
      }) as typeof base.fetch,
    };
    render(
      <TestHarness server={server}>
        <SearchResultsPane />
      </TestHarness>
    );
    await screen.findByTestId("search-results-grid");
    screen.getByTestId("search-next").click();
    await waitFor(() => {
      expect(calls).toBe(2);
    });
    expect(screen.getByTestId("search-results-grid")).toBeTruthy();
    expect(screen.queryByTestId("search-results-skeleton")).toBeNull();
    release?.();
  });
});
