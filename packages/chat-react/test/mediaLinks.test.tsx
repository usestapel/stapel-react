/**
 * FILE ADDRESSES: resolved against the API base, and asked again once when a
 * player fails. jsdom plays nothing, so `load`/`play` are recorded and the
 * element's `error`, `paused`, `currentTime` and `playbackRate` are set here.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { I18nProvider, createI18n } from "@stapel/core";
import type { Attachment } from "../src/api/types.js";
import { attachmentSource, attachmentToImage, registerChatI18n } from "../src/index.js";
import { MessageAttachments } from "../src/default/MessageAttachments.js";
import { BASE, mockServer, TestHarness } from "./harness.js";
import { message } from "./fixtures.js";

const ORIGIN = new URL(BASE).origin;
const HREF = "/chat/api/v1/conversations/c1/messages/m1/attachments/0";

const load = vi.fn();
const play = vi.fn(() => Promise.resolve());
beforeEach(() => {
  load.mockClear();
  play.mockClear();
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(load);
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(play);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function file(type: "audio" | "video", over: Partial<Attachment> = {}): Attachment {
  return { key: `${type}/x`, type, meta_status: "ok", href: HREF, ...over } as Attachment;
}

function Localized(props: { children: ReactNode }): ReactNode {
  const i18n = createI18n({ locale: "en" });
  registerChatI18n(i18n);
  return <I18nProvider i18n={i18n}>{props.children}</I18nProvider>;
}

const drawn = (item: Attachment): ReactNode => (
  <Localized>
    <MessageAttachments message={message(1, { attachments: [item] })} />
  </Localized>
);

/** The element's read-only state, as a browser would report it. */
function put(element: Element, values: Record<string, unknown>): void {
  for (const [name, value] of Object.entries(values)) {
    Object.defineProperty(element, name, { configurable: true, writable: true, value });
  }
}

function fail(element: Element, code = 2): void {
  put(element, { error: { code } });
  fireEvent.error(element);
}

/** What `load()` does to the element, then what the fresh file reports. */
function reloaded(element: Element): void {
  put(element, { error: null, currentTime: 0 });
  fireEvent.timeUpdate(element);
  fireEvent.loadedMetadata(element);
}

function playTo(element: Element, seconds: number): void {
  put(element, { paused: false, error: null, currentTime: seconds });
  fireEvent.timeUpdate(element);
}

const audioElement = (): HTMLAudioElement =>
  screen.getByTestId("chat-attachment-audio-element") as HTMLAudioElement;
const videoElement = (): HTMLVideoElement =>
  screen.getByTestId("chat-attachment-video-player") as HTMLVideoElement;
const words = (): HTMLElement | null => screen.queryByTestId("chat-attachment-play-failed");

function started(item: Attachment = file("audio")): { audio: HTMLAudioElement; view: ReturnType<typeof render> } {
  const view = render(drawn(item));
  const audio = audioElement();
  put(audio, { paused: true, error: null, currentTime: 0, playbackRate: 1 });
  fireEvent.click(screen.getByTestId("chat-attachment-audio-toggle"));
  put(audio, { paused: false });
  fireEvent.play(audio);
  play.mockClear();
  return { audio, view };
}

describe("ladder and poster addresses", () => {
  const ladder = file("video", {
    href: null,
    poster_url: "/media/p.jpg",
    variants: [{ tier: "original", url: "/media/v.mp4" }],
  });

  it("are resolved against the API base like `href`", () => {
    const image = attachmentToImage(ladder, BASE);
    expect(image.poster_url).toBe(`${ORIGIN}/media/p.jpg`);
    expect(image.variants[0]?.url).toBe(`${ORIGIN}/media/v.mp4`);
    expect(attachmentSource(ladder, BASE)).toBe(`${ORIGIN}/media/v.mp4`);
  });

  it("stay as they are when absolute, or without a base", () => {
    const absolute = file("video", { poster_url: "https://cdn.test/p.jpg?sig=a%2Fb" });
    expect(attachmentToImage(absolute, BASE).poster_url).toBe("https://cdn.test/p.jpg?sig=a%2Fb");
    expect(attachmentToImage(ladder).poster_url).toBe("/media/p.jpg");
    expect(attachmentToImage(ladder, "/chat/api/v1").variants[0]?.url).toBe("/media/v.mp4");
  });

  it("reach the tile and the player inside a runtime", () => {
    render(
      <TestHarness server={mockServer([])}>
        <MessageAttachments message={message(1, { attachments: [ladder] })} />
      </TestHarness>
    );
    expect(screen.getByTestId("chat-attachment-video-poster").getAttribute("src")).toBe(
      `${ORIGIN}/media/p.jpg`
    );
    fireEvent.click(screen.getByTestId("chat-attachment-video-play"));
    expect(videoElement().getAttribute("poster")).toBe(`${ORIGIN}/media/p.jpg`);
    expect(videoElement().getAttribute("src")).toBe(`${ORIGIN}/media/v.mp4`);
  });
});

