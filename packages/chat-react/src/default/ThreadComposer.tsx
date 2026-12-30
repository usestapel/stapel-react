/**
 * THE THREAD COMPOSER: the pill, the attach menu, the voice gestures, and the
 * confirm step every pick goes through before anything is sent.
 *
 * Nothing leaves without a preview: a picture opens full size with a caption
 * field (and an Edit button when the host plugged an editor in), a clip shows
 * its first frame, a document its row, a location its map — each with Cancel
 * and Send. Send is the message: it goes to the outbox with its files and the
 * caption, uploads there, and the composer is free. The caption field keeps
 * the composer keymap (`@stapel/core/dom`): Enter is Send, Ctrl/⌘/Shift+Enter
 * break the line. Voice keeps its own
 * gesture flow: the release is the confirmation.
 */
import { lazy, Suspense, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactElement, ReactNode } from "react";
import { Button, Flex, Input, Typography } from "antd";
import { STAPEL_UI_KEYS, useI18n, useT } from "@stapel/core";
import { handleComposerKeyDown } from "@stapel/core/dom";
import {
  defineScenario,
  isGranted,
  PermissionKinds,
  usePermissionRequest,
  usePromptHostAttached,
} from "@stapel/permissions-react";
import type { PermissionScenario } from "@stapel/permissions-react";
import { SkinDialog } from "@stapel/tokens-antd/skin";
import { spacing } from "@stapel/tokens-antd";
import type { MessageComposerBag } from "../headless/MessageComposer.js";
import type { AttachmentDraftBag } from "../headless/useAttachmentDraft.js";
import { CHAT_I18N_KEYS } from "../i18n/keys.js";
import { locationDescriptor, pointFromPosition } from "../model/location.js";
import type { LocationPoint } from "../model/location.js";
import { useSendMessage } from "../model/mutations.js";
import { ChatPersonContext } from "../model/sendBook.js";
import { AttachMenu } from "./AttachMenu.js";
import type { AttachMenuItemKey } from "./AttachMenu.js";
import { PillComposer } from "./Composer.js";
import type { PillComposerProps } from "./Composer.js";
import { StaticMap } from "./LocationTile.js";
import { sizeOf } from "./MessageAttachments.js";
import { useVoiceComposer } from "./VoiceComposer.js";
import { CHAT_GEOMETRY } from "./chatSkin.js";
import { FileIcon } from "./icons.js";

/** The ask before a point is shared: the layer's sheet, then the browser. */
export const CHAT_LOCATION_SCENARIO: PermissionScenario = defineScenario({
  id: "chat.share_location",
  kind: PermissionKinds.geolocation,
  purpose: "essential",
  texts: "chat.share_location",
});

/** What a host's image editor receives. */
export interface ImageEditorSlotProps {
  /** The picked picture, as picked. */
  readonly source: File;
  /** The edited picture, and the editor's own record of what it did. */
  readonly onDone: (result: { readonly blob: Blob; readonly edit: unknown }) => void;
  /** Back to the preview with the source unchanged. */
  readonly onCancel: () => void;
}

/** Renders the host's editor inside the picture preview. Absent: no Edit button. */
export type ImageEditorSlot = (props: ImageEditorSlotProps) => ReactNode;

/** `@stapel/image/editor`, fetched the first time Edit is pressed. */
const LazyImageEditor = lazy(() =>
  import("@stapel/image/editor").then((module) => ({ default: module.ImageEditor }))
);

/**
 * The default skin's editor: `@stapel/image/editor`'s `<ImageEditor>`, loaded
 * on demand so the chat bundle does not carry it until someone edits. An
 * unchanged result hands back the source.
 */
export const defaultImageEditor: ImageEditorSlot = (props) => (
  <Suspense fallback={<span data-testid="chat-preview-editor-loading" />}>
    {/* The editor fills its box; the sheet gives it most of the screen. */}
    <div style={{ height: "70vh", display: "flex", flexDirection: "column" }}>
    <LazyImageEditor
      source={props.source}
      onDone={(result) => {
        props.onDone({ blob: result.changed ? result.blob : props.source, edit: result.edit });
      }}
      onCancel={props.onCancel}
      data-testid="chat-image-editor"
    />
    </div>
  </Suspense>
);

/** Sharing a point. */
export interface ChatLocationOptions {
  /**
   * Reads the position once permission is granted. Default: one
   * `getCurrentPosition` reusing a fix up to two minutes old (the one the
   * permission request itself produced).
   */
  readonly getPosition?: () => Promise<LocationPoint>;
}

