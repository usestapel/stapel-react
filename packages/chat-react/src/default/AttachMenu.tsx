/**
 * THE ATTACH DISC AND ITS MENU.
 *
 * A 44 round control outside the pill. On a pointer / wide layout it opens a
 * menu anchored to the disc; on a narrow touch screen it opens a bottom sheet.
 * Each item is shown only where the platform can do it:
 *
 *   Photo / Video   the system camera through `<input capture>` — no
 *                   permission prompt of ours; touch devices only, where a
 *                   capture input means a camera
 *   Gallery         the system picker for pictures and clips
 *   File            the system document picker
 *
 * The `accept` strings come from the CDN intake each pick lands in, so the
 * picker never offers a file its intake will refuse.
 */
import { useMemo, useRef, useState } from "react";
import type { ChangeEvent, ReactElement } from "react";
import { Dropdown, Flex } from "antd";
import type { MenuProps } from "antd";
import { actionAvailable, STAPEL_UI_KEYS, useActionGate, useT } from "@stapel/core";
import { useDialogSurface } from "@stapel/core/dom";
import { acceptAttribute, useCdnRuntime } from "@stapel/cdn-react";
import { SkinDialog } from "@stapel/tokens-antd/skin";
import { spacing } from "@stapel/tokens-antd";
import type { AttachmentDraftBag } from "../headless/useAttachmentDraft.js";
import { CHAT_I18N_KEYS } from "../i18n/keys.js";
import { CHAT_GEOMETRY, chatClass } from "./chatSkin.js";
import { ChatSkinStyle } from "./chatSkin.js";
import {
  CameraIcon,
  FileIcon,
  GalleryIcon,
  PaperclipIcon,
  PinIcon,
  VideoIcon,
} from "./icons.js";

/** One menu entry. */
export type AttachMenuItemKey = "photo" | "video" | "gallery" | "file" | "location";

/** Whether a capture input opens a camera here: a coarse (touch) pointer. */
export function captureIsMeaningful(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(pointer: coarse)").matches
  );
}

export interface AttachMenuProps {
  /** Where picks are staged; null when this thread cannot store files (location only). */
  readonly draft: AttachmentDraftBag | null;
  /**
   * What happens with picked files. Default: they are staged on the draft.
   * The thread panel routes them through its confirm preview instead.
   */
  readonly onPick?: (files: readonly File[], source: AttachMenuItemKey) => void;
  /** Offer the location item and run it. Absent: the item is not shown. */
  readonly onLocation?: () => void;
  /** Force the surface (tests, catalogue frames). Default: from the viewport and pointer. */
  readonly surface?: "menu" | "sheet";
  /** Force whether camera items are offered (tests). Default: {@link captureIsMeaningful}. */
  readonly camera?: boolean;
}

const ICONS: Readonly<Record<AttachMenuItemKey, () => ReactElement>> = {
  photo: CameraIcon,
  video: VideoIcon,
  gallery: GalleryIcon,
  file: FileIcon,
  location: PinIcon,
};

const LABELS: Readonly<Record<AttachMenuItemKey, string>> = {
  photo: CHAT_I18N_KEYS.attachCameraPhoto,
  video: CHAT_I18N_KEYS.attachCameraVideo,
  gallery: CHAT_I18N_KEYS.attachGallery,
  file: CHAT_I18N_KEYS.attachDocument,
  location: CHAT_I18N_KEYS.attachLocation,
};

const ALWAYS = actionAvailable();

