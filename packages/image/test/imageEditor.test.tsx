/**
 * `<ImageEditor>` wiring in jsdom: Done and Cancel, the undo/redo shortcuts,
 * the discard confirmation and the analytics names they emit. jsdom has no
 * image decoder and no 2D canvas, so `createImageBitmap` hands back a sized
 * stand-in and the canvas context is a no-op; pixels are proven elsewhere.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { AnalyticsContext } from "@stapel/core";
import type { Analytics } from "@stapel/core";
import { CONFIRM_OK_TESTID } from "@stapel/tokens-antd/skin";
import { ImageEditor } from "../src/default/ImageEditor.js";
import type { ImageEditorProps } from "../src/default/ImageEditor.js";
import { IMAGE_EDITOR_EVENTS } from "../src/analytics/events.js";

const noopContext = new Proxy(
  {},
  { get: (_t, key) => (key === "canvas" ? undefined : () => undefined), set: () => true }
);

beforeEach(() => {
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async () => ({ width: 400, height: 300, close: () => undefined }))
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () => noopContext as unknown as CanvasRenderingContext2D
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function setup(props: Partial<ImageEditorProps> = {}) {
  const source = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], { type: "image/jpeg" });
  const onDone = vi.fn();
  const onCancel = vi.fn();
  const track = vi.fn();
  const analytics = { track } as unknown as Analytics;
  const ui: ReactElement = (
    <AnalyticsContext.Provider value={analytics}>
      <ImageEditor source={source} onDone={onDone} onCancel={onCancel} {...props} />
    </AnalyticsContext.Provider>
  );
  render(ui);
  const names = (): string[] => track.mock.calls.map((call) => String(call[0]));
  return { source, onDone, onCancel, track, names };
}

const button = (id: string): HTMLButtonElement => screen.getByTestId(id) as HTMLButtonElement;
const key = (init: KeyboardEventInit): void => {
  fireEvent.keyDown(document, init);
};

describe("<ImageEditor>", () => {
  it("Done on an untouched picture hands back the source itself, unchanged", async () => {
    const { source, onDone, names } = setup();
    fireEvent.click(await screen.findByTestId("image-editor-done"));
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    const result = onDone.mock.calls[0]?.[0];
    expect(result.blob).toBe(source);
    expect(result.changed).toBe(false);
    expect(result.edit.source).toEqual({ width: 400, height: 300 });
    expect(names()).toContain(IMAGE_EDITOR_EVENTS.done);
  });

  it("Cancel without changes leaves at once", async () => {
    const { onCancel, onDone, names } = setup();
    fireEvent.click(await screen.findByTestId("image-editor-cancel"));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onDone).not.toHaveBeenCalled();
    expect(names()).toContain(IMAGE_EDITOR_EVENTS.cancelled);
  });

  it("Escape without changes cancels", async () => {
    const { onCancel } = setup();
    await screen.findByTestId("image-editor-done");
    // The listener is attached in the commit that shows the editor, so no
    // wait beyond the editor being visible is needed.
    key({ key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("Escape in the very turn the editor appears is not lost", async () => {
    const source = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], { type: "image/jpeg" });
    const onCancel = vi.fn();
    const seen: boolean[] = [];
    // A MutationObserver callback runs in the microtask right after the
    // commit that inserts the Done button, before any passive effect flush:
    // the interleaving a fast user (or a loaded CI machine) can hit.
    const observer = new MutationObserver(() => {
      if (seen.length === 0 && document.querySelector('[data-testid="image-editor-done"]') !== null) {
        seen.push(true);
        key({ key: "Escape" });
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    try {
      render(<ImageEditor source={source} onDone={vi.fn()} onCancel={onCancel} />);
      await waitFor(() => expect(seen).toEqual([true]));
    } finally {
      observer.disconnect();
    }
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("undo and redo by shortcut: Ctrl+Z, Ctrl+Shift+Z, Cmd+Z, Ctrl+Y", async () => {
    const { names } = setup({ options: { initialMode: "crop" } });
    fireEvent.click(await screen.findByTestId("image-editor-rotate-right"));
    expect(button("image-editor-undo").disabled).toBe(false);
    expect(button("image-editor-redo").disabled).toBe(true);

    key({ key: "z", ctrlKey: true });
    await waitFor(() => expect(button("image-editor-undo").disabled).toBe(true));
    expect(button("image-editor-redo").disabled).toBe(false);

    key({ key: "Z", ctrlKey: true, shiftKey: true });
    await waitFor(() => expect(button("image-editor-undo").disabled).toBe(false));
    expect(button("image-editor-redo").disabled).toBe(true);

    key({ key: "z", metaKey: true });
    await waitFor(() => expect(button("image-editor-redo").disabled).toBe(false));
    key({ key: "y", ctrlKey: true });
    await waitFor(() => expect(button("image-editor-redo").disabled).toBe(true));

    expect(names().filter((n) => n === IMAGE_EDITOR_EVENTS.undone)).toHaveLength(2);
    expect(names().filter((n) => n === IMAGE_EDITOR_EVENTS.redone)).toHaveLength(2);
    expect(names()).toContain(IMAGE_EDITOR_EVENTS.rotated);
  });

  it("a shortcut typed into a text field is left to the field", async () => {
    setup({ options: { initialMode: "crop" } });
    fireEvent.click(await screen.findByTestId("image-editor-rotate-right"));
    const input = document.createElement("input");
    document.body.appendChild(input);
    fireEvent.keyDown(input, { key: "z", ctrlKey: true });
    expect(button("image-editor-undo").disabled).toBe(false);
    input.remove();
  });

  it("Cancel with changes asks first; discarding leaves", async () => {
    const { onCancel, names } = setup({ options: { initialMode: "crop" } });
    fireEvent.click(await screen.findByTestId("image-editor-flip-horizontal"));

    fireEvent.click(button("image-editor-cancel"));
    expect(onCancel).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByTestId(CONFIRM_OK_TESTID));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(names()).toContain(IMAGE_EDITOR_EVENTS.discarded);
  });

  it("Done after a change renders and reports it as changed", async () => {
    const toBlob = vi
      .spyOn(HTMLCanvasElement.prototype, "toBlob")
      .mockImplementation(function (this: HTMLCanvasElement, cb: BlobCallback) {
        cb(new Blob(["rendered"], { type: "image/jpeg" }));
      });
    vi.stubGlobal("OffscreenCanvas", undefined);
    const { source, onDone } = setup({ options: { initialMode: "crop" } });
    fireEvent.click(await screen.findByTestId("image-editor-rotate-right"));
    fireEvent.click(button("image-editor-done"));
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    const result = onDone.mock.calls[0]?.[0];
    expect(result.changed).toBe(true);
    expect(result.blob).not.toBe(source);
    expect(result.edit.quarterTurns).toBe(1);
    expect(toBlob).toHaveBeenCalled();
  });
});