describe("a player that fails", () => {
  it("asks once more, from the same second, at the same speed, still playing", () => {
    const { audio } = started();
    put(audio, { playbackRate: 1.5 });
    fireEvent.rateChange(audio);
    playTo(audio, 12);
    fail(audio);
    expect(load).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledTimes(1);
    reloaded(audio);
    expect(audio.currentTime).toBe(12);
    expect(audio.playbackRate).toBe(1.5);
    expect(words()).toBeNull();
  });

  it("says so in words the second time, with the file to download", () => {
    const { audio } = started();
    fail(audio, 4);
    reloaded(audio);
    fail(audio, 4);
    expect(load).toHaveBeenCalledTimes(1);
    expect(words()?.textContent).toContain("This file could not be played here");
    expect(screen.getByTestId("chat-attachment-play-failed-download").getAttribute("href")).toBe(HREF);
  });

  it("gets the try back only by playing past the failure", () => {
    const { audio } = started();
    playTo(audio, 5);
    fail(audio, 3);
    reloaded(audio);
    playTo(audio, 5.5);
    fail(audio, 3);
    expect(load).toHaveBeenCalledTimes(1);
    expect(words()).not.toBeNull();

    cleanup();
    load.mockClear();
    const again = started().audio;
    playTo(again, 5);
    fail(again);
    reloaded(again);
    playTo(again, 7);
    fail(again);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("is not reloaded after a pause until play is pressed", () => {
    const { audio } = started();
    playTo(audio, 8);
    put(audio, { paused: true });
    fireEvent.pause(audio);
    fail(audio);
    expect(load).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("chat-attachment-audio-toggle"));
    expect(load).toHaveBeenCalledTimes(1);
    reloaded(audio);
    expect(audio.currentTime).toBe(8);
  });

  it("ignores a fetch stopped on purpose", () => {
    const { audio } = started();
    fail(audio, 1);
    expect(load).not.toHaveBeenCalled();
    expect(words()).toBeNull();
  });

  it("never reloads a local file", () => {
    const { audio } = started(file("audio", { href: "blob:https://app.test/1" }));
    fail(audio, 4);
    expect(load).not.toHaveBeenCalled();
    expect(words()).not.toBeNull();
    expect(screen.queryByTestId("chat-attachment-play-failed-download")).toBeNull();
  });

  it("starts over when the message was read again with another address", () => {
    const { audio, view } = started();
    fail(audio);
    reloaded(audio);
    fail(audio);
    expect(words()).not.toBeNull();
    view.rerender(drawn(file("audio", { href: `${HREF}?v=2` })));
    expect(words()).toBeNull();
    put(audioElement(), { error: null, paused: false });
    fireEvent.play(audioElement());
    load.mockClear();
    fail(audioElement());
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("video: the same, then words in place of the player", () => {
    render(drawn(file("video")));
    fireEvent.click(screen.getByTestId("chat-attachment-video-play"));
    const video = videoElement();
    put(video, { paused: false, error: null, currentTime: 0, playbackRate: 1 });
    playTo(video, 20);
    fail(video);
    expect(load).toHaveBeenCalledTimes(1);
    reloaded(video);
    expect(video.currentTime).toBe(20);
    fail(video);
    expect(screen.queryByTestId("chat-attachment-video-player")).toBeNull();
    expect(screen.queryByTestId("chat-attachment-video-play")).toBeNull();
    expect(words()).not.toBeNull();
  });

  it("video paused on purpose: back to the tile, and play resumes at the second", () => {
    render(drawn(file("video")));
    fireEvent.click(screen.getByTestId("chat-attachment-video-play"));
    const video = videoElement();
    playTo(video, 30);
    put(video, { paused: true });
    fireEvent.pause(video);
    fail(video);
    expect(load).not.toHaveBeenCalled();
    expect(screen.queryByTestId("chat-attachment-video-player")).toBeNull();
    fireEvent.click(screen.getByTestId("chat-attachment-video-play"));
    const next = videoElement();
    put(next, { error: null, currentTime: 0, playbackRate: 1 });
    fireEvent.loadedMetadata(next);
    expect(next.currentTime).toBe(30);
  });
});