function browserPosition(): Promise<LocationPoint> {
  return new Promise((resolve, reject) => {
    const geo = typeof navigator === "undefined" ? undefined : navigator.geolocation;
    if (geo === undefined) {
      reject(new Error("geolocation unavailable"));
      return;
    }
    geo.getCurrentPosition(
      (position) => {
        resolve(pointFromPosition(position));
      },
      (error) => {
        reject(new Error(error.message));
      },
      { enableHighAccuracy: false, timeout: 15_000, maximumAge: 120_000 }
    );
  });
}

/** Posts the message once the draft's uploads settle; `arm()` after staging. */
export function useSendWhenSettled(draft: AttachmentDraftBag | null, send: () => void): () => void {
  const [armed, setArmed] = useState(false);
  const hasAttachments = draft?.hasAttachments ?? false;
  const settled = draft?.settled.available ?? false;
  useEffect(() => {
    if (!armed) return;
    if (!hasAttachments) {
      setArmed(false);
      return;
    }
    if (settled) {
      setArmed(false);
      send();
    }
  }, [armed, hasAttachments, settled, send]);
  return useCallback(() => {
    setArmed(true);
  }, []);
}

type Pending =
  | { readonly kind: "files"; readonly files: readonly File[]; readonly source: AttachMenuItemKey }
  | { readonly kind: "location"; readonly point: LocationPoint };

function useObjectUrl(file: Blob | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (file === null || typeof URL.createObjectURL !== "function") {
      setUrl(null);
      return;
    }
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => {
      URL.revokeObjectURL(next);
    };
  }, [file]);
  return url;
}

function PicturePreview(props: { readonly file: File }): ReactElement {
  const url = useObjectUrl(props.file);
  return url === null ? (
    <span style={{ display: "block", minHeight: CHAT_GEOMETRY.mapHeight }} />
  ) : (
    <img
      src={url}
      alt={props.file.name}
      style={{ display: "block", maxWidth: "100%", maxHeight: "60vh", margin: "0 auto", objectFit: "contain" }}
      data-testid="chat-preview-picture"
    />
  );
}

function ClipPreview(props: { readonly file: File }): ReactElement {
  const url = useObjectUrl(props.file);
  return url === null ? (
    <span style={{ display: "block", minHeight: CHAT_GEOMETRY.mapHeight }} />
  ) : (
    <video
      src={`${url}#t=0.1`}
      preload="metadata"
      muted
      playsInline
      style={{ display: "block", maxWidth: "100%", maxHeight: "60vh", margin: "0 auto" }}
      data-testid="chat-preview-video"
    />
  );
}

function FileRowPreview(props: { readonly file: File }): ReactElement {
  const { locale } = useI18n();
  return (
    <Flex align="center" gap={spacing[3]} data-testid="chat-preview-file">
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          flex: "none",
          width: CHAT_GEOMETRY.fileDisc,
          height: CHAT_GEOMETRY.fileDisc,
          borderRadius: "50%",
          background: "var(--stapel-brand)",
          color: "var(--stapel-text-on-accent)",
        }}
      >
        <span style={{ display: "inline-flex", width: CHAT_GEOMETRY.discIcon, height: CHAT_GEOMETRY.discIcon }}>
          <FileIcon />
        </span>
      </span>
      <span style={{ minWidth: 0, display: "flex", flexDirection: "column" }}>
        <Typography.Text ellipsis={{ tooltip: false }}>{props.file.name}</Typography.Text>
        <Typography.Text type="secondary">{sizeOf(props.file.size, locale)}</Typography.Text>
      </span>
    </Flex>
  );
}

function isPicture(file: File): boolean {
  return file.type.startsWith("image/");
}

function isClip(file: File): boolean {
  return file.type.startsWith("video/");
}

