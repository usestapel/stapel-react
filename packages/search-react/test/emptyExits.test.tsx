/**
 * The way out of a search that found nothing.
 *
 * Measured on a live board with 2924 empty leaves out of 2924: the SERP for a
 * men's-clothing leaf said "0 listings / nothing matches this search"
 * under fifteen filter chips, six of them parcel logistics, and
 * offered no way up, no siblings, no wider radius and no way to drop the
 * constraint that caused it. The sentence was the terminal state of the whole
 * catalogue.
 *
 * Every exit asserted here is derived from state the pair already owns, and
 * each one removes exactly ONE constraint — the assertions are on the URL
 * after the tap, because "the button exists" is not the behaviour.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { SearchStateProvider } from "../src/index.js";
import { SearchPage, SearchResultsPane, parentCategory } from "../src/default/index.js";
import type { SearchResultsPaneProps } from "../src/default/index.js";
import { PHONE_RANGE_FEATURES, searchResponse } from "./fixtures.js";
import { TestHarness, TestProviders, mockServer, useTestParams } from "./harness.js";

afterEach(cleanup);

const EMPTY = searchResponse({
  items: [],
  count: 0,
  has_next: false,
  next_anchor: null,
});

function mount(initialSearch: string, pane: SearchResultsPaneProps = {}) {
  const seen: { search: string; history: readonly string[] } = { search: "", history: [] };
  render(
    <TestHarness
      server={mockServer({ "/query": { body: EMPTY } })}
      initialSearch={initialSearch}
      onAdapter={(adapter) => {
        seen.search = adapter.search;
        seen.history = adapter.history;
      }}
    >
      <SearchResultsPane categoryFeatures={PHONE_RANGE_FEATURES} {...pane} />
    </TestHarness>
  );
  return seen;
}

describe("an empty result offers the exits it can derive", () => {
  it("goes up a level by dropping the last segment of the path", async () => {
    const seen = mount("type=listing&category=140/145/48/1142");
    await waitFor(() => {
      expect(screen.getByTestId("search-empty-exit-up")).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId("search-empty-exit-up"));
    await waitFor(() => {
      expect(new URLSearchParams(seen.search).get("category")).toBe("140/145/48");
    });
  });

  it("offers no way up from a root category — there is nowhere to go", async () => {
    mount("type=listing&category=140");
    await waitFor(() => {
      expect(screen.getByTestId("search-empty")).toBeTruthy();
    });
    expect(screen.queryByTestId("search-empty-exit-up")).toBeNull();
    expect(parentCategory("140")).toBeUndefined();
    expect(parentCategory(undefined)).toBeUndefined();
    expect(parentCategory("140/145")).toBe("140");
  });

  it("widens the radius the page applied on its own", async () => {
    // The 25 km default nobody typed: on this board the same category
    // answered 2 from the API and "nothing matches" on screen, with not a
    // word about the radius anywhere on the page.
    const seen = mount("type=listing&lat=55.75&lon=37.61&radius_km=25");
    await waitFor(() => {
      expect(screen.getByTestId("search-empty-exit-widen")).toBeTruthy();
    });
    expect(screen.getByTestId("search-empty-exit-widen").textContent).toContain("100");
    fireEvent.click(screen.getByTestId("search-empty-exit-widen"));
    await waitFor(() => {
      expect(new URLSearchParams(seen.search).get("radius_km")).toBe("100");
    });
  });

  it("drops the location entirely", async () => {
    const seen = mount("type=listing&lat=55.75&lon=37.61&radius_km=25");
    await waitFor(() => {
      expect(screen.getByTestId("search-empty-exit-anywhere")).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId("search-empty-exit-anywhere"));
    await waitFor(() => {
      expect(new URLSearchParams(seen.search).get("lat")).toBeNull();
    });
  });

  it("drops one applied filter, named the way its own chip names it", async () => {
    const seen = mount("type=listing&f.condition=b-u&r.weight_for_delivery=1..5");
    await waitFor(() => {
      expect(screen.getByTestId("search-empty-exit-filter:condition")).toBeTruthy();
    });
    expect(
      screen.getByTestId("search-empty-exit-range:weight_for_delivery")
    ).toBeTruthy();
    fireEvent.click(screen.getByTestId("search-empty-exit-filter:condition"));
    await waitFor(() => {
      expect(new URLSearchParams(seen.search).get("f.condition")).toBeNull();
    });
    // The OTHER constraint survives: one exit removes one thing.
    expect(new URLSearchParams(seen.search).get("r.weight_for_delivery")).toBe("1..5");
  });

  it("clears the query, as a step Back can undo, and says what to check first", async () => {
    const seen = mount("type=listing&q=bosh");
    await waitFor(() => {
      expect(screen.getByTestId("search-empty-exit-query")).toBeTruthy();
    });
    expect(screen.getByTestId("search-empty-exits").textContent).toContain(
      "Check the spelling"
    );
    fireEvent.click(screen.getByTestId("search-empty-exit-query"));
    await waitFor(() => {
      expect(new URLSearchParams(seen.search).get("q")).toBeNull();
    });
    expect(seen.history).toHaveLength(2);
  });

  it("advises widening, not spelling, where something besides the words narrows", async () => {
    mount("type=listing&q=bosch&f.condition=b-u");
    const exits = await screen.findByTestId("search-empty-exits");
    expect(exits.textContent).toContain("Try widening the search");
    expect(exits.textContent).not.toContain("Check the spelling");
  });

  it("searches the whole catalogue from any category, a root one included", async () => {
    const seen = mount("type=listing&q=bosch&category=140");
    await waitFor(() => {
      expect(screen.getByTestId("search-empty-exit-catalogue")).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId("search-empty-exit-catalogue"));
    await waitFor(() => {
      expect(new URLSearchParams(seen.search).get("category")).toBeNull();
    });
    expect(new URLSearchParams(seen.search).get("q")).toBe("bosch");
  });

  it("offers neither where the page itself supplies the value: clearing would bring it back", async () => {
    function Pinned(): ReactElement {
      const adapter = useTestParams("");
      return (
        <SearchStateProvider
          adapter={adapter}
          defaultType="listing"
          defaultCategory="140/145"
          defaultQ="bosch"
        >
          <SearchResultsPane />
        </SearchStateProvider>
      );
    }
    render(
      <TestProviders server={mockServer({ "/query": { body: EMPTY } })}>
        <Pinned />
      </TestProviders>
    );
    await waitFor(() => {
      expect(screen.getByTestId("search-empty-exit-up")).toBeTruthy();
    });
    expect(screen.queryByTestId("search-empty-exit-catalogue")).toBeNull();
    expect(screen.queryByTestId("search-empty-exit-query")).toBeNull();
  });

  it("resets every filter at once when there are several, counting the filters alone", async () => {
    const seen = mount(
      "type=listing&q=bosch&lat=55.75&lon=37.61&f.condition=b-u&r.weight_for_delivery=1..5"
    );
    await waitFor(() => {
      expect(screen.getByTestId("search-empty-exit-clear")).toBeTruthy();
    });
    expect(screen.getByTestId("search-empty-exit-clear").textContent).toContain("(2)");
    fireEvent.click(screen.getByTestId("search-empty-exit-clear"));
    await waitFor(() => {
      expect(new URLSearchParams(seen.search).get("f.condition")).toBeNull();
    });
    const left = new URLSearchParams(seen.search);
    expect(left.get("r.weight_for_delivery")).toBeNull();
    expect(left.get("q")).toBe("bosch");
    expect(left.get("lat")).toBe("55.75");
  });

  it("does not offer 'clear all' beside the one filter it would clear", async () => {
    mount("type=listing&q=bosch&f.condition=b-u");
    await waitFor(() => {
      expect(screen.getByTestId("search-empty-exit-filter:condition")).toBeTruthy();
    });
    expect(screen.queryByTestId("search-empty-exit-clear")).toBeNull();
  });

  it("has one accent button, on the exit that keeps the most of the search", async () => {
    const accents = (): (string | undefined)[] =>
      [...document.querySelectorAll<HTMLElement>(
        '[data-testid="search-empty-exits"] .ant-btn-primary'
      )].map((node) => node.dataset["testid"]);
    const CASES: readonly (readonly [string, string])[] = [
      ["q=bosch", "query"],
      ["q=bosch&category=140", "catalogue"],
      ["q=bosch&category=140/145", "up"],
      ["q=bosch&category=140/145&lat=55.75&lon=37.61", "anywhere"],
      ["q=bosch&lat=55.75&lon=37.61&radius_km=25", "widen"],
      ["q=bosch&lat=55.75&lon=37.61&f.condition=b-u", "filter:condition"],
      ["q=bosch&f.condition=b-u&r.weight_for_delivery=1..5", "clear"],
    ];
    for (const [search, id] of CASES) {
      mount(`type=listing&${search}`);
      await waitFor(() => {
        expect(accents()).toEqual([`search-empty-exit-${id}`]);
      });
      cleanup();
    }
  });

  it("draws its own picture, hidden from a screen reader", async () => {
    mount("type=listing&q=bosch");
    const empty = await screen.findByTestId("search-empty");
    const art = empty.querySelector("svg");
    expect(art?.closest('[aria-hidden="true"]')).toBeTruthy();
    expect(empty.querySelector(".ant-empty-img-simple")).toBeNull();
    expect(empty.innerHTML).not.toMatch(/ant-empty/);
  });

  it("says nothing at all when there is nothing to widen", async () => {
    // A bare search that finds nothing has no exit to offer, and a row of
    // buttons that change nothing is worse than the sentence alone.
    mount("type=listing");
    await waitFor(() => {
      expect(screen.getByTestId("search-empty")).toBeTruthy();
    });
    expect(screen.queryByTestId("search-empty-exits")).toBeNull();
  });

  it("renders the host's siblings above the derived exits", async () => {
    // Sibling sections WITH their counts is the exit a buyer most wants, and
    // the one this package must not build: the tree belongs to
    // categories-react. So it is a slot.
    render(
      <TestHarness
        server={mockServer({ "/query": { body: EMPTY } })}
        initialSearch="type=listing&category=140/145"
      >
        <SearchResultsPane
          renderEmptyExits={() => <div data-testid="host-siblings">Брюки 12</div>}
        />
      </TestHarness>
    );
    await waitFor(() => {
      expect(screen.getByTestId("host-siblings")).toBeTruthy();
    });
    expect(screen.getByTestId("search-empty-exit-up")).toBeTruthy();
  });

  it("takes the host's siblings through <SearchPage> as well", async () => {
    function Page(): ReactElement {
      return (
        <SearchPage
          adapter={useTestParams("type=listing&category=140/145")}
          defaultType="listing"
          renderEmptyExits={() => <div data-testid="host-siblings" />}
        />
      );
    }
    render(
      <TestProviders server={mockServer({ "/query": { body: EMPTY } })}>
        <Page />
      </TestProviders>
    );
    await waitFor(() => {
      expect(screen.getByTestId("host-siblings")).toBeTruthy();
    });
  });

  it("lets a long label wrap inside its button instead of running off both edges", async () => {
    mount("type=listing&q=bosch&f.condition=b-u&r.weight_for_delivery=1..5");
    const button = await screen.findByTestId("search-empty-exit-filter:condition");
    expect(button.style.maxInlineSize).toBe("100%");
    expect(button.style.blockSize).toBe("auto");
    expect(button.style.whiteSpace).toBe("normal");
    expect(button.style.overflowWrap).toBe("anywhere");
    expect(button.style.textAlign).toBe("center");
    expect(button.style.minBlockSize).not.toBe("");
  });

  it("counts filter values in 'clear all', not filter names", async () => {
    mount("type=listing&f.condition=b-u&f.condition=new&r.weight_for_delivery=1..5");
    const clear = await screen.findByTestId("search-empty-exit-clear");
    expect(clear.textContent).toContain("(3)");
  });

  it("clears the query and keeps the category, the place and the filters", async () => {
    const seen = mount(
      "type=listing&q=bosch&category=140/145&lat=55.75&lon=37.61&radius_km=25&f.condition=b-u&r.weight_for_delivery=1..5"
    );
    fireEvent.click(await screen.findByTestId("search-empty-exit-query"));
    await waitFor(() => {
      expect(new URLSearchParams(seen.search).get("q")).toBeNull();
    });
    const left = new URLSearchParams(seen.search);
    expect(left.get("category")).toBe("140/145");
    expect(left.get("lat")).toBe("55.75");
    expect(left.get("lon")).toBe("37.61");
    expect(left.get("radius_km")).toBe("25");
    expect(left.get("f.condition")).toBe("b-u");
    expect(left.get("r.weight_for_delivery")).toBe("1..5");
  });

  it("offers to clear a typed query on a page whose default query is empty", async () => {
    function Page(): ReactElement {
      const adapter = useTestParams("q=bosch");
      return (
        <SearchStateProvider adapter={adapter} defaultType="listing" defaultQ="">
          <SearchResultsPane />
        </SearchStateProvider>
      );
    }
    render(
      <TestProviders server={mockServer({ "/query": { body: EMPTY } })}>
        <Page />
      </TestProviders>
    );
    expect(await screen.findByTestId("search-empty-exit-query")).toBeTruthy();
  });

  it("lets the host replace the whole empty state, handing it the exits and the query", async () => {
    const seen = mount("type=listing&q=bosch&category=140/145", {
      renderEmpty: ({ exits, query }) => (
        <div data-testid="host-empty">
          <span data-testid="host-query">{query}</span>
          {exits}
        </div>
      ),
      renderEmptyExits: () => <div data-testid="host-siblings" />,
    });
    await screen.findByTestId("host-empty");
    expect(screen.getByTestId("host-query").textContent).toBe("bosch");
    expect(screen.queryByTestId("search-empty")).toBeNull();
    expect(screen.queryByTestId("host-siblings")).toBeNull();
    fireEvent.click(screen.getByTestId("search-empty-exit-up"));
    await waitFor(() => {
      expect(new URLSearchParams(seen.search).get("category")).toBe("140");
    });
  });

  it("takes renderEmpty through <SearchPage> as well", async () => {
    function Page(): ReactElement {
      return (
        <SearchPage
          adapter={useTestParams("type=listing&q=bosch")}
          defaultType="listing"
          renderEmpty={() => <div data-testid="host-empty" />}
        />
      );
    }
    render(
      <TestProviders server={mockServer({ "/query": { body: EMPTY } })}>
        <Page />
      </TestProviders>
    );
    expect(await screen.findByTestId("host-empty")).toBeTruthy();
    expect(screen.queryByTestId("search-empty")).toBeNull();
  });

  it("moves focus to the results heading once an exit is used", async () => {
    mount("type=listing&q=bosch&category=140/145");
    const up = await screen.findByTestId("search-empty-exit-up");
    const heading = screen.getByTestId("search-results-heading");
    expect(document.activeElement).not.toBe(heading);
    up.focus();
    fireEvent.click(up);
    expect(document.activeElement).toBe(heading);
    expect(heading.getAttribute("tabindex")).toBe("-1");
  });

  it("moves focus from an exit a host placed in its own empty state", async () => {
    mount("type=listing&q=bosch", {
      header: "compact",
      renderEmpty: ({ exits }) => <div>{exits}</div>,
    });
    fireEvent.click(await screen.findByTestId("search-empty-exit-query"));
    expect(document.activeElement).toBe(screen.getByTestId("search-results-heading"));
  });

  it("leaves focus alone on a search nobody started from an exit", async () => {
    mount("type=listing&q=bosch");
    await screen.findByTestId("search-empty-exit-query");
    expect(document.activeElement).toBe(document.body);
  });

  it("is not rendered over a result set that has results", async () => {
    render(
      <TestHarness
        server={mockServer({ "/query": { body: searchResponse() } })}
        initialSearch="type=listing&category=140/145"
      >
        <SearchResultsPane />
      </TestHarness>
    );
    await waitFor(() => {
      expect(screen.getByTestId("search-results")).toBeTruthy();
    });
    expect(screen.queryByTestId("search-empty-exits")).toBeNull();
  });
});
