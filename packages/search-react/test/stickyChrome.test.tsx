/**
 * THE TWO COLUMNS CAN BOTH BE TOLD WHERE THE PAGE'S CHROME ENDS.
 *
 * Every deployment with a fixed header has the same two problems with this page
 * and neither of them could be stated:
 *
 *  1. the filter rail is `position: sticky; top: 0` written INLINE, and an
 *     inline declaration is beaten by nothing but `!important` — so the first
 *     56-64px of the rail (its heading and its first control) sat behind the
 *     header, and the fleet's storefront carried the one `!important` in its
 *     repo aimed at a pair's own geometry to move it;
 *  2. the results TOOLBAR had no element of its own — no class, no
 *     `data-testid` — and in the compact header it was one child of a ~112px
 *     vertical stack. Pinning it cost a `:has()` on the heading beside it, a
 *     `display: contents` to drop the stack's box, and this pair's own rail
 *     breakpoint restated in a media query: three rules aimed at a shape the
 *     pane could change under them at any release.
 *
 * `railTop` and `stickyToolbar` are those two sentences, said by the component
 * that owns the geometry.
 *
 * jsdom lays NOTHING out — every `getBoundingClientRect` is a zero box — so a
 * test here that compared two rects would compare `0,0,0,0` with `0,0,0,0` and
 * pass on a page that overlapped everywhere. What is asserted instead is what
 * the pane DECLARES: the inline styles it writes and the boxes it writes them
 * on, which is where both defects lived.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import {
  RAIL_CLASS,
  RESULTS_TOOLBAR_CLASS,
  RESULTS_TOOLBAR_STICKY_CLASS,
  RESULTS_TOOLBAR_STYLE_HREF,
  RESULTS_TOOLBAR_TOP_VAR,
  SearchPage,
  railStyle,
  toolbarRowMinHeight,
  toolbarStickyCss,
} from "../src/default/index.js";
import type { SearchToolbarPin } from "../src/default/index.js";
import type { SearchParamsAdapter } from "../src/index.js";
import { searchResponse } from "./fixtures.js";
import {
  DESKTOP_WIDTH,
  PHONE_WIDTH,
  TestProviders,
  mockServer,
  setViewport,
  useTestParams,
} from "./harness.js";

/** The width this page draws the rail at, and the one it draws the sheet at. */
const RAIL_WIDTH = 1024;

afterEach(() => {
  cleanup();
  setViewport(DESKTOP_WIDTH);
});

function server(count: number | null = 25) {
  return mockServer({
    "/query": {
      body: searchResponse({
        count,
        ...(count === null ? { exact_total: false } : {}),
        facets: { brand: { bosch: 12 } },
      }),
    },
  });
}

function Page(props: {
  readonly railTop?: number | string;
  readonly stickyToolbar?: SearchToolbarPin;
  readonly toolbarSticky?: boolean;
}): ReactElement {
  const adapter: SearchParamsAdapter = useTestParams("type=listing");
  return (
    <SearchPage
      adapter={adapter}
      defaultType="listing"
      railFrom={RAIL_WIDTH}
      {...(props.railTop !== undefined ? { railTop: props.railTop } : {})}
      {...(props.stickyToolbar !== undefined
        ? { stickyToolbar: props.stickyToolbar }
        : {})}
      {...(props.toolbarSticky !== undefined
        ? { toolbarSticky: props.toolbarSticky }
        : {})}
    />
  );
}

/**
 * The default pin's hoisted sheet, wherever React put it.
 *
 * `data-href`, not `href`: React 19 renames both attributes when it hoists a
 * `<style href precedence>` into the document.
 */
function toolbarSheet(): HTMLStyleElement | null {
  return document.querySelector<HTMLStyleElement>(
    `style[data-href="${RESULTS_TOOLBAR_STYLE_HREF}"]`
  );
}

