/**
 * A minted download address is opened only when it is a web address. Anything
 * else, like a failed mint, is reported on the sheet and nothing is opened.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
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

const OTHER_ACTIONS = [
  "open",
  "star",
  "rename",
  "move",
  "history",
  "share",
  "trash",
].map((name) => `drive-action-${name}`);

function disabled(testId: string): boolean {
  return (screen.getByTestId(testId) as HTMLButtonElement).disabled;
}

/** A mint the test answers when it chooses to. */
function heldMint() {
  let release: (response: Response) => void = () => undefined;
  const answer = () =>
    new Promise<Response>((resolve) => {
      release = resolve;
    });
  const reply = async (status: number, body: unknown): Promise<void> => {
    await act(async () => {
      release(
        new Response(JSON.stringify(body), {
          status,
          headers: { "content-type": "application/json" },
        })
      );
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
  };
  return { answer, reply };
}

describe("<DriveRowActions/> while the address is prepared", () => {
  it("blocks the other actions, then closes on success", async () => {
    const mint = heldMint();
    const { onClose } = await download(mint.answer);
    await waitFor(() =>
      expect(disabled("drive-action-rename")).toBe(true)
    );
    expect(OTHER_ACTIONS.filter((id) => !disabled(id))).toEqual([]);
    fireEvent.click(screen.getByTestId("drive-action-rename"));
    expect(screen.queryByTestId("docs-name-input")).toBeNull();
    await mint.reply(200, { url: "https://files.example/d" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("gives the actions back after a failure, and a rename then refreshes both lists", async () => {
    const mint = heldMint();
    vi.spyOn(globalThis, "open").mockImplementation(() => null);
    const stub = wire({
      [`GET /documents/${DOC_A.id}/download`]: mint.answer,
      [`PATCH /documents/${DOC_A.id}`]: { body: { ...DOC_A, title: "Renamed" } },
      "/folders": { body: [] },
    });
    const { wrapper, queryClient } = harness(stub);
    const invalidated = vi.spyOn(queryClient, "invalidateQueries");
    render(
      <DriveRowActions
        workspaceId={WORKSPACE_ID}
        row={documentRow(DOC_A)}
        onClose={() => undefined}
      />,
      { wrapper }
    );
    fireEvent.click(await screen.findByTestId("drive-action-download"));
    await waitFor(() =>
      expect(disabled("drive-action-rename")).toBe(true)
    );
    await mint.reply(500, {});
    expect(await screen.findByTestId("drive-download-error")).toBeDefined();
    expect(OTHER_ACTIONS.filter(disabled)).toEqual([]);

    fireEvent.click(screen.getByTestId("drive-action-rename"));
    fireEvent.change(await screen.findByTestId("docs-name-input"), {
      target: { value: "Renamed" },
    });
    fireEvent.click(screen.getByTestId("docs-name-confirm"));
    await waitFor(() => {
      const keys = invalidated.mock.calls.map((call) => call[0]?.queryKey?.[0]);
      expect(keys).toContain("docs");
      expect(keys).toContain("drive");
    });
  });
});
