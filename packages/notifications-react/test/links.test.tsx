/**
 * Where an address that arrives as data may lead: the feed row's link and the
 * push payload's `url` carry the value `safeHref` returned, or nothing.
 */
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { I18nProvider, createI18n } from "@stapel/core";
import { feedItemLink } from "../src/api/types.js";
import type { FeedItem } from "../src/api/types.js";
import { FeedItemRow } from "../src/default/FeedItemRow.js";
import { registerNotificationsI18n } from "../src/i18n/keys.js";
import { readPushData } from "../src/model/push.js";

const OTHER_SCHEME = "data:text/html,x";

function item(data: Record<string, unknown>): FeedItem {
  return {
    id: "row-1",
    notification_type: "chat_message",
    title: "New message",
    body: "Somebody wrote to you.",
    data,
    created_at: "2026-03-17T10:30:00Z",
    read_at: null,
  } as FeedItem;
}

function renderRow(
  data: Record<string, unknown>,
  onSelect?: (item: FeedItem, url: string) => void
): void {
  const i18n = createI18n({ locale: "en" });
  registerNotificationsI18n(i18n);
  render(
    <I18nProvider i18n={i18n}>
      <ul>
        <FeedItemRow item={item(data)} onSelect={onSelect} />
      </ul>
    </I18nProvider>
  );
}

const href = (): string | null | undefined =>
  screen.queryByTestId("notification-feed-link")?.getAttribute("href");

describe("feed row link", () => {
  it("shows a row whose only address has another scheme as text", () => {
    renderRow({ chat_url: OTHER_SCHEME });
    expect(screen.queryByTestId("notification-feed-link")).toBeNull();
    expect(screen.getByText("New message")).toBeDefined();
    expect(screen.getByText("Somebody wrote to you.")).toBeDefined();
  });

  it.each([
    ["https://shop.example/x", "https://shop.example/x"],
    ["  HTTPS://Shop.Example/x", "https://shop.example/x"],
    ["/chat/5", "/chat/5"],
  ])("draws %j as a link to %j", (raw, expected) => {
    renderRow({ chat_url: raw });
    expect(href()).toBe(expected);
  });

  it("takes the first key that holds an accepted address", () => {
    expect(
      feedItemLink(item({ listing_url: OTHER_SCHEME, chat_url: "/chat/5" }))
    ).toBe("/chat/5");
  });

  it("hands the checked value to onSelect", () => {
    const opened: string[] = [];
    renderRow({ chat_url: " HTTPS://Shop.Example/x" }, (_item, url) => {
      opened.push(url);
    });
    fireEvent.click(screen.getByTestId("notification-feed-link"));
    expect(opened).toEqual(["https://shop.example/x"]);
  });
});

describe("push data url", () => {
  const base = {
    v: "1",
    notification_id: "f-1",
    notification_type: "chat_message",
    group: "chat",
    badge: "1",
  };

  it.each(["url", "chat_url"])("is absent when %s has another scheme", (key) => {
    const data = readPushData({ ...base, [key]: OTHER_SCHEME });
    expect(data?.notificationId).toBe("f-1");
    expect(data).not.toHaveProperty("url");
  });

  it.each([
    ["HTTPS://Shop.Example/x", "https://shop.example/x"],
    ["/chat/5", "/chat/5"],
  ])("reads %j as %j", (raw, expected) => {
    expect(readPushData({ ...base, url: raw })?.url).toBe(expected);
  });
});
