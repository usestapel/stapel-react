/** A source that does not decode: what the core says about it, and the ways out the skin offers. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AnalyticsContext } from "@stapel/core";
import type { Analytics } from "@stapel/core";
import { ImageEditor } from "../src/default/ImageEditor.js";
import type { ImageEditorProps } from "../src/default/ImageEditor.js";
import { IMAGE_EDITOR_EVENTS } from "../src/analytics/events.js";
import { ImageDecodeError, decodePicture } from "../src/editor/index.js";

const ascii = (text: string): number[] => [...text].map((c) => c.charCodeAt(0));
const ftyp = (...brands: string[]): number[] => [0, 0, 0, 8 + 4 * (brands.length + 1), ...ascii(`ftyp${brands[0] ?? ""}`), 0, 0, 0, 0, ...ascii(brands.slice(1).join(""))];
const file = (bytes: number[], type = "") => new File([new Uint8Array(bytes)], "picture", { type });

beforeEach(() => {
  vi.stubGlobal("createImageBitmap", vi.fn(async () => Promise.reject(new DOMException("no decoder", "InvalidStateError"))));
  vi.stubGlobal("Image", class {
    decode() {
      return Promise.reject(new DOMException("no decoder", "EncodingError"));
    }
  });
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:picture", revokeObjectURL: () => undefined }));
});
afterEach(() => vi.unstubAllGlobals());

/** A file that was moved or changed after it was picked. */
function unreadable(error: DOMException): File {
  const blob = file([], "image/heic");
  vi.spyOn(blob, "slice").mockImplementation(() => {
    throw error;
  });
  return blob;
}

async function failure(blob: Blob): Promise<ImageDecodeError> {
  const error: unknown = await decodePicture(blob).catch((e: unknown) => e);
  if (!(error instanceof ImageDecodeError)) throw new Error("not an ImageDecodeError");
  return error;
}

describe("decodePicture rejects with the reason", () => {
  it.each([
    ["HEIC", ftyp("heic", "mif1")],
    ["HEIC", ftyp("mif1", "heic")],
    ["AVIF", ftyp("avif", "mif1")],
    ["AVIF", ftyp("mif1", "avif")],
    ["TIFF", [0x49, 0x49, 0x2a, 0, 8, 0, 0, 0]],
    ["TIFF", [0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8]],
    ["JPEG XL", [0xff, 0x0a, 0, 0]],
    ["PSD", ascii("8BPS")],
  ])("unsupported, %s", async (format, bytes) => {
    expect(await failure(file(bytes))).toMatchObject({ reason: "unsupported", format });
  });

  it.each([
    ["a cut JPEG", file([0xff, 0xd8, 0xff, 0xe0, 1], "image/jpeg")],
    ["an empty file", file([], "image/png")],
    ["a text file called a picture", file(ascii("hello, world"), "image/png")],
    ["a video", file(ftyp("isom", "mp42"), "video/mp4")],
  ])("damaged, %s", async (_, blob) => {
    expect(await failure(blob)).toMatchObject({ reason: "damaged", format: null });
  });

  it("rejects with the read error itself for a file that cannot be read", async () => {
    const gone = new DOMException("gone", "NotReadableError");
    expect(await decodePicture(unreadable(gone)).catch((e: unknown) => e)).toBe(gone);
  });

  it("carries the browser's own error as the cause", async () => {
    expect((await failure(file([]))).cause).toBeInstanceOf(DOMException);
  });
});

describe("<ImageEditor> over a file that does not decode", () => {
  const heic = file(ftyp("heic"), "image/heic");

  function setup(props: Partial<ImageEditorProps> = {}) {
    const onCancel = vi.fn();
    const track = vi.fn();
    render(
      <AnalyticsContext.Provider value={{ track } as unknown as Analytics}>
        <ImageEditor source={heic} onDone={() => undefined} onCancel={onCancel} {...props} />
      </AnalyticsContext.Provider>
    );
    return { onCancel, track };
  }

  it("says which format it is, and offers only Cancel to a host without the seams", async () => {
    const { onCancel } = setup();
    expect((await screen.findByRole("alert")).textContent).toContain("HEIC");
    const buttons = screen.getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual(["Cancel"]);
    fireEvent.click(buttons[0] as HTMLElement);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("says that a file is damaged", async () => {
    setup({ source: file([0xff, 0xd8, 0xff], "image/jpeg") });
    expect((await screen.findByRole("alert")).textContent).toContain("damaged");
  });

  it("says no more than that it did not open for a file that cannot be read, with the same buttons", async () => {
    setup({ source: unreadable(new DOMException("gone", "NotReadableError")), onPickAnother: vi.fn(), onUseOriginal: vi.fn() });
    expect((await screen.findByRole("alert")).textContent).toBe("This picture could not be opened.");
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Choose another picture", "Use without editing", "Cancel"]);
  });

  it("hands the host the file the person picked instead", async () => {
    const onPickAnother = vi.fn();
    const { track } = setup({ onPickAnother });
    const input = await screen.findByTestId<HTMLInputElement>("image-editor-pick-another-input");
    expect(input.accept).not.toMatch(/hei[cf]|\*/);
    const other = file([1], "image/png");
    fireEvent.change(input, { target: { files: [other] } });
    expect(onPickAnother).toHaveBeenCalledExactlyOnceWith(other);
    expect(track).toHaveBeenCalledWith(IMAGE_EDITOR_EVENTS.anotherPicked, {});
  });

  it("hands the host the original to upload unedited", async () => {
    const onUseOriginal = vi.fn();
    const { track } = setup({ onUseOriginal });
    fireEvent.click(await screen.findByTestId("image-editor-use-original"));
    expect(onUseOriginal).toHaveBeenCalledExactlyOnceWith(heic);
    await waitFor(() => expect(track).toHaveBeenCalledWith(IMAGE_EDITOR_EVENTS.originalUsed, {}));
  });
});