async function mount(
  width: number,
  props: Parameters<typeof Page>[0] = {},
  count: number | null = 25
): Promise<void> {
  setViewport(width);
  render(
    <TestProviders server={server(count)}>
      <Page {...props} />
    </TestProviders>
  );
  // The RESULTS, not just the toolbar: the count arrives with the answer, and
  // half of what this suite asserts is about the frame the count landed in.
  await waitFor(() => {
    expect(screen.getByTestId("search-results")).toBeTruthy();
  });
}

/** The rail element, by the pair's own published class. */
function rail(): HTMLElement {
  const node = document.querySelector<HTMLElement>(`.${RAIL_CLASS}`);
  expect(node, "the rail is not on this page").not.toBeNull();
  return node as HTMLElement;
}

describe("<SearchPage railTop> — the rail starts below the host's chrome", () => {
  it("starts at the top of the window when nothing says otherwise", async () => {
    await mount(RAIL_WIDTH);
    expect(rail().style.top).toBe("0px");
    expect(rail().style.maxHeight).toBe("100dvh");
  });

  it("takes a number as pixels, and moves the height cap with it", async () => {
    await mount(RAIL_WIDTH, { railTop: 64 });
    expect(rail().style.top).toBe("64px");
    /* The cap moves TOGETHER with the offset, and that is the load-bearing
       half: a rail pushed 64px down the window whose cap is still `100dvh`
       ends 64px past the foot of the screen, so its last control is
       unreachable — the internal scroll has scrolled past the window. */
    expect(rail().style.maxHeight).toBe("calc(100dvh - 64px)");
  });

  it("takes a custom property as written, so the height is never restated", async () => {
    // The point of the string arm: `<PublicShell>` publishes its header height
    // as `--stapel-header-height`, and a host that can pass it here types the
    // number in neither place.
    await mount(RAIL_WIDTH, { railTop: "var(--stapel-header-height)" });
    expect(rail().style.top).toBe("var(--stapel-header-height)");
    expect(rail().style.maxHeight).toBe(
      "calc(100dvh - var(--stapel-header-height))"
    );
  });

  it("keeps everything else about the rail exactly as it was", () => {
    // `railStyle` is a copy of the one rail declaration with two properties
    // moved: a sticky rail that lost `alignSelf: flex-start` has nothing to
    // stick to, and one that lost its scrollbar gutter jumps when it appears.
    const moved = railStyle(64);
    const base = railStyle(undefined);
    for (const [key, value] of Object.entries(base)) {
      if (key === "top" || key === "maxHeight") continue;
      expect(moved[key as keyof typeof moved]).toBe(value);
    }
    expect(railStyle("4rem").maxHeight).toBe("calc(100dvh - 4rem)");
  });
});

describe("the results toolbar has an element of its own", () => {
  it("draws it in the WIDE shape, as a direct child of the results column", async () => {
    await mount(RAIL_WIDTH);
    const toolbar = screen.getByTestId("search-results-toolbar");
    expect(toolbar.classList.contains(RESULTS_TOOLBAR_CLASS)).toBe(true);
    /* The column is what a sticky box travels in, and it has to be as tall as
       the feed: the toolbar's own parent holds the results themselves. */
    const column = toolbar.parentElement;
    expect(column).not.toBeNull();
    expect(column?.contains(screen.getByTestId("search-results"))).toBe(true);
    // …and the heading is NOT in it (D452): what pins is the controls' line.
    expect(toolbar.contains(screen.getByTestId("search-results-heading"))).toBe(
      false
    );
  });

  it("draws it in the COMPACT shape, in a stack with no box of its own", async () => {
    await mount(PHONE_WIDTH);
    const toolbar = screen.getByTestId("search-results-toolbar");
    expect(toolbar.classList.contains(RESULTS_TOOLBAR_CLASS)).toBe(true);
    const stack = screen.getByTestId("search-results-header-compact");
    expect(toolbar.parentElement).toBe(stack);
    /* `display: contents` is the whole trick: the stack generates no box, so
       its three rows are items of the results COLUMN. Without it a sticky
       toolbar can travel ~112px and no further, which on a 390px screen is
       four cards. */
    expect(getComputedStyle(stack).display).toBe("contents");
    expect(stack.parentElement?.contains(screen.getByTestId("search-results"))).toBe(
      true
    );
    // And in this shape the heading is NOT in the row: what pins is one line
    // the height of one phone control, not a slab of chrome.
    expect(toolbar.contains(screen.getByTestId("search-results-heading"))).toBe(
      false
    );
  });
});

