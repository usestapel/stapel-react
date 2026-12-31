/**
 * A sent file says what it is called and how big it is: `name` and `bytes` in
 * the body of the send. A recording stays `{key, type}`.
 */
import { act, render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { MessageComposer } from "../src/index.js";
import type { AttachmentUpload, MessageComposerBag } from "../src/index.js";
import { TestHarness } from "./harness.js";
import { CONVERSATION_ID } from "./fixtures.js";
import { installMicrophone, sendTake, startTake } from "./recorder.js";
import { A, B, rooms } from "./rooms.js";
import type { Rooms } from "./rooms.js";
import { failed, mic, mount, paper, press, send, session, show, store } from "./uploadRig.js";

beforeEach(() => void session());

const NAMED = { key: "file/a.pdf", type: "file", name: "a.pdf", bytes: 4 };

/** The `attachments` of every send, as the server read them off the body. */
function bodies(r: Rooms): unknown[] {
  const seen: unknown[] = [];
  const real = r.server.fetch;
  r.server.fetch = async (input, init) => {
    if (init?.method === "POST" && String(input).endsWith("/messages")) {
      seen.push((JSON.parse(String(init.body)) as { attachments?: unknown }).attachments);
    }
    return real(input, init);
  };
  return seen;
}

const answering =
  (descriptor: Record<string, unknown> | null): AttachmentUpload =>
  ({ file, type }) =>
    Promise.resolve({ key: `${type}/${file.name}`, descriptor });

describe("sendFiles", () => {
  it("sends the chosen file's name and size", async () => {
    const r = rooms();
    const sent = bodies(r);
    mount(r.server, answering(null));
    await send(paper());
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual([NAMED]);
  });

  it("sends the uploader's name and size when it answers them", async () => {
    const r = rooms();
    const sent = bodies(r);
    mount(r.server, answering({ name: "stored.pdf", bytes: 9 }));
    await send(paper());
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual([{ ...NAMED, name: "stored.pdf", bytes: 9 }]);
  });

  it("falls back to the file for what the uploader leaves empty", async () => {
    const r = rooms();
    const sent = bodies(r);
    mount(r.server, answering({ name: null, bytes: null, mime: "application/pdf" }));
    await send(paper());
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual([NAMED]);
  });

  it("keeps the name when only the send is repeated, after leaving and coming back", async () => {
    const r = rooms();
    const sent = bodies(r);
    const s = store();
    mount(r.server, s.upload);
    r.fail = 1;
    await send(paper());
    await (await s.next()).done();
    await waitFor(() => expect(failed()).toHaveLength(1));
    await show({ id: B });
    await show({ id: A });
    await press("chat-outbox-retry");
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(s.uploads).toHaveLength(1);
    expect(sent).toEqual([[NAMED], [NAMED]]);
  });

  it("keeps the name when the upload is repeated", async () => {
    const r = rooms();
    const sent = bodies(r);
    const s = store();
    mount(r.server, s.upload);
    await send(paper());
    await (await s.next()).refuse();
    await press("chat-outbox-retry");
    await (await s.next(2)).done();
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual([NAMED]);
  });

  it("sends a voice message as before", async () => {
    mic.on = installMicrophone();
    const r = rooms();
    const sent = bodies(r);
    const s = store();
    mount(r.server, s.upload);
    await startTake();
    await sendTake();
    await (await s.next()).done();
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual([{ key: expect.stringMatching(/^audio\//) as string, type: "audio" }]);
  });
});

describe("the composer's own list", () => {
  async function sendDraft(file: File, type?: string): Promise<unknown> {
    const r = rooms();
    const sent = bodies(r);
    let bag: MessageComposerBag | undefined;
    render(
      <TestHarness server={{ fetch: (i, n) => r.server.fetch(i, n), calls: [] }}>
        <MessageComposer conversationId={CONVERSATION_ID} upload={answering(null)}>
          {(current) => {
            bag = current;
            return null;
          }}
        </MessageComposer>
      </TestHarness>
    );
    await act(async () => bag?.attachments?.add([file], type === undefined ? {} : { type }));
    await waitFor(() => expect(bag?.attachments?.items[0]?.phase).toBe("ready"));
    await act(async () => bag?.send());
    await waitFor(() => expect(sent).toHaveLength(1));
    return sent[0];
  }

  it("sends the file's name and size", async () => {
    expect(await sendDraft(paper())).toEqual([NAMED]);
  });

  it("sends a recording as before", async () => {
    const clip = new File(["opus"], "voice.webm", { type: "audio/webm" });
    expect(await sendDraft(clip, "audio")).toEqual([{ key: "audio/voice.webm", type: "audio" }]);
  });

  it("names a picked audio file", async () => {
    const song = new File(["mp3!"], "song.mp3", { type: "audio/mpeg" });
    expect(await sendDraft(song)).toEqual([
      { key: "audio/song.mp3", type: "audio", name: "song.mp3", bytes: 4 },
    ]);
  });
});
