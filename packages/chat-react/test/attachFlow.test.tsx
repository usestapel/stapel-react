/**
 * The attach flow: the menu, the confirm preview every pick goes through, the
 * image-editor seam, and location sharing behind the permissions layer.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactElement, ReactNode } from "react";
import {
  createPermissions,
  memoryPromptStore,
  PermissionsProvider,
  PermissionStatuses,
} from "@stapel/permissions-react";
import type { PermissionPlatform, PermissionStatus } from "@stapel/permissions-react";
import { PermissionsHost, PERMISSION_PROMPT_TESTIDS } from "@stapel/permissions-react/default";
import { CdnProvider, createCdnRuntime } from "@stapel/cdn-react";
import type { Attachment } from "../src/api/types.js";
import type { AttachmentUpload, AttachmentUploadRequest } from "../src/index.js";
import { AttachMenu, ConversationThreadPanel } from "../src/default/index.js";
import { useAttachmentDraft } from "../src/index.js";
import { readAttachments } from "../src/model/attachments.js";
import { locationDescriptor, readLocation } from "../src/model/location.js";
import { defaultMapLink, geoUri, tilesAround, worldPixel } from "../src/model/maps.js";
import { mockServer, TestHarness } from "./harness.js";
import type { MockServer } from "./harness.js";
import { CONVERSATION_ID, conversation, message, messagePage } from "./fixtures.js";

afterEach(cleanup);

const cdnRuntime = createCdnRuntime({
  baseUrl: "https://cdn.test/cdn/api/v1",
  fetch: () => Promise.resolve(new Response("{}", { status: 404 })),
  variants: { attempts: 0 },
});

function WithCdn(props: { children: ReactNode }): ReactElement {
  return <CdnProvider runtime={cdnRuntime}>{props.children}</CdnProvider>;
}

function chatServer(sent: unknown[], items: unknown[] = []): MockServer {
  return mockServer({
    [`POST /conversations/${CONVERSATION_ID}/messages`]: (call) => {
      sent.push(call.body);
      return { body: message(9, { body: "" }) };
    },
    [`GET /conversations/${CONVERSATION_ID}/messages`]: {
      body: { ...messagePage([]), items, count: items.length },
    },
    "POST /read": { body: {} },
    [`GET /conversations/${CONVERSATION_ID}`]: { body: conversation({ id: CONVERSATION_ID }) },
  });
}

function png(name = "a.png"): File {
  return new File(["png"], name, { type: "image/png" });
}

describe("the attach menu", () => {
  function Menu(props: { camera: boolean; surface: "menu" | "sheet" }): ReactElement {
    const draft = useAttachmentDraft({ upload: () => Promise.resolve({ key: "image/x" }) });
    return <AttachMenu draft={draft} camera={props.camera} surface={props.surface} />;
  }

  it("on a pointer device: a menu with Gallery and File, no camera items", async () => {
    render(
      <TestHarness server={chatServer([])}>
<WithCdn>
        <Menu camera={false} surface="menu" />
      </WithCdn>
</TestHarness>
    );
    fireEvent.click(screen.getByTestId("chat-attach"));
    expect(await screen.findByTestId("chat-attach-item-gallery")).toBeTruthy();
    expect(screen.getByTestId("chat-attach-item-file")).toBeTruthy();
    expect(screen.queryByTestId("chat-attach-item-photo")).toBeNull();
    expect(screen.queryByTestId("chat-attach-item-video")).toBeNull();
    expect(screen.queryByTestId("chat-attach-item-location")).toBeNull();
  });

  it("on a touch screen: a sheet with Photo and Video through the system camera", async () => {
    render(
      <TestHarness server={chatServer([])}>
<WithCdn>
        <Menu camera surface="sheet" />
      </WithCdn>
</TestHarness>
    );
    fireEvent.click(screen.getByTestId("chat-attach"));
    const sheet = await screen.findByTestId("chat-attach-sheet");
    for (const key of ["photo", "video", "gallery", "file"]) {
      expect(within(sheet).getByTestId(`chat-attach-item-${key}`)).toBeTruthy();
    }
    const photo = screen.getByTestId("chat-attach-photo-input");
    expect(photo.getAttribute("accept")).toBe("image/*");
    expect(photo.hasAttribute("capture")).toBe(true);
    expect(screen.getByTestId("chat-attach-video-input").getAttribute("accept")).toBe("video/*");
  });
});

describe("the confirm preview", () => {
  function panel(options: {
    sent: unknown[];
    upload: AttachmentUpload;
    editor?: boolean | null;
  }): void {
    render(
      <TestHarness server={chatServer(options.sent)}>
<WithCdn>
        <ConversationThreadPanel
          conversationId={CONVERSATION_ID}
          upload={options.upload}
          {...(options.editor === null ? { renderImageEditor: null } : {})}
          {...(options.editor === true
            ? {
                renderImageEditor: (props: {
                  source: File;
                  onDone: (result: { blob: Blob; edit: unknown }) => void;
                }): ReactNode => (
                  <button
                    type="button"
                    data-testid="fake-editor-done"
                    onClick={() => {
                      props.onDone({
                        blob: new Blob(["edited"], { type: "image/webp" }),
                        edit: { format: "stapel.image-edit", version: 1 },
                      });
                    }}
                  >
                    {props.source.name}
                  </button>
                ),
              }
            : {})}
        />
      </WithCdn>
</TestHarness>
    );
  }

  it("a picked picture opens full size; Cancel stages and sends nothing", async () => {
    const sent: unknown[] = [];
    const upload = vi.fn<AttachmentUpload>(() => Promise.resolve({ key: "image/x" }));
    panel({ sent, upload });
    const input = await screen.findByTestId("chat-attach-media-input");
    fireEvent.change(input, { target: { files: [png()] } });
    expect(await screen.findByTestId("chat-preview")).toBeTruthy();
    expect(screen.getByTestId("chat-preview-caption")).toBeTruthy();
    fireEvent.click(screen.getByTestId("chat-preview-cancel"));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect(upload).not.toHaveBeenCalled();
    expect(screen.queryByTestId("chat-attach-chip")).toBeNull();
    expect(sent).toHaveLength(0);
  });

  it("Send stages it, carries the caption, and posts once the upload settles", async () => {
    const sent: unknown[] = [];
    const upload: AttachmentUpload = () => Promise.resolve({ key: "image/stored" });
    panel({ sent, upload });
    const input = await screen.findByTestId("chat-attach-media-input");
    fireEvent.change(input, { target: { files: [png()] } });
    fireEvent.change(await screen.findByTestId("chat-preview-caption"), {
      target: { value: "look" },
    });
    fireEvent.click(screen.getByTestId("chat-preview-send"));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    const body = sent[0] as { body: string; attachments: { key: string; type: string }[] };
    expect(body.body).toBe("look");
    expect(body.attachments).toEqual([{ key: "image/stored", type: "image", name: "a.png", bytes: 3 }]);
  });

  it("the caption keeps the composer keymap: Ctrl/⌘+Enter break the line, Enter is Send", async () => {
    const sent: unknown[] = [];
    const upload: AttachmentUpload = () => Promise.resolve({ key: "image/stored" });
    panel({ sent, upload });
    const input = await screen.findByTestId("chat-attach-media-input");
    fireEvent.change(input, { target: { files: [png()] } });
    const caption = (await screen.findByTestId("chat-preview-caption")) as HTMLTextAreaElement;
    fireEvent.change(caption, { target: { value: "look here" } });
    caption.setSelectionRange(4, 5);
    fireEvent.keyDown(caption, { key: "Enter", ctrlKey: true });
    expect(caption.value).toBe("look\nhere");
    caption.setSelectionRange(4, 4);
    fireEvent.keyDown(caption, { key: "Enter", metaKey: true });
    expect(caption.value).toBe("look\n\nhere");
    expect(caption.selectionStart).toBe(5);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect(sent).toHaveLength(0);
    expect(screen.getByTestId("chat-preview")).toBeTruthy();

    fireEvent.keyDown(caption, { key: "Enter" });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect((sent[0] as { body: string }).body).toBe("look\n\nhere");
  });

  it("a document gets the simple confirm: its row, Cancel, Send — no caption", async () => {
    const sent: unknown[] = [];
    panel({ sent, upload: () => Promise.resolve({ key: "file/x" }) });
    const input = await screen.findByTestId("chat-attach-file-input");
    fireEvent.change(input, {
      target: { files: [new File(["%PDF"], "report.pdf", { type: "application/pdf" })] },
    });
    expect((await screen.findByTestId("chat-preview-file")).textContent).toContain("report.pdf");
    expect(screen.queryByTestId("chat-preview-caption")).toBeNull();
  });

  it("the default skin offers Edit with @stapel/image's editor, loaded on the press", async () => {
    panel({ sent: [], upload: () => Promise.resolve({ key: "image/x" }) });
    fireEvent.change(await screen.findByTestId("chat-attach-media-input"), {
      target: { files: [png()] },
    });
    fireEvent.click(await screen.findByTestId("chat-preview-edit"));
    await waitFor(() => {
      expect(
        screen.queryByTestId("chat-image-editor") ?? screen.queryByTestId("chat-preview-editor-loading")
      ).toBeTruthy();
    });
    expect(screen.queryByTestId("chat-preview-send")).toBeNull();
  });

  it("`renderImageEditor={null}` takes the Edit button away", async () => {
    panel({ sent: [], upload: () => Promise.resolve({ key: "image/x" }), editor: null });
    fireEvent.change(await screen.findByTestId("chat-attach-media-input"), {
      target: { files: [png()] },
    });
    expect(await screen.findByTestId("chat-preview-send")).toBeTruthy();
    expect(screen.queryByTestId("chat-preview-edit")).toBeNull();
  });

  it("a host's editor replaces the default, and its blob is what uploads", async () => {
    const sent: unknown[] = [];
    const seen: AttachmentUploadRequest[] = [];
    const upload: AttachmentUpload = (request) => {
      seen.push(request);
      return Promise.resolve({ key: "image/edited" });
    };
    panel({ sent, upload, editor: true });
    fireEvent.change(await screen.findByTestId("chat-attach-media-input"), {
      target: { files: [png("shot.png")] },
    });
    fireEvent.click(await screen.findByTestId("chat-preview-edit"));
    const done = await screen.findByTestId("fake-editor-done");
    expect(done.textContent).toBe("shot.png");
    fireEvent.click(done);
    fireEvent.click(await screen.findByTestId("chat-preview-send"));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(seen[0]?.file.type).toBe("image/webp");
    expect(seen[0]?.file.name).toBe("shot.png");
  });
});

describe("sharing a location", () => {
  function platform(initial: PermissionStatus): {
    platform: PermissionPlatform;
    request: ReturnType<typeof vi.fn>;
  } {
    let status = initial;
    const request = vi.fn(() => {
      status = PermissionStatuses.granted();
      return Promise.resolve({ status, prompted: true });
    });
    return {
      platform: {
        status: () => Promise.resolve(status),
        request,
        openSettings: () => Promise.resolve(false),
      },
      request,
    };
  }

  const point = { lat: 55.751244, lon: 37.618423, accuracyM: 12, title: null };

  function mount(options: { wired: boolean; status: PermissionStatus; sent: unknown[] }): {
    request: ReturnType<typeof vi.fn>;
  } {
    const fake = platform(options.status);
    const permissions = createPermissions({ platform: fake.platform, store: memoryPromptStore() });
    render(
      <TestHarness server={chatServer(options.sent)}>
<WithCdn>
        <PermissionsProvider permissions={permissions}>
          <ConversationThreadPanel
            conversationId={CONVERSATION_ID}
            upload={() => Promise.resolve({ key: "image/x" })}
            location={{ getPosition: () => Promise.resolve(point) }}
          />
          {options.wired ? <PermissionsHost surface="sheet" /> : null}
        </PermissionsProvider>
      </WithCdn>
</TestHarness>
    );
    return { request: fake.request };
  }

  it("is not offered when the app has not mounted the permissions host", async () => {
    mount({ wired: false, status: PermissionStatuses.canAsk, sent: [] });
    fireEvent.click(await screen.findByTestId("chat-attach"));
    expect(await screen.findByTestId("chat-attach-item-file")).toBeTruthy();
    expect(screen.queryByTestId("chat-attach-item-location")).toBeNull();
  });

  it("wired: the item opens the rationale sheet, which drives the ask; then the preview; Send posts the point", async () => {
    const sent: unknown[] = [];
    const { request } = mount({ wired: true, status: PermissionStatuses.canAsk, sent });
    fireEvent.click(await screen.findByTestId("chat-attach"));
    fireEvent.click(await screen.findByTestId("chat-attach-item-location"));
    const prompt = await screen.findByTestId(PERMISSION_PROMPT_TESTIDS.prompt);
    expect(prompt.textContent).toContain("Share your location?");
    expect(request).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId(PERMISSION_PROMPT_TESTIDS.primary));
    expect(await screen.findByTestId("chat-map")).toBeTruthy();
    expect(request).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("chat-preview-send"));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect((sent[0] as { attachments: unknown[] }).attachments).toEqual([
      { type: "location", lat: point.lat, lon: point.lon, accuracy_radius_m: 12 },
    ]);
  });

  it("already granted: no sheet, the preview comes straight up", async () => {
    mount({ wired: true, status: PermissionStatuses.granted(), sent: [] });
    fireEvent.click(await screen.findByTestId("chat-attach"));
    fireEvent.click(await screen.findByTestId("chat-attach-item-location"));
    expect(await screen.findByTestId("chat-map")).toBeTruthy();
    expect(screen.queryByTestId(PERMISSION_PROMPT_TESTIDS.prompt)).toBeNull();
  });
});

describe("a received location", () => {
  const wire = {
    key: null,
    type: "location",
    lat: 40.4168,
    lon: -3.7038,
    accuracy_radius_m: null,
    title: "Puerta del Sol",
    href: null,
  } as unknown as Attachment;

  it("is read with `key: null`; a malformed point is dropped", () => {
    expect(readAttachments({ attachments: [wire] })).toHaveLength(1);
    expect(readLocation(wire)?.title).toBe("Puerta del Sol");
    const broken = { ...wire, lat: 91 } as unknown as Attachment;
    expect(readAttachments({ attachments: [broken] })).toHaveLength(0);
    expect(
      locationDescriptor({ lat: 1, lon: 2, accuracyM: null, title: "x".repeat(300) }).title
    ).toHaveLength(200);
  });

  it("draws the map, a pin and the credit, and links to Google Maps in English", async () => {
    const items = [message(1, { body: "", attachments: [wire] as never })];
    render(
      <TestHarness server={chatServer([], items)}>
<WithCdn>
        <ConversationThreadPanel conversationId={CONVERSATION_ID} />
      </WithCdn>
</TestHarness>
    );
    const tile = await screen.findByTestId("chat-attachment-location");
    expect(tile.getAttribute("href")).toContain("https://www.google.com/maps/search/?api=1&query=40.416800,-3.703800");
    expect(screen.getAllByTestId("chat-map-tile").length).toBeGreaterThan(0);
    expect(screen.getAllByTestId("chat-map-tile")[0]?.getAttribute("src")).toMatch(
      /^https:\/\/tile\.openstreetmap\.org\/14\/\d+\/\d+\.png$/
    );
    expect(screen.getByTestId("chat-map-pin")).toBeTruthy();
    expect(screen.getByTestId("chat-map-attribution").textContent).toContain("OpenStreetMap");
    expect(screen.getByTestId("chat-attachment-location-title").textContent).toBe("Puerta del Sol");
  });

  it("links to Yandex Maps in a Russian interface, and to geo: where the OS handles it", async () => {
    const items = [message(1, { body: "", attachments: [wire] as never })];
    render(
      <TestHarness server={chatServer([], items)} locale="ru">
<WithCdn>
        <ConversationThreadPanel conversationId={CONVERSATION_ID} />
      </WithCdn>
</TestHarness>
    );
    const tile = await screen.findByTestId("chat-attachment-location");
    expect(tile.getAttribute("href")).toBe("https://yandex.ru/maps/?pt=-3.703800,40.416800&z=16&l=map");
    cleanup();
    render(
      <TestHarness server={chatServer([], items)}>
<WithCdn>
        <ConversationThreadPanel
          conversationId={CONVERSATION_ID}
          map={{ geoUri: () => true, tileUrl: "https://tiles.test/{z}/{x}/{y}.png", attribution: "© Test" }}
        />
      </WithCdn>
</TestHarness>
    );
    const geo = await screen.findByTestId("chat-attachment-location");
    expect(geo.getAttribute("href")).toBe("geo:40.416800,-3.703800?q=40.416800,-3.703800(Puerta%20del%20Sol)");
    expect(screen.getAllByTestId("chat-map-tile")[0]?.getAttribute("src")).toMatch(/^https:\/\/tiles\.test\//);
    expect(screen.getByTestId("chat-map-attribution").textContent).toBe("© Test");
  });
});

describe("the map maths", () => {
  it("puts (0, 0) in the middle of the world and covers the picture with whole tiles", () => {
    expect(worldPixel({ lat: 0, lon: 0 }, 0)).toEqual({ x: 128, y: 128 });
    const tiles = tilesAround({ lat: 0, lon: 0 }, 1, 240, 140);
    // The centre sits on the corner of four tiles.
    expect(tiles).toHaveLength(4);
    expect(tiles.map((tile) => [tile.left, tile.top])).toContainEqual([-136, -186]);
  });

  it("builds the links", () => {
    const p = { lat: 1.5, lon: 2.25, accuracyM: null, title: null };
    expect(defaultMapLink(p, "es")).toBe("https://www.google.com/maps/search/?api=1&query=1.500000,2.250000");
    expect(defaultMapLink(p, "ru-RU")).toContain("yandex.ru/maps");
    expect(geoUri(p)).toBe("geo:1.500000,2.250000?q=1.500000,2.250000");
  });
});