describe("<SearchPage stickyToolbar> — the row pins where it stands", () => {
  it("pins the wide shape's row at the offset it was given", async () => {
    await mount(RAIL_WIDTH, {
      stickyToolbar: { top: "var(--stapel-header-height)" },
    });
    const toolbar = screen.getByTestId("search-results-toolbar");
    expect(toolbar.style.position).toBe("sticky");
    expect(toolbar.style.top).toBe("var(--stapel-header-height)");
    // Opaque, or the cards scroll THROUGH the bar — the theme's own surface
    // role, so it follows the brand and the dark side.
    expect(toolbar.style.background).toBe("var(--stapel-surface)");
  });

  it("pins the compact shape's row too, at the same offset", async () => {
    await mount(PHONE_WIDTH, { stickyToolbar: { top: 56 } });
    const toolbar = screen.getByTestId("search-results-toolbar");
    expect(toolbar.style.position).toBe("sticky");
    expect(toolbar.style.top).toBe("56px");
  });

  it("defaults the offset to the top of the window", async () => {
    await mount(RAIL_WIDTH, { stickyToolbar: {} });
    expect(screen.getByTestId("search-results-toolbar").style.top).toBe("0px");
  });

  it("writes no INLINE pin when nobody asked — the default one is a rule", async () => {
    /* The two mechanisms are deliberately different shapes: `stickyToolbar` is
       the host's instruction and is written inline, the default pin is a
       media-gated rule (see the `toolbarSticky` suite below). Nothing inline
       means the D452 sweep below still reads exactly one explicitly pinned
       element per page. */
    await mount(RAIL_WIDTH);
    expect(screen.getByTestId("search-results-toolbar").style.position).toBe("");
  });

  it("costs the column NOTHING in flow", async () => {
    /* A pinned bar that grows padding to breathe over the cards has to give
       the same room back as negative margin, and which spacing that is belongs
       to the host. A row that occupies exactly the box it already occupied
       cannot shift anything, so the pin writes no padding and no margin. */
    await mount(RAIL_WIDTH, { stickyToolbar: { top: 64 } });
    const style = screen.getByTestId("search-results-toolbar").style;
    expect(style.padding).toBe("");
    expect(style.paddingBlock).toBe("");
    expect(style.margin).toBe("");
    expect(style.marginBlock).toBe("");
  });
});

/**
 * D452 — WHAT PINS IS ONE ROW OF CONTROLS, AND THE HEADING HAS THE COLUMN.
 *
 * Measured on the stand at 1440 and 1280: the pinned block on `/s` was
 * **100px** and **150px**. Both numbers are one `<h1>` wrapped to two lines —
 * the heading was the leading flex item of the block that pins, the `nowrap`
 * controls row beside it took what it needed, and the heading was left a
 * **415px** sub-column of a 1200px measure. The host's own sentence goes in
 * that heading ("Buy a Samsung Galaxy S23 in Kazan"), so its length is not
 * something this pair gets to bound.
 *
 * jsdom lays nothing out, so none of that can be re-measured here. What CAN be
 * asserted is the shape that made it possible, and all three facts below are
 * the ones the shipped tree failed:
 *
 *  1. exactly one element in the results column is pinned, and it is the
 *     toolbar;
 *  2. the heading is not inside it — in EITHER header shape;
 *  3. the heading's row declares the column's full width, rather than being a
 *     flex item competing with the controls for it.
 */