/** The confirm step. */
export function AttachPreview(props: {
  readonly pending: Pending | null;
  readonly caption: string;
  readonly onCaption: (next: string) => void;
  readonly onCancel: () => void;
  readonly onSend: (files: readonly File[]) => void;
  readonly onSendLocation: (point: LocationPoint) => void;
  readonly renderImageEditor?: ImageEditorSlot;
}): ReactElement {
  const t = useT();
  const { pending } = props;
  const [files, setFiles] = useState<readonly File[]>([]);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    setFiles(pending?.kind === "files" ? pending.files : []);
    setEditing(false);
  }, [pending]);

  const first = files[0] ?? null;
  const pictures = files.length > 0 && files.every(isPicture);
  const clips = !pictures && files.length > 0 && files.every((file) => isPicture(file) || isClip(file));
  const editable = pictures && files.length === 1 && props.renderImageEditor !== undefined;

  const body: ReactNode = (() => {
    if (pending === null) return null;
    if (pending.kind === "location") {
      return (
        <Flex justify="center">
          <span
            style={{
              borderRadius: CHAT_GEOMETRY.bubbleRadius,
              overflow: "hidden",
              display: "block",
              width: "100%",
              maxWidth: CHAT_GEOMETRY.mapWidth * 1.4,
            }}
            data-testid="chat-preview-location"
          >
            <StaticMap point={pending.point} width={CHAT_GEOMETRY.mapWidth * 1.4} height={CHAT_GEOMETRY.mapHeight * 1.4} />
          </span>
        </Flex>
      );
    }
    if (first === null) return null;
    if (editing && props.renderImageEditor !== undefined) {
      return props.renderImageEditor({
        source: first,
        onDone: (result) => {
          const type = result.blob.type !== "" ? result.blob.type : first.type;
          setFiles([new File([result.blob], first.name, { type })]);
          setEditing(false);
        },
        onCancel: () => {
          setEditing(false);
        },
      });
    }
    const more =
      files.length > 1 ? (
        <Typography.Text type="secondary" data-testid="chat-preview-more">
          {t(CHAT_I18N_KEYS.previewMore, { count: files.length - 1 })}
        </Typography.Text>
      ) : null;
    if (pictures) {
      return (
        <Flex vertical gap={spacing[2]}>
          <PicturePreview file={first} />
          {more}
        </Flex>
      );
    }
    if (clips) {
      return (
        <Flex vertical gap={spacing[2]}>
          {isClip(first) ? <ClipPreview file={first} /> : <PicturePreview file={first} />}
          {more}
        </Flex>
      );
    }
    return (
      <Flex vertical gap={spacing[2]}>
        {files.map((file, index) => (
          <FileRowPreview key={`${file.name}:${String(index)}`} file={file} />
        ))}
      </Flex>
    );
  })();

  const send = (): void => {
    if (pending === null) return;
    if (pending.kind === "location") props.onSendLocation(pending.point);
    else props.onSend(files);
  };

  const footer =
    pending === null || editing ? null : (
      <Flex vertical gap={spacing[2]}>
        {pending.kind === "files" && (pictures || clips) ? (
          <Input.TextArea
            value={props.caption}
            onChange={(event) => {
              props.onCaption(event.target.value);
            }}
            onKeyDown={(event) => {
              handleComposerKeyDown(event, { onSend: send, onChange: props.onCaption });
            }}
            placeholder={t(CHAT_I18N_KEYS.previewCaption)}
            aria-label={t(CHAT_I18N_KEYS.previewCaption)}
            autoSize={{ minRows: 1, maxRows: 4 }}
            data-testid="chat-preview-caption"
            data-analytics="none"
            data-analytics-reason="business action — host app wraps with its own tracked()"
          />
        ) : null}
        <Flex justify="flex-end" gap={spacing[2]}>
          {editable ? (
            <Button
              onClick={() => {
                setEditing(true);
              }}
              data-testid="chat-preview-edit"
              data-analytics="none"
              data-analytics-reason="opens the host's editor; the send is the business action"
            >
              {t(CHAT_I18N_KEYS.previewEdit)}
            </Button>
          ) : null}
          <Button
            onClick={props.onCancel}
            data-testid="chat-preview-cancel"
            data-analytics="none"
            data-analytics-reason="dismisses the preview; nothing is sent"
          >
            {t(CHAT_I18N_KEYS.previewCancel)}
          </Button>
          <Button
            type="primary"
            onClick={send}
            data-testid="chat-preview-send"
            data-analytics="none"
            data-analytics-reason="business action — host app wraps with its own tracked()"
          >
            {t(CHAT_I18N_KEYS.previewSend)}
          </Button>
        </Flex>
      </Flex>
    );

  return (
    <SkinDialog
      open={pending !== null}
      onClose={props.onCancel}
      title={t(pending?.kind === "location" ? CHAT_I18N_KEYS.previewLocationTitle : CHAT_I18N_KEYS.previewTitle)}
      dismissLabel={t(STAPEL_UI_KEYS.dismiss)}
      footer={footer}
      data-testid="chat-preview"
    >
      {body}
    </SkinDialog>
  );
}

