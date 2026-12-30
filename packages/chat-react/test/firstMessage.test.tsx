/**
 * A thread without messages says over its composer why a send failed, and a
 * file on its way is sent, whoever `viewerId` names.
 */
import type { ReactElement } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { CdnProvider, createCdnRuntime } from "@stapel/cdn-react";
import type { AttachmentUpload } from "../src/index.js";
import { ConversationThreadPanel } from "../src/default/index.js";
import { TestHarness } from "./harness.js";
import { deliveryServer, outage } from "./deliveryServer.js";
import type { DeliveryServer } from "./deliveryServer.js";
import { BUYER, CONVERSATION_ID } from "./fixtures.js";

const cdn = createCdnRuntime({
  baseUrl: "https://cdn.example/x",
  fetch: () => Promise.resolve(new Response("{}", { status: 404 })),
  variants: { attempts: 0 },
});
type Viewer = string | null | undefined;

function panel(server: DeliveryServer, first: Viewer, upload: AttachmentUpload) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const at = (viewerId: Viewer): ReactElement => (
    <TestHarness server={server} queryClient={queryClient}>
      <CdnProvider runtime={cdn}>
        <ConversationThreadPanel
          conversationId={CONVERSATION_ID}
          viewerId={viewerId}
          upload={upload}
          notifications={false}
        />
      </CdnProvider>
    </TestHarness>
  );
  const view = render(at(first));
  return async (viewers: readonly Viewer[]): Promise<void> => {
    for (const viewerId of viewers) {
      view.rerender(at(viewerId));
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 30));
      });
    }
  };
}

async function write(text: string): Promise<void> {
  const input = await screen.findByTestId("chat-composer-input");
  fireEvent.change(input, { target: { value: text } });
  fireEvent.keyDown(input, { key: "Enter" });
}
async function attach(caption: string): Promise<void> {
  const input = await screen.findByTestId("chat-attach-media-input");
  const file = new File(["x"], "a.png", { type: "image/png" });
  fireEvent.change(input, { target: { files: [file] } });
  fireEvent.change(await screen.findByTestId("chat-preview-caption"), { target: { value: caption } });
  fireEvent.click(screen.getByTestId("chat-preview-send"));
}
const atOnce: AttachmentUpload = ({ file, type }) => Promise.resolve({ key: `${type}/${file.name}` });

const VIEWERS: readonly [string, Viewer, readonly Viewer[]][] = [
  ["no viewerId", undefined, []],
  ["a viewerId", BUYER, []],
  ["a viewerId that is unknown for a moment", BUYER, [null, BUYER]],
];

describe("a thread without messages", () => {
  it.each(VIEWERS)("says why a message was not sent: %s", async (_name, first, later) => {
    const server = deliveryServer();
    server.next(outage);
    const become = panel(server, first, atOnce);
    await screen.findByTestId("chat-thread-empty");
    await write("hello");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).not.toBe("");
    await become(later);
    expect(screen.queryByRole("alert")).not.toBeNull();
    expect(screen.queryByTestId("chat-outbox-failed")).not.toBeNull();
    expect(screen.queryByTestId("chat-thread-empty")).toBeNull();
  });

  it.each(VIEWERS)("says why a file was not sent: %s", async (_name, first, later) => {
    const server = deliveryServer();
    server.notOwned.add("image/a.png");
    const become = panel(server, first, atOnce);
    await screen.findByTestId("chat-thread-empty");
    await attach("the invoice");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("is not yours to share");
    await become(later);
    expect(screen.queryByRole("alert")).not.toBeNull();
  });

  it.each(VIEWERS)("sends a file whose upload was on its way: %s", async (_name, first, later) => {
    const server = deliveryServer();
    let finish: (() => void) | null = null;
    const signals: AbortSignal[] = [];
    const become = panel(server, first, ({ file, type, signal }) => {
      signals.push(signal);
      return new Promise((resolve) => {
        finish = () => resolve({ key: `${type}/${file.name}` });
      });
    });
    await screen.findByTestId("chat-thread-empty");
    await attach("caption");
    await waitFor(() => expect(finish).not.toBeNull());
    await become(later);
    expect(signals.map((signal) => signal.aborted)).toEqual([false]);
    await act(async () => finish?.());
    await waitFor(() => expect(server.rows.map((row) => row.body)).toEqual(["caption"]));
    expect(server.sends).toHaveLength(1);
  });
});
