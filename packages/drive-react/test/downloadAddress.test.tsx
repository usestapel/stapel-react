/**
 * A minted download address is opened only when it is a web address. Anything
 * else, like a failed mint, is reported on the sheet and nothing is opened.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DriveRowActions } from "../src/default/index.js";
import { documentRow } from "../src/index.js";
import { WORKSPACE_ID, harness, wire } from "./helpers.js";
import type { RouteAnswer } from "./helpers.js";
import { DOC_A } from "./fixtures.js";

afterEach(() => {
  vi.restoreAllMocks();
});

async function download(answer: RouteAnswer) {
  const opened = vi.spyOn(globalThis, "open").mockImplementation(() => null);
  const onClose = vi.fn();
  const { wrapper } = harness(
    wire({
      [`/documents/${DOC_A.id}/download`]: answer,
      "/folders": { body: [] },
    })
  );
  render(
    <DriveRowActions
      workspaceId={WORKSPACE_ID}
      row={documentRow(DOC_A)}
      onClose={onClose}
    />,
    { wrapper }
  );
  fireEvent.click(await screen.findByTestId("drive-action-download"));
  return { opened, onClose };
}

describe("<DriveRowActions/> download", () => {
  it("shows an error for an address that is not a web address", async () => {
    const { opened, onClose } = await download({
      body: { url: "data:text/html,x" },
    });
    expect(await screen.findByTestId("drive-download-error")).toBeDefined();
    expect(opened).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("shows an error when the address cannot be minted", async () => {
    const { opened, onClose } = await download({ status: 500 });
    expect(await screen.findByTestId("drive-download-error")).toBeDefined();
    expect(opened).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("opens the normalised web address and closes", async () => {
    const { opened, onClose } = await download({
      body: { url: "HTTPS://Files.Example:443/d/1?sig=a" },
    });
    await waitFor(() =>
      expect(opened).toHaveBeenCalledWith(
        "https://files.example/d/1?sig=a",
        "_blank",
        "noopener"
      )
    );
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId("drive-download-error")).toBeNull();
  });
});
