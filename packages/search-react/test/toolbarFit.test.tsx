/**
 * A toolbar row without room for the view switch's names takes its glyphs
 * before it takes a second line. jsdom lays nothing out, so the widths are
 * handed to it; the decision over them is what is under test.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { Button } from "antd";
import type { ReactElement } from "react";
import { SearchPage } from "../src/default/index.js";
import { fitToolbar } from "../src/default/toolbarFit.js";
import { searchResponse } from "./fixtures.js";
import {
  DESKTOP_WIDTH,
  TestProviders,
  mockServer,
  setViewport,
  useTestParams,
} from "./harness.js";

const NAMED = 230;
const GLYPHS = 88;
/** Everything on the row but the switch. */
const REST = 551;

describe("fitToolbar", () => {
  const named = { switchWidth: NAMED, compact: false, need: REST + NAMED };
  const glyphs = { switchWidth: GLYPHS, compact: true, need: REST + GLYPHS };

  it("keeps the names while the row holds them, to the sub-pixel", () => {
    expect(fitToolbar({ ...named, available: 781 }, null).compact).toBe(false);
    expect(fitToolbar({ ...named, available: 780.6 }, null).compact).toBe(false);
  });

  it("takes the glyphs when it does not, and remembers the named width", () => {
    expect(fitToolbar({ ...named, available: 704 }, null)).toEqual({
      compact: true,
      namedWidth: NAMED,
    });
  });

  it("judges the named row while drawing glyphs, so the answer holds", () => {
    expect(fitToolbar({ ...glyphs, available: 704 }, NAMED).compact).toBe(true);
    expect(fitToolbar({ ...glyphs, available: 800 }, NAMED).compact).toBe(false);
  });

  it("leaves a glyph switch it never saw named to whoever asked for it", () => {
    expect(fitToolbar({ ...glyphs, available: 704 }, null).compact).toBe(false);
  });

  it("does not read a zero width as a measurement", () => {
    expect(fitToolbar({ ...named, available: 0 }, NAMED).compact).toBe(false);
    expect(fitToolbar({ ...glyphs, available: 0 }, NAMED).compact).toBe(true);
  });
});

describe("the results toolbar", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    setViewport(DESKTOP_WIDTH);
  });

  function widths(available: number): void {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      function (this: HTMLElement): DOMRect {
        const form = (node: Element | null): number =>
          node?.getAttribute("data-view-switch") === "compact" ? GLYPHS : NAMED;
        let width = 0;
        if (this.hasAttribute("data-view-switch")) width = form(this);
        else if (this.dataset["testid"] === "search-results-toolbar") {
          width =
            this.style.width === "max-content"
              ? REST + form(this.querySelector("[data-view-switch]"))
              : available;
        }
        return { width } as DOMRect;
      }
    );
  }

  function Page(): ReactElement {
    return (
      <SearchPage
        adapter={useTestParams("type=listing")}
        defaultType="listing"
        resultsAction={<Button type="link">Notify me</Button>}
      />
    );
  }

  async function switchForm(available: number): Promise<string | undefined> {
    widths(available);
    setViewport(1280);
    render(
      <TestProviders server={mockServer({ "/query": { body: searchResponse() } })}>
        <Page />
      </TestProviders>
    );
    await waitFor(() => {
      expect(screen.getByTestId("search-count")).toBeTruthy();
    });
    const row = screen.getByTestId("search-results-toolbar");
    expect(row.style.width).toBe("");
    return screen.getByTestId("search-view-switch").dataset["viewSwitch"];
  }

  it("draws the glyphs where the names would take a second line", async () => {
    expect(await switchForm(704)).toBe("compact");
    // The names are still what a screen reader hears.
    expect(screen.getAllByRole("img", { name: /list|grid/i }).length).toBe(2);
  });

  it("draws the names where they fit", async () => {
    expect(await switchForm(820)).toBe("named");
  });
});