describe("D452 — the pinned block is the toolbar, never the heading", () => {
  /** The results column: the box that holds both the toolbar and the feed. */
  function column(): HTMLElement {
    const toolbar = screen.getByTestId("search-results-toolbar");
    const parent = toolbar.parentElement;
    expect(parent).not.toBeNull();
    expect(parent?.contains(screen.getByTestId("search-results"))).toBe(true);
    return parent as HTMLElement;
  }

  it("pins ONE element of the results column, and it is the toolbar", async () => {
    await mount(RAIL_WIDTH, { stickyToolbar: { top: "var(--stapel-header-height)" } });
    const pinned = [...column().querySelectorAll<HTMLElement>("*")].filter(
      (node) => node.style.position === "sticky"
    );
    expect(pinned).toEqual([screen.getByTestId("search-results-toolbar")]);
  });

  it("keeps the heading out of the pinned element in BOTH shapes", async () => {
    for (const width of [RAIL_WIDTH, PHONE_WIDTH]) {
      await mount(width, { stickyToolbar: { top: 64 } });
      const toolbar = screen.getByTestId("search-results-toolbar");
      const heading = screen.getByTestId("search-results-heading");
      expect(toolbar.contains(heading)).toBe(false);
      // Not merely outside it — a SIBLING of it, ahead of it, in the column
      // that is as tall as the feed.
      expect(
        toolbar.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_PRECEDING
      ).toBeTruthy();
      cleanup();
    }
  });

  it("gives the wide heading a row of its own, at the column's full width", async () => {
    await mount(RAIL_WIDTH);
    const row = screen.getByTestId("search-results-heading-row");
    const heading = screen.getByTestId("search-results-heading");
    expect(row.contains(heading)).toBe(true);
    // Declared, not inherited from `align-items: stretch`: this is the fact a
    // host reads, and a width that only happens to be full is not a contract.
    expect([row.style.inlineSize, row.style.width]).toContain("100%");
    // …and the heading may shrink inside it rather than forcing the row wider,
    // which is what a long host sentence would otherwise do to the column.
    expect([heading.style.minInlineSize, heading.style.minWidth]).toContain("0");
    expect(row.parentElement).toBe(column());
  });

  it("draws no heading row of its own in the compact shape", async () => {
    // There the heading is already a row of the column — `display: contents`
    // on the stack — so a second box would be a second answer.
    await mount(PHONE_WIDTH);
    expect(screen.queryByTestId("search-results-heading-row")).toBeNull();
  });
});

