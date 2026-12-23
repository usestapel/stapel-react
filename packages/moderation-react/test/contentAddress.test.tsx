/**
 * The reported item's address on the case card: a web address is a link to the
 * checked value, anything else is printed for the moderator to read.
 */
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { CaseDetail } from "../src/default/admin/index.js";
import { TestProviders, mockServer } from "./harness.js";
import { CASE_DETAIL, POLICY } from "../demo/_fixtures.js";

async function contentBlockFor(url: string): Promise<HTMLElement> {
  const server = mockServer({
    "/cases/": {
      body: { ...CASE_DETAIL, content: { ...CASE_DETAIL.content, url } },
    },
    "/policy": { body: POLICY },
  });
  render(
    <TestProviders server={server}>
      <CaseDetail open caseId={CASE_DETAIL.id} onClose={() => {}} />
    </TestProviders>
  );
  return screen.findByTestId("moderation-case-content");
}

describe("the address of the reported item", () => {
  it.each(["data:text/html,x", "www.shop.example/l/5"])(
    "is printed as text, with no href, for %s",
    async (address) => {
      const block = await contentBlockFor(address);
      expect(block.querySelector("[href]")).toBeNull();
      expect(block.textContent).toContain(address);
    }
  );

  it.each([
    ["https://shop.example/l/5", "https://shop.example/l/5"],
    ["HTTPS://Shop.Example/l/5", "https://shop.example/l/5"],
    ["/l/5", "/l/5"],
    ["  /l/5", "/l/5"],
  ])("is a link to the checked value for %j", async (address, href) => {
    const block = await contentBlockFor(address);
    const links = block.querySelectorAll("[href]");
    expect(links).toHaveLength(1);
    expect(links[0]?.getAttribute("href")).toBe(href);
  });
});
