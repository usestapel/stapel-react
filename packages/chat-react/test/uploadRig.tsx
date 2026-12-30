/** A chat with a held uploader, and who the server sees each send from. */
import { StrictMode, useState } from "react";
import type { ReactElement } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, onlineManager } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, vi } from "vitest";
import { createSessionManager } from "@stapel/core";
import type { SessionManager, SessionStatus } from "@stapel/core";
import { CdnProvider, createCdnRuntime } from "@stapel/cdn-react";
import type { AttachmentUpload } from "../src/index.js";
import { ConversationThreadPanel } from "../src/default/index.js";
import { TestHarness } from "./harness.js";
import type { MockServer } from "./harness.js";
import { BUYER } from "./fixtures.js";
import type { Microphone } from "./recorder.js";
import { A } from "./rooms.js";
import type { Rooms } from "./rooms.js";

export const cdn = createCdnRuntime({
  baseUrl: "https://cdn.example/x",
  fetch: () => Promise.resolve(new Response("{}", { status: 404 })),
  variants: { attempts: 0 },
});

export const pause = (ms = 60): Promise<void> =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

export function client(mutations: Record<string, unknown> = { retry: false }): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false }, mutations } });
}

export interface Upload {
  readonly name: string;
  readonly signal: AbortSignal;
  done(): Promise<void>;
  refuse(): Promise<void>;
}

/** An uploader whose answers the test gives, one by one. */
export function store(): { upload: AttachmentUpload; uploads: Upload[]; next(count?: number): Promise<Upload> } {
  const uploads: Upload[] = [];
  const settle = async (run: () => void): Promise<void> => {
    await act(async () => run());
    await pause(30);
  };
  return {
    uploads,
    upload: ({ file, type, signal }) =>
      new Promise((resolve, reject) => {
        uploads.push({
          name: file.name,
          signal,
          done: () => settle(() => resolve({ key: `${type}/${file.name}` })),
          refuse: () => settle(() => reject(new Error("the store said no"))),
        });
      }),
    next: async (count = 1) => {
      await waitFor(() => expect(uploads.length).toBeGreaterThanOrEqual(count));
      return uploads[count - 1] as Upload;
    },
  };
}

/** Who is signed in, as the server sees each send. */
export function witnessed(r: Rooms): { server: MockServer; who: { now: string }; senders: string[]; lose: { next: number } } {
  const who = { now: BUYER };
  const senders: string[] = [];
  const lose = { next: 0 };
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const isSend = init?.method === "POST" && String(input).endsWith("/messages");
    if (isSend) senders.push(who.now);
    const answer = await r.server.fetch(input, init);
    if (isSend && lose.next > 0) {
      lose.next -= 1;
      throw new TypeError("Failed to fetch");
    }
    return answer;
  };
  return { server: { fetch, calls: [] }, who, senders, lose };
}

export interface Screen {
  id: string | null;
  viewerId?: string | null;
  /** Another value mounts the panel anew. */
  copy?: number;
}

export let show: (next: Partial<Screen>) => Promise<void>;
export let drop: () => void;

export function mount(
  server: MockServer,
  upload: AttachmentUpload,
  options: { queryClient?: QueryClient; strict?: boolean; first?: Partial<Screen>; realtime?: string; twice?: boolean } = {}
): QueryClient {
  const queryClient = options.queryClient ?? client();
  const App = (): ReactElement => {
    const [at, setAt] = useState<Screen>({ id: A, viewerId: BUYER, copy: 0, ...options.first });
    show = async (next) => {
      act(() => setAt((before) => ({ ...before, ...next })));
      await pause();
    };
    if (at.id === null) return <p data-testid="another-section">elsewhere</p>;
    const panel = (key: string): ReactElement => (
      <ConversationThreadPanel
        key={key}
        conversationId={at.id as string}
        {...(at.viewerId === undefined ? {} : { viewerId: at.viewerId })}
        upload={upload}
        voice
        notifications={false}
      />
    );
    return (
      <>
        {panel(`first-${String(at.copy)}`)}
        {options.twice === true ? panel("second") : null}
      </>
    );
  };
  const tree = (
    <TestHarness
      server={server}
      queryClient={queryClient}
      {...(options.realtime === undefined ? {} : { realtime: { socketUrl: options.realtime } })}
    >
      <CdnProvider runtime={cdn}>
        <App />
      </CdnProvider>
    </TestHarness>
  );
  drop = render(options.strict === true ? <StrictMode>{tree}</StrictMode> : tree).unmount;
  return queryClient;
}

export const image = (name = "a.png"): File => new File(["x"], name, { type: "image/png" });
export const paper = (name = "a.pdf"): File => new File(["%PDF"], name, { type: "application/pdf" });

export async function send(files: File | File[], caption?: string): Promise<void> {
  const list = Array.isArray(files) ? files : [files];
  const input = list[0]?.type.startsWith("image/") === true ? "chat-attach-media-input" : "chat-attach-file-input";
  fireEvent.change((await screen.findAllByTestId(input))[0] as HTMLElement, { target: { files: list } });
  const button = await screen.findByTestId("chat-preview-send");
  if (caption !== undefined) {
    fireEvent.change(screen.getByTestId("chat-preview-caption"), { target: { value: caption } });
  }
  await act(async () => fireEvent.click(button));
}
export const write = async (text: string): Promise<void> => {
  fireEvent.change(await screen.findByTestId("chat-composer-input"), { target: { value: text } });
  await act(async () => fireEvent.click(screen.getByTestId("chat-composer-send")));
};
export const lines = (): HTMLElement[] => screen.queryAllByTestId("chat-outbox");
export const failed = (): HTMLElement[] => screen.queryAllByTestId("chat-outbox-failed");
export const press = async (testId: string): Promise<void> => {
  await act(async () => fireEvent.click(screen.getByTestId(testId)));
  await pause(30);
};
export const sendsIn = (queryClient: QueryClient): number =>
  queryClient.getMutationCache().findAll({ mutationKey: ["chat", "send"] }).length;

/** The active session manager from here on. */
export const session = (initialStatus: SessionStatus = "authenticated"): SessionManager =>
  createSessionManager({ initialStatus, doRefresh: () => Promise.resolve(null), refreshHandoffStorage: null });

export const urls = { made: new Set<string>(), count: 0 };
export const mic: { on: Microphone | null } = { on: null };
beforeEach(() => {
  urls.made.clear();
  vi.spyOn(URL, "createObjectURL").mockImplementation(() => {
    urls.count += 1;
    const url = `blob:chat.example/${String(urls.count)}`;
    urls.made.add(url);
    return url;
  });
  vi.spyOn(URL, "revokeObjectURL").mockImplementation((url) => void urls.made.delete(url));
});
afterEach(() => {
  mic.on?.restore();
  mic.on = null;
  onlineManager.setOnline(true);
  vi.restoreAllMocks();
});