describe("the pinned row cannot change height when the count lands", () => {
  /**
   * The count arrives WITH the answer, one render after the toolbar is already
   * on screen, and a bar that grows while it is pinned pushes the first cards
   * of the feed down under the reader's eye.
   *
   * `nowrap` used to be how that was held — at the price of a sort select that
   * left a 360px screen mid-word. The row wraps, and the height is a constant
   * for the reason below: the LEAD holds an ordinary count's width from the
   * first frame, so the arriving count does not break the line.
   */
  function controlsRow(): HTMLElement {
    // One answer in BOTH shapes since D452: the row that pins is the controls'
    // line, so the row under test and the row that pins are the same element.
    const toolbar = screen.getByTestId("search-results-toolbar");
    const heading = screen.queryByTestId("search-results-heading");
    expect(heading === null || toolbar.contains(heading)).toBe(false);
    return toolbar;
  }

  it("wraps rather than running off the screen, in the WIDE shape", async () => {
    await mount(RAIL_WIDTH, {}, 25);
    expect(screen.getByTestId("search-count")).toBeTruthy();
    const withCount = getComputedStyle(controlsRow());
    expect(withCount.flexWrap).toBe("wrap");
    // The scroll port stays as the LAST resort, for a controls group too wide
    // to fold: the alternative is still a control cut by the edge of the
    // screen. Thin, and only when there is something to scroll to.
    expect(withCount.overflowX).toBe("auto");
    expect(withCount.minInlineSize).toBe("0");
    expect(withCount.scrollbarWidth).toBe("thin");
    cleanup();

    // `count: null` is the server saying it cannot say, and the pane draws no
    // count line at all — the row's OTHER height, and it must be the same one.
    await mount(RAIL_WIDTH, {}, null);
    expect(screen.queryByTestId("search-count")).toBeNull();
    const without = getComputedStyle(controlsRow());
    expect(without.flexWrap).toBe(withCount.flexWrap);
    expect(without.overflowX).toBe(withCount.overflowX);
    expect(without.minInlineSize).toBe(withCount.minInlineSize);
  });

  it("never cuts the count: the lead is as wide as what is in it", async () => {
    await mount(RAIL_WIDTH, {}, 25);
    // A wrapping row breaks its line by each item's OWN width, so an `auto`
    // basis is what sends the controls to the next line instead of taking the
    // room out of the count.
    const lead = getComputedStyle(screen.getByTestId("search-results-toolbar-lead"));
    expect(lead.flexGrow).toBe("1");
    expect(lead.flexShrink).toBe("1");
    expect(lead.flexBasis).toBe("auto");
    expect(lead.minInlineSize).toBe("0");
    // And the count itself has nothing that could clip it.
    const count = getComputedStyle(screen.getByTestId("search-count"));
    expect(count.textOverflow).not.toBe("ellipsis");
    expect(count.overflow).not.toBe("hidden");
  });

  it("gives the controls the trailing edge, on whichever line they land", async () => {
    await mount(RAIL_WIDTH, {}, 25);
    const end = getComputedStyle(screen.getByTestId("search-results-toolbar-end"));
    // Beside the count while there is room; against the trailing edge of the
    // line below it when there is not — one declaration does both.
    expect(end.marginInlineStart).toBe("auto");
    // It keeps its measure while the line has room (grow 0) and folds its own
    // controls rather than being cut when it does not (shrink 1, floor 0).
    expect(end.flexGrow).toBe("0");
    expect(end.flexShrink).toBe("1");
    expect(end.minInlineSize).toBe("0");
    expect(end.flexWrap).toBe("wrap");
  });

  it("wraps in the COMPACT shape too — the 360px phone row", async () => {
    await mount(PHONE_WIDTH, {}, 25);
    const row = getComputedStyle(controlsRow());
    expect(row.flexWrap).toBe("wrap");
    expect(row.overflowX).toBe("auto");
    expect(row.minInlineSize).toBe("0");
  });
});

describe("there is exactly one sort control on a results page", () => {
  it("in both header shapes — the row that pins is the row the pair drew", async () => {
    /* The temptation with a pair-owned control is for a host to draw a second
       copy in a bar of its own, which is two sort controls over one search and
       the one you press is whichever the layout put under your thumb. Pinning
       the existing row is what makes that unnecessary, so the count is the
       proof the approach held. */
    await mount(RAIL_WIDTH, { stickyToolbar: { top: 64 } });
    expect(screen.getAllByTestId("search-sort")).toHaveLength(1);
    const toolbar = screen.getByTestId("search-results-toolbar");
    expect(toolbar.contains(screen.getByTestId("search-sort"))).toBe(true);
    cleanup();

    await mount(PHONE_WIDTH, { stickyToolbar: { top: 56 } });
    expect(screen.getAllByTestId("search-sort")).toHaveLength(1);
    expect(
      screen
        .getByTestId("search-results-toolbar")
        .contains(screen.getByTestId("search-sort"))
    ).toBe(true);
  });
});


