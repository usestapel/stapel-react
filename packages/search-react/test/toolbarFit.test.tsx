/**
 * What a results toolbar gives up to take fewer lines: first the sort caption,
 * then the view names, and neither unless the row gets lower. jsdom lays
 * nothing out, so the sizes are handed to it; the decision over them is what
 * is under test.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { Button } from "antd";
import type { ReactElement } from "react";
import { SEARCH_BUILTIN_VIEWS, SearchPage } from "../src/default/index.js";
import type { SearchView } from "../src/default/index.js";
import { chooseLevel } from "../src/default/toolbarFit.js";
import { searchResponse } from "./fixtures.js";
import {
  DESKTOP_WIDTH,
  TestProviders,
  mockServer,
  setViewport,
  useTestParams,
} from "./harness.js";

const CAPTION = 80;
/** Everything on the row but the switch and the caption. */
const REST = 400;

describe("chooseLevel", () => {
  const heights = (full: number, bare: number, glyphs: number | null) =>
    chooseLevel({ line: 40, full, bare, glyphs });

  it("gives up nothing on one line, to the sub-pixel", () => {
    expect(heights(40.4, 40, 40)).toBe(0);
  });

  it("gives up the caption before the names", () => {
    expect(heights(68, 40, 40)).toBe(1);
  });

  it("tries the glyphs once, to learn their width", () => {
    expect(heights(68, 68, null)).toBe(2);
    expect(heights(68, 40, null)).toBe(1);
  });

  it("takes a step that turns three lines into two", () => {
    expect(heights(112, 112, 68)).toBe(2);
    expect(heights(112, 68, 68)).toBe(1);
  });

  it("keeps the words where the row stands as high without them", () => {
    expect(heights(68, 68, 68)).toBe(0);
    expect(heights(112, 112, 112)).toBe(0);
  });
});

describe("the results toolbar", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    setViewport(DESKTOP_WIDTH);
  });

  /** The names drawn or announced, in order. */
  function names(view: Element): string[] {
    return [...view.querySelectorAll("label")].map(
      (option) =>
        option.querySelector("[aria-label]")?.getAttribute("aria-label") ??
        option.textContent ??
        ""
    );
  }

  /** A named option is as wide as its word, a glyph 30. */
  function viewWidth(view: Element): number {
    const drawn = names(view);
    return view.getAttribute("data-view-switch") === "compact"
      ? 30 * drawn.length
      : 10 * drawn.join("").length;
  }

  /** A row holds `available` on one line and `SECOND` more on a second. */
  const SECOND = 110;

  function widths(available: number): void {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      function (this: HTMLElement): DOMRect {
        let width = 0;
        let height = 0;
        if (this.hasAttribute("data-view-switch")) width = viewWidth(this);
        else if (this.dataset["testid"] === "search-results-toolbar") {
          const view = this.querySelector<HTMLElement>("[data-view-switch]");
          const caption = this.querySelector<HTMLElement>("[data-sort-caption]");
          const need =
            REST +
            (view === null ? 0 : parseFloat(view.style.width) || viewWidth(view)) +
            (caption === null || caption.style.display === "none" ? 0 : CAPTION);
          width = available;
          const oneLine = this.style.width === "max-content" || need <= available;
          height = oneLine ? 40 : need <= available + SECOND ? 68 : 112;
        }
        return { width, height } as DOMRect;
      }
    );
  }

  const server = mockServer({ "/query": { body: searchResponse() } });

  function Page(props: { views?: readonly SearchView[] }): ReactElement {
    return (
      <SearchPage
        adapter={useTestParams("type=listing")}
        defaultType="listing"
        resultsAction={<Button type="link">Notify me</Button>}
        {...(props.views !== undefined ? { views: props.views } : {})}
      />
    );
  }

  function tree(locale: string, views?: readonly SearchView[]): ReactElement {
    return (
      <TestProviders server={server} locale={locale}>
        <Page {...(views !== undefined ? { views } : {})} />
      </TestProviders>
    );
  }

  async function mount(
    available: number,
    locale = "en",
    views?: readonly SearchView[]
  ): Promise<ReturnType<typeof render>> {
    widths(available);
    setViewport(1280);
    const result = render(tree(locale, views));
    await waitFor(() => {
      expect(screen.getByTestId("search-count")).toBeTruthy();
    });
    expect(screen.getByTestId("search-results-toolbar").style.width).toBe("");
    return result;
  }

  const form = (): string | undefined =>
    screen.getByTestId("search-view-switch").dataset["viewSwitch"];
  const captionShown = (): boolean =>
    document.querySelector<HTMLElement>("[data-sort-caption]")?.style.display !== "none";

  // en names: "List" + "Grid" = 80 named, 60 as glyphs.
  it("draws everything where it fits", async () => {
    await mount(REST + CAPTION + 80);
    expect([form(), captionShown()]).toEqual(["named", true]);
  });

  it("gives up the sort caption first and keeps the names", async () => {
    await mount(REST + 80);
    expect([form(), captionShown()]).toEqual(["named", false]);
    expect(screen.getByRole("combobox", { name: "Sort" })).toBeTruthy();
  });

  it("draws glyphs, named to a screen reader, where that keeps the line", async () => {
    await mount(REST + 60);
    expect([form(), captionShown()]).toEqual(["compact", false]);
    const options = screen.getAllByTestId("search-view-option-icon");
    expect(options.map((option) => option.getAttribute("aria-label"))).toEqual(["List", "Grid"]);
  });

  it("draws glyphs where they turn three lines into two", async () => {
    await mount(REST - 40);
    expect([form(), captionShown()]).toEqual(["compact", false]);
  });

  it("keeps names and caption where giving them up saves no line", async () => {
    await mount(REST + 50);
    expect([form(), captionShown()]).toEqual(["named", true]);
  });

  it("measures again when the language changes", async () => {
    // ru: 140 named; en: 80.
    const page = await mount(REST + 80, "ru");
    expect(form()).toBe("compact");
    page.rerender(tree("en"));
    await waitFor(() => {
      expect(form()).toBe("named");
    });
  });

  it("measures again when the set of views changes", async () => {
    const [list] = SEARCH_BUILTIN_VIEWS;
    if (list === undefined) throw new Error("no built-in view");
    const extra = { ...list, id: "rows" };
    // Three views: 120 named, 90 as glyphs; two: 80 named.
    const page = await mount(REST + 90, "en", [...SEARCH_BUILTIN_VIEWS, extra]);
    expect(form()).toBe("compact");
    page.rerender(tree("en", SEARCH_BUILTIN_VIEWS));
    await waitFor(() => {
      expect(form()).toBe("named");
    });
  });
});