/** The attach disc, its menu or sheet, and the hidden pickers behind it. */
export function AttachMenu(props: AttachMenuProps): ReactElement {
  const t = useT();
  const runtime = useCdnRuntime();
  const gate = useActionGate(props.draft?.canAdd ?? ALWAYS);
  const dialogSurface = useDialogSurface();
  const [open, setOpen] = useState(false);
  const inputs = useRef<Partial<Record<AttachMenuItemKey, HTMLInputElement | null>>>({});
  const camera = props.camera ?? captureIsMeaningful();
  const surface =
    props.surface ?? (dialogSurface === "sheet" && camera ? "sheet" : "menu");

  const accept = useMemo(
    () => ({
      gallery: [acceptAttribute(runtime.limits.image), acceptAttribute(runtime.limits.video)].join(","),
      file: acceptAttribute(runtime.limits.file),
    }),
    [runtime.limits]
  );

  const files = props.draft !== null;
  const keys: AttachMenuItemKey[] = [
    ...(files && camera ? (["photo", "video"] as const) : []),
    ...(files ? (["gallery", "file"] as const) : []),
    ...(props.onLocation !== undefined ? (["location"] as const) : []),
  ];

  const choose = (key: AttachMenuItemKey): void => {
    setOpen(false);
    if (key === "location") {
      props.onLocation?.();
      return;
    }
    inputs.current[key]?.click();
  };

  const picked = (key: AttachMenuItemKey) => (event: ChangeEvent<HTMLInputElement>): void => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (files.length === 0) return;
    if (props.onPick !== undefined) {
      props.onPick(files, key);
      return;
    }
    props.draft?.add(files);
  };

  const label = t(CHAT_I18N_KEYS.composerAttach);
  const disc = (
    <button
      type="button"
      className={`${chatClass.disc} ${chatClass.focusable}`}
      disabled={gate.disabled}
      aria-label={label}
      aria-haspopup={surface === "menu" ? "menu" : "dialog"}
      aria-expanded={open}
      onClick={surface === "sheet" ? () => setOpen(true) : undefined}
      data-testid="chat-attach"
      data-analytics="none"
      data-analytics-reason="opens the attach menu; each item is its own action"
    >
      <PaperclipIcon />
    </button>
  );

  const items: MenuProps["items"] = keys.map((key) => {
    const Icon = ICONS[key];
    return {
      key,
      label: <span data-testid={`chat-attach-item-${key}`}>{t(LABELS[key])}</span>,
      icon: (
        <span
          style={{
            display: "inline-flex",
            width: CHAT_GEOMETRY.discIcon,
            height: CHAT_GEOMETRY.discIcon,
            color: "var(--stapel-brand)",
          }}
        >
          <Icon />
        </span>
      ),
    };
  });

  return (
    <>
      <ChatSkinStyle />
      {surface === "menu" ? (
        <Dropdown
          trigger={["click"]}
          placement="topLeft"
          open={open}
          onOpenChange={setOpen}
          disabled={gate.disabled}
          menu={{
            items,
            onClick: (info) => {
              choose(info.key as AttachMenuItemKey);
            },
          }}
          data-analytics="none"
          data-analytics-reason="each attach item is its own action"
        >
          {disc}
        </Dropdown>
      ) : (
        <>
          {disc}
          <SkinDialog
            open={open}
            onClose={() => {
              setOpen(false);
            }}
            surface="sheet"
            title={label}
            dismissLabel={t(STAPEL_UI_KEYS.dismiss)}
            data-testid="chat-attach-sheet"
          >
            <Flex vertical gap={spacing[1]}>
              {keys.map((key) => {
                const Icon = ICONS[key];
                return (
                  <button
                    key={key}
                    type="button"
                    className={`${chatClass.menuItem} ${chatClass.focusable}`}
                    onClick={() => {
                      choose(key);
                    }}
                    data-testid={`chat-attach-item-${key}`}
                    data-analytics="none"
                    data-analytics-reason="each attach item is its own action"
                  >
                    <Icon />
                    {t(LABELS[key])}
                  </button>
                );
              })}
            </Flex>
          </SkinDialog>
        </>
      )}
      <input
        ref={(node) => {
          inputs.current.photo = node;
        }}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={picked("photo")}
        data-testid="chat-attach-photo-input"
        data-analytics="none"
        data-analytics-reason="the system camera returns the pick; the send is the business action"
      />
      <input
        ref={(node) => {
          inputs.current.video = node;
        }}
        type="file"
        accept="video/*"
        capture="environment"
        hidden
        onChange={picked("video")}
        data-testid="chat-attach-video-input"
        data-analytics="none"
        data-analytics-reason="the system camera returns the pick; the send is the business action"
      />
      <input
        ref={(node) => {
          inputs.current.gallery = node;
        }}
        type="file"
        multiple
        accept={accept.gallery}
        hidden
        onChange={picked("gallery")}
        data-testid="chat-attach-media-input"
        data-analytics="none"
        data-analytics-reason="the system picker returns the pick; the send is the business action"
      />
      <input
        ref={(node) => {
          inputs.current.file = node;
        }}
        type="file"
        multiple
        accept={accept.file}
        hidden
        onChange={picked("file")}
        data-testid="chat-attach-file-input"
        data-analytics="none"
        data-analytics-reason="the system picker returns the pick; the send is the business action"
      />
    </>
  );
}