/**
 * THE SORT ROW PINS ITSELF — Surface 2 of the scroll-behaviour inventory.
 *
 * The reference pins its sort bar to the top of the window once a reader has
 * scrolled into the results; ours had the mechanism (`stickyToolbar`) and no
 * deployment that had turned it on, which is a feature nobody has. `railTop`
 * already names the edge the rail clears, so the toolbar clears the same one
 * and the page never asks for the number twice.
 *
 * jsdom lays nothing out and evaluates no media query against a real device,
 * so what is asserted is what the pane DECLARES: the class the row carries,
 * the offset it publishes, the rule set the class resolves against, and the
 * height the row holds in both arms.
 */
describe("<SearchPage toolbarSticky> — pinned by default, on a fine pointer", () => {
  it("pins the row at the top of the window when nothing says otherwise", async () => {
    await mount(RAIL_WIDTH);
    const toolbar = screen.getByTestId("search-results-toolbar");
    expect(toolbar.classList.contains(RESULTS_TOOLBAR_STICKY_CLASS)).toBe(true);
    expect(toolbar.style.getPropertyValue(RESULTS_TOOLBAR_TOP_VAR)).toBe("0px");
    const sheet = toolbarSheet();
    expect(sheet, "the default pin's rule set is not in the document").not.toBeNull();
    const css = sheet?.textContent ?? "";
    expect(css).toContain("position:sticky");
    expect(css).toContain(`top:var(${RESULTS_TOOLBAR_TOP_VAR},0px)`);
  });

  it("clears the host's chrome by the SAME edge the rail does", async () => {
    // One number for both columns: the offset the rail is given is the offset
    // the toolbar publishes, whether it is a length or the custom property
    // `<PublicShell>` puts the header height in.
    await mount(RAIL_WIDTH, { railTop: 64 });
    expect(
      screen.getByTestId("search-results-toolbar").style.getPropertyValue(
        RESULTS_TOOLBAR_TOP_VAR
      )
    ).toBe("64px");
    expect(rail().style.top).toBe("64px");
    cleanup();

    await mount(RAIL_WIDTH, { railTop: "var(--stapel-header-height)" });
    expect(
      screen.getByTestId("search-results-toolbar").style.getPropertyValue(
        RESULTS_TOOLBAR_TOP_VAR
      )
    ).toBe("var(--stapel-header-height)");
    expect(rail().style.top).toBe("var(--stapel-header-height)");
  });

  it("pins under a FINE pointer only — a phone's fold is not spent on chrome", async () => {
    /* The gate is in the rule set rather than in JavaScript, which is the only
       way a media query can be stated at all: an inline style has no `@media`.
       The row still carries the class on a phone — the rule simply does not
       apply there. */
    expect(toolbarStickyCss()).toContain("@media (pointer:fine)");
    await mount(PHONE_WIDTH);
    // …and nothing was pinned inline on the way, in either shape.
    expect(screen.getByTestId("search-results-toolbar").style.position).toBe("");
  });

  it("leaves the row static under toolbarSticky={false}", async () => {
    await mount(RAIL_WIDTH, { toolbarSticky: false });
    const toolbar = screen.getByTestId("search-results-toolbar");
    expect(toolbar.classList.contains(RESULTS_TOOLBAR_CLASS)).toBe(true);
    expect(toolbar.classList.contains(RESULTS_TOOLBAR_STICKY_CLASS)).toBe(false);
    expect(toolbar.style.getPropertyValue(RESULTS_TOOLBAR_TOP_VAR)).toBe("");
    expect(toolbar.style.position).toBe("");
  });

  it("yields to an explicit stickyToolbar rather than pinning twice", async () => {
    /* Two pins at two offsets on one row is a bar whose resting place is
       whichever declaration the cascade resolved last. The host's instruction
       wins, and it pins on every pointer. */
    await mount(RAIL_WIDTH, { stickyToolbar: { top: 56 }, railTop: 64 });
    const toolbar = screen.getByTestId("search-results-toolbar");
    expect(toolbar.style.position).toBe("sticky");
    expect(toolbar.style.top).toBe("56px");
    expect(toolbar.classList.contains(RESULTS_TOOLBAR_STICKY_CLASS)).toBe(false);
  });
});

