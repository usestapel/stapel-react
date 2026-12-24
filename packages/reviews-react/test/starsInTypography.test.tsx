/**
 * A star row is a `<ul>` of `<li>`, and antd's Typography styles every list
 * under it: inline margin and padding on each item, a bottom margin and a
 * marker on the list. A host may put a rating inside Typography (a caption, a
 * person's second line), so each star row of this skin takes those properties
 * back — under a Typography ancestor only, and never the gap between stars,
 * which is the theme's.
 *
 * jsdom lays nothing out; what is asserted is the class the rows carry, the
 * rules in the hoisted sheet and which nodes those rules select.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { readFileSync, readdirSync } from "node:fs";
import type { ReactElement } from "react";
import { ConfigProvider, Typography } from "antd";
import { RatingBadge, ReviewListPanel } from "../src/default/index.js";
import { TestProviders, mockServer } from "./harness.js";
import { FIRST_PAGE, TARGET } from "./fixtures.js";

afterEach(cleanup);

const CLASS = "stapel-reviews-stars";

function mount(node: ReactElement): void {
  render(
    <TestProviders server={mockServer({ "/reviews": { body: FIRST_PAGE } })}>
      {node}
    </TestProviders>
  );
}

const badge = (
  <RatingBadge target={TARGET} aggregate={{ avg: 4.3, count: 128 }} />
);

function sheet(prefix = "ant"): CSSStyleRule[] {
  const node = document.querySelector<HTMLStyleElement>(
    `style[data-href="stapel-reviews-stars-${prefix}-typography"]`
  );
  expect(node, "the star sheet is not in the document").not.toBeNull();
  return [...(node?.sheet?.cssRules ?? [])] as CSSStyleRule[];
}

function selected(rule: CSSStyleRule): Element[] {
  return [...document.querySelectorAll(rule.selectorText)];
}

describe("the star row inside antd Typography", () => {
  it("resets the list's own margin, padding and marker", async () => {
    mount(<Typography.Text>{badge}</Typography.Text>);
    const row = await screen.findByTestId("reviews-rating-stars");
    expect(row.classList.contains(CLASS)).toBe(true);
    const [list, item] = sheet();
    expect(selected(list as CSSStyleRule)).toEqual([row]);
    expect(list?.style.margin).toMatch(/^0(px)?$/);
    expect(list?.style.padding).toMatch(/^0(px)?$/);
    expect(list?.cssText).toContain("list-style: none");
    expect(selected(item as CSSStyleRule)).toEqual([...row.children]);
    expect(item?.cssText).toContain("margin-block: 0");
    expect(item?.cssText).toContain("margin-inline-start: 0");
    expect(item?.cssText).toContain("padding: 0");
    expect(item?.cssText).toContain("list-style: none");
    // The gap between stars is the theme's: no rule may touch it.
    expect(item?.cssText).not.toMatch(/margin:|margin-inline:|margin-inline-end/);
  });

  it("outranks Typography's `.x-typography ul li` without !important", async () => {
    mount(<Typography.Text>{badge}</Typography.Text>);
    await screen.findByTestId("reviews-rating-stars");
    for (const rule of sheet()) {
      // Three classes against Typography's one (two where a host raises the
      // hash class), so the order the sheets land in does not decide.
      expect(rule.selectorText.match(/\./g)).toHaveLength(3);
      expect(rule.cssText).not.toContain("!important");
    }
  });

  it("selects nothing outside Typography", async () => {
    mount(<div>{badge}</div>);
    await screen.findByTestId("reviews-rating-stars");
    for (const rule of sheet()) expect(selected(rule)).toEqual([]);
  });

  it("follows a host's antd prefix", async () => {
    mount(
      <ConfigProvider prefixCls="acme">
        <Typography.Text>{badge}</Typography.Text>
      </ConfigProvider>
    );
    const row = await screen.findByTestId("reviews-rating-stars");
    expect(selected(sheet("acme")[0] as CSSStyleRule)).toEqual([row]);
  });

  it("covers the rows of the review list", async () => {
    mount(
      <Typography>
        <ReviewListPanel target={TARGET} />
      </Typography>
    );
    await waitFor(() => {
      expect(screen.getAllByTestId("reviews-row").length).toBeGreaterThan(0);
    });
    const rows = [...document.querySelectorAll("ul.ant-rate")];
    expect(rows.length).toBeGreaterThan(0);
    expect(selected(sheet()[0] as CSSStyleRule)).toEqual(rows);
  });

  it("is on every <Rate> this skin draws, the form and the queue included", () => {
    const dir = "src/default";
    const drawn = readdirSync(dir).flatMap((file) => {
      const source = readFileSync(`${dir}/${file}`, "utf8").replace(
        /\/\*[\s\S]*?\*\/|`[^`\n]*`/g,
        ""
      );
      const rates = source.match(/<Rate\b[\s\S]*?\/>/g) ?? [];
      if (rates.length > 0) expect(source, file).toContain("<StarSheet />");
      return rates;
    });
    expect(drawn).toHaveLength(4);
    for (const rate of drawn) expect(rate).toContain("className={STARS_CLASS}");
  });
});