/** Location sharing: offered only when the deployment allows it AND a rationale can be shown. */
function useLocationShare(
  enabled: boolean,
  options: ChatLocationOptions,
  onPoint: (point: LocationPoint) => void,
  onError: (key: string) => void
): (() => void) | undefined {
  const wired = usePromptHostAttached();
  const permission = usePermissionRequest(CHAT_LOCATION_SCENARIO);
  const getPosition = options.getPosition ?? browserPosition;
  const start = useCallback(() => {
    void (async () => {
      const outcome = await permission.request();
      if (!isGranted(outcome)) {
        if (outcome.type === "denied") onError(CHAT_I18N_KEYS.attachLocationDenied);
        return;
      }
      try {
        onPoint(await getPosition());
      } catch {
        onError(CHAT_I18N_KEYS.attachLocationFailed);
      }
    })();
  }, [permission, getPosition, onPoint, onError]);
  return enabled && wired ? start : undefined;
}

export interface ThreadComposerProps {
  readonly bag: MessageComposerBag;
  readonly common: Omit<PillComposerProps, "bag" | "attach" | "mic" | "recording" | "hint">;
  readonly conversationId: string;
  readonly replyToId: string | null;
  /** Voice on, with its length limit; null: no mic. */
  readonly voiceMaxMs: number | null;
  /** The deployment's `LOCATION_ATTACHMENTS`, and how to read a position. */
  readonly location: ChatLocationOptions | null;
  readonly renderImageEditor?: ImageEditorSlot;
}

/** The composer with its attach flow; the panel's default. */
export function ThreadComposer(props: ThreadComposerProps): ReactElement {
  const t = useT();
  const { bag } = props;
  const draft = bag.attachments;
  const [pending, setPending] = useState<Pending | null>(null);
  const [caption, setCaption] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const arm = useSendWhenSettled(draft, bag.send);
  const sendMessage = useSendMessage(props.conversationId);
  const onPoint = useCallback((point: LocationPoint) => {
    setNotice(null);
    setPending({ kind: "location", point });
  }, []);
  const onError = useCallback((key: string) => {
    setNotice(key);
  }, []);
  const shareLocation = useLocationShare(props.location !== null, props.location ?? {}, onPoint, onError);

  const open = (files: readonly File[], source: AttachMenuItemKey): void => {
    setNotice(null);
    setCaption(bag.value);
    setPending({ kind: "files", files, source });
  };
  const close = (): void => {
    setPending(null);
  };
  // What is about to be sent belongs to the person who chose it.
  const person = useContext(ChatPersonContext);
  const [chooser, setChooser] = useState(person);
  if (person !== null && person !== chooser) {
    setChooser(person);
    if (chooser !== null) {
      setPending(null);
      setCaption("");
    }
  }

  const attach =
    draft === null && shareLocation === undefined ? null : (
      <AttachMenu
        draft={draft}
        onPick={open}
        {...(shareLocation === undefined ? {} : { onLocation: shareLocation })}
      />
    );
  const hint = notice === null ? null : (
    <Typography.Text type="danger" data-testid="chat-location-failed">
      {t(notice)}
    </Typography.Text>
  );
  const preview = (
    <AttachPreview
      pending={pending}
      caption={caption}
      onCaption={setCaption}
      onCancel={close}
      onSend={(files) => {
        if (draft === null) return;
        setPending(null);
        if (bag.sendFiles?.(files, { body: caption }) === true) return;
        // Not taken: it stays in the box, which says why.
        draft.add(files);
        bag.setValue(caption);
        arm();
      }}
      onSendLocation={(point) => {
        setPending(null);
        sendMessage.mutate({
          body: "",
          attachments: [locationDescriptor(point)],
          ...(props.replyToId === null ? {} : { replyTo: props.replyToId }),
        });
      }}
      {...(props.renderImageEditor === undefined ? {} : { renderImageEditor: props.renderImageEditor })}
    />
  );
  const base = { ...props.common, bag, attach };
  return (
    <>
      {props.voiceMaxMs === null || draft === null ? (
        <PillComposer {...base} mic={null} recording={null} hint={hint} />
      ) : (
        <VoicePill base={base} draft={draft} maxMs={props.voiceMaxMs} extraHint={hint} />
      )}
      {preview}
    </>
  );
}

function VoicePill(props: {
  readonly base: Omit<PillComposerProps, "mic" | "recording" | "hint">;
  readonly draft: AttachmentDraftBag;
  readonly maxMs: number;
  readonly extraHint: ReactNode;
}): ReactElement {
  const voice = useVoiceComposer({
    draft: props.draft,
    send: props.base.bag.send,
    ...(props.base.bag.sendFiles === undefined ? {} : { sendFiles: props.base.bag.sendFiles }),
    maxMs: props.maxMs,
    availability: props.draft.canAdd,
  });
  const hint = useMemo(
    () => (voice.hint === null ? props.extraHint : voice.hint),
    [voice.hint, props.extraHint]
  );
  return <PillComposer {...props.base} mic={() => voice.mic} recording={voice.bar} hint={hint} />;
}