/**
 * NOTHING MOVES WHEN THE PIN ENGAGES.
 *
 * A `position: sticky` box keeps its place in flow, so the only way pinning
 * can push the feed is by the row's own height changing around the moment it
 * happens — and the row's contents arrive in two frames (the count lands with
 * the answer). The row therefore states its box from the first frame, in the
 * arm that pins and the arm that does not, the way the chip row does.
 */
describe("the pinned row holds its own height", () => {
  it("reserves one control's height in both header shapes", async () => {
    for (const width of [RAIL_WIDTH, PHONE_WIDTH]) {
      await mount(width);
      const row = screen.getByTestId("search-results-toolbar");
      const reserved = Number.parseInt(
        getComputedStyle(row).minBlockSize || row.style.minBlockSize,
        10
      );
      /* A number out of the THEME, not a constant: `SkinTheme` raises
         `controlHeight` to the 44px touch floor below the tablet edge, so a
         hard-coded reserve is right on one surface and wrong on the other. */
      expect(reserved).toBe(toolbarRowMinHeight(width < 768 ? 44 : 32));
      cleanup();
    }
  });

  it("reserves it in the STATIC arm too — the height cannot depend on the pin", async () => {
    await mount(RAIL_WIDTH, { toolbarSticky: false });
    const row = screen.getByTestId("search-results-toolbar");
    expect(row.style.minBlockSize).toBe(`${String(toolbarRowMinHeight(32))}px`);
  });
});

/**
 * The two props together. `toolbarSticky={false}` is the switch for the row's
 * sticking; `stickyToolbar` only says where an unswitched row pins. A host
 * with a bar of its own under the header needs that switch to hold, or both
 * rows stand at one offset.
 */
describe("stickyToolbar × toolbarSticky", () => {
  type Pin = "inline" | "default" | "none";
  const cases: ReadonlyArray<
    readonly [SearchToolbarPin | undefined, boolean | undefined, Pin]
  > = [
    [undefined, undefined, "default"],
    [undefined, true, "default"],
    [undefined, false, "none"],
    [{ top: 64 }, undefined, "inline"],
    [{ top: 64 }, true, "inline"],
    [{ top: 64 }, false, "none"],
  ];

  for (const width of [RAIL_WIDTH, PHONE_WIDTH]) {
    for (const [stickyToolbar, toolbarSticky, expected] of cases) {
      it(`stickyToolbar=${JSON.stringify(stickyToolbar)} toolbarSticky=${String(toolbarSticky)} at ${String(width)}: ${expected}`, async () => {
        await mount(width, {
          ...(stickyToolbar === undefined ? {} : { stickyToolbar }),
          ...(toolbarSticky === undefined ? {} : { toolbarSticky }),
        });
        const row = screen.getByTestId("search-results-toolbar");
        expect(row.classList.contains(RESULTS_TOOLBAR_STICKY_CLASS)).toBe(
          expected === "default"
        );
        expect(row.style.position).toBe(expected === "inline" ? "sticky" : "");
        expect(row.style.top).toBe(expected === "inline" ? "64px" : "");
        if (expected === "none") {
          expect(row.style.zIndex).toBe("");
          expect(row.style.background).toBe("");
          expect(row.style.getPropertyValue(RESULTS_TOOLBAR_TOP_VAR)).toBe("");
        }
        // One sticky row at most in the results column, so no two of the
        // pane's rows can stand at one offset.
        const stuck = [...(row.parentElement as HTMLElement).querySelectorAll<HTMLElement>("*")]
          .filter(
            (node) =>
              node.style.position === "sticky" ||
              node.classList.contains(RESULTS_TOOLBAR_STICKY_CLASS)
          );
        expect(stuck).toEqual(expected === "none" ? [] : [row]);
      });
    }
  }
});
