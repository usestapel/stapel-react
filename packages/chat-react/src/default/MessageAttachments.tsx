/**
 * WHAT A BUBBLE'S ATTACHMENTS LOOK LIKE.
 *
 * Four arms, one per medium, and the arm is `type` — the registry name, which
 * IS the CDN's kind since 0.9.0 — never a sniff of the mime or the extension.
 *
 *   image / gif   the variant ladder, tier chosen from THIS element, with the
 *                 16px `preview_b64` as the blur placeholder underneath it
 *   video         the poster still, and a native player that loads on demand
 *   audio         the waveform image — which for a voice message IS the render,
 *                 there is no still to fall back to — plus play/pause and length
 *   file          no pixels exist for a PDF and none are invented: the
 *                 extension, the name, the size, and a link when there is one
 *
 * ── The no-layout-jump claim, and how it is kept ──────────────────────────
 *
 * Every arm reserves its box BEFORE anything loads. `preview_kind` is known
 * from `type` alone — so the shape is known while `preview_b64` is still null —
 * and the measured `aspect` replaces it the moment the CDN has probed the
 * asset. `<Image>` applies that rule for the two arms that go through it
 * (`PREVIEW_KIND_ASPECT`), and {@link reservedAspect} applies the same order to
 * the two that do not. A still with no geometry at all is deliberately
 * UNRESERVED: a photograph can be any shape, and a guessed box has to jump
 * twice — once to the wrong shape and once to the right one.
 *
 * ── No describe request, ever ─────────────────────────────────────────────
 *
 * stapel-chat resolves every key through `cdn.describe_many` inside the query
 * that fetched the messages, so the descriptors arrive WITH the thread. A
 * component that asked the CDN per bubble would undo the batch the backend was
 * built to provide, and would turn a page of thirty messages into thirty
 * requests. Nothing in this file talks to a network.
 *
 * ── A dead attachment costs the message nothing ───────────────────────────
 *
 * `meta_status` travels with every descriptor. `partial` and `missing` are
 * drawn as a muted note beside the medium, with the backend's own technical
 * `meta_reason` next to it the way core renders an error's technical half —
 * where an eye skips it and a support agent finds it. Ten attachments with one
 * broken ref still render ten.
 */
import { useCallback, useContext, useRef, useState } from "react";
import type { CSSProperties, ReactElement, ReactNode } from "react";
import { Flex, Typography } from "antd";
import { Image } from "@stapel/image";
import {
  actionAvailable,
  actionBlocked,
  STAPEL_UI_KEYS,
  useActionGate,
  useI18n,
  useT,
} from "@stapel/core";
import { SkinDialog } from "@stapel/tokens-antd/skin";
import { cssVar, radii, spacing } from "@stapel/tokens";
import type { Attachment } from "../api/types.js";
import {
  attachmentExtension,
  attachmentIdentity,
  attachmentMedium,
  attachmentToImage,
  attachmentUrl,
  isAnimated,
  readAttachments,
  reservedAspect,
} from "../model/attachments.js";
import { readLocation } from "../model/location.js";
import { LocationTile } from "./LocationTile.js";
import { CHAT_GEOMETRY, chatClass } from "./chatSkin.js";
import { FileIcon, PauseIcon, PlayIcon } from "./icons.js";
import { CHAT_I18N_KEYS } from "../i18n/keys.js";
import { ChatRuntimeContext } from "../model/context.js";

/**
 * The chat API base, when a runtime is mounted: `href` is a server path and is
 * resolved against it. A skin rendered outside `<ChatProvider>` (a catalogue
 * frame) resolves against the page instead.
 */
function useApiBase(): string | null {
  return useContext(ChatRuntimeContext)?.client.baseUrl ?? null;
}

/** How wide an attachment draws before the bubble constrains it. */
export const ATTACHMENT_MAX_WIDTH_PX = 320;

const ALT_KEY: Readonly<Record<string, string>> = {
  image: CHAT_I18N_KEYS.attachmentImageAlt,
  gif: CHAT_I18N_KEYS.attachmentGifAlt,
  video: CHAT_I18N_KEYS.attachmentVideoAlt,
  audio: CHAT_I18N_KEYS.attachmentAudioAlt,
};

function frameStyle(maxWidth: number | string, inBubble = false): CSSProperties {
  return {
    // The frame states its width: a bubble sized to its content has none to
    // lend a child that asks for 100%.
    width: maxWidth,
    maxWidth: "100%",
    // An element that declares its own width owns its own padding: measured
    // content-box, the document arm was wider than the column it sits in.
    boxSizing: "border-box",
    // Inside a media bubble the stack clips to the bubble's own corners.
    borderRadius: inBubble ? 0 : radii.md,
    overflow: "hidden",
    background: cssVar("surface-sunken"),
  };
}

/**
 * The length of a clip, or the fact that nobody measured it.
 *
 * `null` is NOT zero and the two are drawn differently on purpose: the backend
 * is explicit that "a zero-length voice message and an unmeasured one are
 * different facts", and a `0:00` printed under a clip that plays for nine
 * seconds is the client inventing the answer the server refused to invent.
 */
function clockOf(durationMs: number | null | undefined): string | null {
  if (typeof durationMs !== "number" || durationMs < 0) return null;
  const total = Math.round(durationMs / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes)}:${seconds < 10 ? "0" : ""}${String(seconds)}`;
}

/** Bytes, with the unit formatted for the locale the reader is in. */
export function sizeOf(bytes: number | null | undefined, locale: string): string | null {
  if (typeof bytes !== "number" || bytes < 0) return null;
  const units = ["B", "kB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const formatted = new Intl.NumberFormat(locale, {
    maximumFractionDigits: unit === 0 ? 0 : 1,
  }).format(value);
  return `${formatted} ${units[unit] ?? "B"}`;
}

/** How complete the snapshot is, when it is not complete. */
function MetaNote(props: { attachment: Attachment }): ReactElement | null {
  const t = useT();
  const status = props.attachment.meta_status;
  if (status !== "partial" && status !== "missing") return null;
  return (
    <Flex gap={spacing[2]} wrap align="center" data-testid="chat-attachment-meta">
      <Typography.Text type="secondary">
        {t(
          status === "partial"
            ? CHAT_I18N_KEYS.attachmentMetaPartial
            : CHAT_I18N_KEYS.attachmentMetaMissing
        )}
      </Typography.Text>
      {props.attachment.meta_reason == null ? null : (
        <Typography.Text type="secondary" code data-testid="chat-attachment-reason">
          {props.attachment.meta_reason}
        </Typography.Text>
      )}
    </Flex>
  );
}

/** The shape a picture or clip draws at: the reserved aspect, clamped to 0.6..2. */
function tileAspect(attachment: Attachment, fallback: number | null): number | null {
  const aspect = reservedAspect(attachment) ?? fallback;
  if (aspect === null) return null;
  return Math.min(CHAT_GEOMETRY.pictureMaxAspect, Math.max(CHAT_GEOMETRY.pictureMinAspect, aspect));
}

/** image / gif — the ladder (tier from slot x DPR), and the lightbox a tap opens. */
function Picture(props: {
  attachment: Attachment;
  maxWidth: number | string;
  inBubble: boolean;
}): ReactElement {
  const t = useT();
  const [open, setOpen] = useState(false);
  const image = attachmentToImage(props.attachment);
  const alt = t(ALT_KEY[props.attachment.type] ?? CHAT_I18N_KEYS.attachmentImageAlt);
  const aspect = tileAspect(props.attachment, null);

  return (
    <>
      {/* A BUTTON and not a div with onClick: opening the full picture is a
          real action, and a keyboard has to be able to take it. */}
      <button
        type="button"
        className={chatClass.focusable}
        onClick={() => {
          setOpen(true);
        }}
        aria-label={t(CHAT_I18N_KEYS.attachmentOpen)}
        style={{
          ...frameStyle(props.maxWidth, props.inBubble),
          padding: 0,
          border: "none",
          display: "block",
          cursor: "pointer",
          ...(aspect === null ? {} : { aspectRatio: String(aspect) }),
        }}
        data-testid="chat-attachment-image"
        data-animated={String(isAnimated(props.attachment))}
        data-analytics="none"
        data-analytics-reason="business action — host app wraps with its own tracked()"
      >
        <Image
          meta={image}
          alt={alt}
          fit="cover"
          style={{
            width: "100%",
            display: "block",
            // The clamped shape when the geometry is known; `<Image>` supplies
            // the shape `preview_kind` implies when it is not, and NOTHING for
            // a still whose geometry has not arrived — see the header.
            ...(aspect === null ? {} : { height: "100%", aspectRatio: String(aspect) }),
          }}
        />
      </button>
      <SkinDialog
        open={open}
        onClose={() => {
          setOpen(false);
        }}
        ariaLabel={alt}
        dismissLabel={t(STAPEL_UI_KEYS.dismiss)}
        width="min(90vw, 60rem)"
      >
        {/* `contain`, not `cover`: the whole point of opening it is to see all
            of it, and a lightbox that crops is a lightbox that hid the thing
            somebody tapped to look at. */}
        <Image
          meta={image}
          alt={alt}
          fit="contain"
          style={{ width: "100%", maxHeight: "80vh", display: "block" }}
        />
      </SkinDialog>
    </>
  );
}

/**
 * video — the poster with a play disc and the length; the player mounts on
 * the tap, so a thread with six clips pulls no video to draw six stills.
 */
function Clip(props: {
  attachment: Attachment;
  maxWidth: number | string;
  inBubble: boolean;
}): ReactElement {
  const t = useT();
  const { attachment } = props;
  const [playing, setPlaying] = useState(false);
  const poster = attachment.poster_url ?? undefined;
  const source = attachmentUrl(attachment, useApiBase());
  const aspect = tileAspect(attachment, 16 / 9) ?? 16 / 9;
  const clock = clockOf(attachment.duration_ms);
  const frame: CSSProperties = {
    ...frameStyle(props.maxWidth, props.inBubble),
    position: "relative",
    aspectRatio: String(aspect),
  };

  if (playing && source !== null) {
    return (
      <video
        controls
        autoPlay
        playsInline
        preload="auto"
        {...(poster === undefined ? {} : { poster })}
        src={source}
        aria-label={t(CHAT_I18N_KEYS.attachmentVideoAlt)}
        style={{ ...frame, display: "block" }}
        data-testid="chat-attachment-video-player"
      />
    );
  }
  return (
    <div style={frame} data-testid="chat-attachment-video">
      {poster === undefined ? null : (
        <img
          src={poster}
          alt={t(CHAT_I18N_KEYS.attachmentVideoAlt)}
          style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
          data-testid="chat-attachment-video-poster"
        />
      )}
      {clock === null ? null : (
        <span
          className={chatClass.badge}
          style={{ left: CHAT_GEOMETRY.mediaBadgeOffset, top: CHAT_GEOMETRY.mediaBadgeOffset }}
          data-testid="chat-attachment-video-duration"
        >
          {clock}
        </span>
      )}
      {source === null ? null : (
        <button
          type="button"
          className={`${chatClass.playDisc} ${chatClass.focusable}`}
          style={{
            position: "absolute",
            left: "50%",
            top: "50%",
            transform: "translate(-50%, -50%)",
          }}
          onClick={() => {
            setPlaying(true);
          }}
          aria-label={t(CHAT_I18N_KEYS.attachmentPlayVideo)}
          data-testid="chat-attachment-video-play"
          data-analytics="none"
          data-analytics-reason="business action — host app wraps with its own tracked()"
        >
          <PlayIcon />
        </button>
      )}
    </div>
  );
}

/**
 * The height a voice row is reserved at, in CSS pixels, whatever has loaded.
 *
 * The strip's 4:1 box already fixes the row's height ONCE the row has a
 * width; this is the floor underneath it, so a bubble that has not been laid
 * out yet, a strip that never arrives (`meta_status: "missing"`) and a strip
 * that does all draw the same row.
 */
export const VOICE_ROW_MIN_HEIGHT_PX = 48;

/**
 * audio — a 40 play disc, the waveform the CDN rendered with the playhead
 * drawn over it, and the length under it on the left; the bubble's time and
 * ticks sit on the same line at the right.
 *
 * The element is a real `<audio>` with no `controls`: the browser's control
 * bar would dwarf the strip. The playhead's denominator is the server's
 * measured length when there is one and the element's decoded duration
 * otherwise — so an unmeasured clip still shows progress once it plays, and
 * the sentence that says nobody measured it stays until then.
 */
function Voice(props: { attachment: Attachment }): ReactElement {
  const t = useT();
  const { attachment } = props;
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [positionMs, setPositionMs] = useState(0);
  const [decodedMs, setDecodedMs] = useState<number | null>(null);
  const source = attachmentUrl(attachment, useApiBase());
  const measuredMs =
    typeof attachment.duration_ms === "number" && attachment.duration_ms > 0
      ? attachment.duration_ms
      : null;
  const totalMs = measuredMs ?? decodedMs;
  const clock = clockOf(measuredMs ?? attachment.duration_ms);
  const strip = attachment.preview_b64;
  const fraction =
    totalMs === null || totalMs <= 0 ? 0 : Math.min(1, Math.max(0, positionMs / totalMs));
  const percent = Math.round(fraction * 100);
  // No URL to play is a FACT about this deployment's CDN: the waveform and
  // the length still draw, and only the playing is refused, with its reason.
  const gate = useActionGate(
    source === null ? actionBlocked(CHAT_I18N_KEYS.attachmentNoLink) : actionAvailable()
  );

  const toggle = useCallback((): void => {
    const element = audio.current;
    if (element === null) return;
    if (element.paused) {
      void element.play().catch(() => {
        // Autoplay policy, a decode failure, a source that 404s: not playing.
        setPlaying(false);
      });
    } else {
      element.pause();
    }
  }, []);

  const elapsed = clockOf(positionMs) ?? "0:00";

  return (
    <Flex vertical gap={spacing[1]} data-testid="chat-attachment-audio">
      <Flex
        align="center"
        gap={CHAT_GEOMETRY.recordGap}
        style={{ width: CHAT_GEOMETRY.voiceWidth, maxWidth: "100%", minHeight: VOICE_ROW_MIN_HEIGHT_PX }}
        data-testid="chat-attachment-audio-row"
      >
        <button
          type="button"
          className={`${chatClass.playDisc} ${chatClass.focusable}`}
          disabled={gate.disabled}
          onClick={toggle}
          aria-label={t(playing ? CHAT_I18N_KEYS.attachmentPause : CHAT_I18N_KEYS.attachmentPlay)}
          aria-pressed={playing}
          data-testid="chat-attachment-audio-toggle"
          data-analytics="none"
          data-analytics-reason="business action — host app wraps with its own tracked()"
        >
          {playing ? <PauseIcon /> : <PlayIcon />}
        </button>
        <Flex vertical style={{ flex: 1, minWidth: 0 }}>
          {/* The strip's box is reserved whether or not the bytes are here:
              the shape follows from `preview_kind`, which follows from `type`. */}
          <div
            style={{ width: "100%", aspectRatio: "4", maxHeight: CHAT_GEOMETRY.playDisc - 8, position: "relative" }}
            role="progressbar"
            aria-label={t(CHAT_I18N_KEYS.attachmentProgress)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            data-testid="chat-attachment-progress"
          >
            {strip == null ? null : (
              <img
                src={strip}
                alt={t(CHAT_I18N_KEYS.attachmentAudioAlt)}
                style={{ width: "100%", height: "100%", objectFit: "fill", display: "block" }}
                data-testid="chat-attachment-waveform"
              />
            )}
            <div
              aria-hidden="true"
              style={{
                position: "absolute",
                insetBlock: 0,
                insetInlineStart: 0,
                width: `${String(percent)}%`,
                background: cssVar("brand"),
                opacity: 0.25,
                pointerEvents: "none",
              }}
              data-testid="chat-attachment-playhead"
            />
          </div>
          <Typography.Text type="secondary" style={{ fontSize: "var(--stapel-font-size-xs)" }} data-testid="chat-attachment-duration">
            {clock === null
              ? t(CHAT_I18N_KEYS.attachmentDurationUnmeasured)
              : playing || positionMs > 0
                ? `${elapsed} / ${clock}`
                : clock}
          </Typography.Text>
        </Flex>
      </Flex>
      {gate.reason === null ? null : (
        <Typography.Text type="secondary" data-testid="chat-attachment-no-link">
          {gate.reason}
        </Typography.Text>
      )}
      {source === null ? null : (
        <audio
          ref={audio}
          src={source}
          preload="none"
          onPlay={() => {
            setPlaying(true);
          }}
          onPause={() => {
            setPlaying(false);
          }}
          onEnded={() => {
            setPlaying(false);
            setPositionMs(0);
          }}
          onTimeUpdate={(event) => {
            setPositionMs(Math.round(event.currentTarget.currentTime * 1000));
          }}
          onLoadedMetadata={(event) => {
            // The element's decoded length — the denominator for a clip the
            // server never measured; never written over the server's number.
            const seconds = event.currentTarget.duration;
            if (Number.isFinite(seconds) && seconds > 0) {
              setDecodedMs(Math.round(seconds * 1000));
            }
          }}
          data-testid="chat-attachment-audio-element"
        />
      )}
      <MetaNote attachment={attachment} />
    </Flex>
  );
}

/** How many trailing characters of a file name stay visible past the ellipsis. */
const NAME_TAIL = 8;

/**
 * A name cut in the middle: the head shrinks with an ellipsis, the tail (the
 * extension and the last characters) always shows. The text content is the
 * whole name.
 */
function MiddleEllipsis(props: { readonly text: string; readonly testId: string }): ReactElement {
  const cut = Math.max(0, props.text.length - NAME_TAIL);
  return (
    <span
      style={{ display: "flex", minWidth: 0, whiteSpace: "nowrap" }}
      data-testid={props.testId}
    >
      <span style={{ overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 }}>
        {props.text.slice(0, cut)}
      </span>
      <span style={{ flex: "none" }}>{props.text.slice(cut)}</span>
    </span>
  );
}

/** file — a type disc, the name cut in the middle, the size; the row downloads. */
function Document(props: {
  attachment: Attachment;
  maxWidth: number | string;
  meta?: ReactNode;
}): ReactElement {
  const t = useT();
  const { locale } = useI18n();
  const { attachment } = props;
  const ext = attachmentExtension(attachment);
  const size = sizeOf(attachment.bytes, locale);
  const href = attachmentUrl(attachment, useApiBase());
  const name = attachment.name ?? t(CHAT_I18N_KEYS.attachmentDocument);
  const row = (
    <Flex align="center" gap={CHAT_GEOMETRY.recordGap} style={{ minWidth: 0 }}>
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          flex: "none",
          width: CHAT_GEOMETRY.fileDisc,
          height: CHAT_GEOMETRY.fileDisc,
          borderRadius: "50%",
          background: cssVar("brand"),
          color: cssVar("text-on-accent"),
          fontSize: "var(--stapel-font-size-xs)",
          fontWeight: 600,
        }}
        aria-hidden={ext === "" ? "true" : undefined}
      >
        {ext === "" ? (
          <span style={{ display: "inline-flex", width: CHAT_GEOMETRY.discIcon, height: CHAT_GEOMETRY.discIcon }}>
            <FileIcon />
          </span>
        ) : (
          <span data-testid="chat-attachment-ext">{ext}</span>
        )}
      </span>
      <span style={{ display: "flex", flexDirection: "column", minWidth: 0, flex: 1 }}>
        <MiddleEllipsis text={name} testId="chat-attachment-name" />
        {size === null && props.meta === undefined ? null : (
          // The size line: the size at the start, the message's time at the end.
          <span style={{ display: "flex", alignItems: "center", gap: spacing[2], minWidth: 0 }}>
            {size === null ? null : (
              <Typography.Text
                type="secondary"
                style={{ fontSize: "var(--stapel-font-size-xs)" }}
                data-testid="chat-attachment-size"
              >
                {size}
              </Typography.Text>
            )}
            {props.meta}
          </span>
        )}
      </span>
    </Flex>
  );
  return (
    <Flex
      vertical
      gap={spacing[1]}
      style={{ width: CHAT_GEOMETRY.mapWidth, maxWidth: props.maxWidth, minWidth: 0 }}
      data-testid="chat-attachment-file"
    >
      {href === null ? (
        row
      ) : (
        <a
          href={href}
          download={attachment.name ?? true}
          target="_blank"
          rel="noreferrer"
          className={`${chatClass.tileButton} ${chatClass.focusable}`}
          aria-label={t(CHAT_I18N_KEYS.attachmentDownloadName, { name })}
          data-testid="chat-attachment-download"
          data-analytics="none"
          data-analytics-reason="business action — host app wraps with its own tracked()"
        >
          {row}
        </a>
      )}
      {href === null ? (
        /* No `href` and no ladder: the absence is stated rather than a link
           built out of the opaque key. */
        <Typography.Text type="secondary" data-testid="chat-attachment-no-link">
          {t(CHAT_I18N_KEYS.attachmentNoLink)}
        </Typography.Text>
      ) : null}
      <MetaNote attachment={attachment} />
    </Flex>
  );
}

export interface MessageAttachmentsProps {
  /** The message whose descriptors to draw. */
  readonly message: Parameters<typeof readAttachments>[0];
  /** Width a picture or clip draws at. Default {@link ATTACHMENT_MAX_WIDTH_PX}. */
  readonly maxWidth?: number | string;
  /**
   * Drawn edge to edge inside a media bubble: the frames lose their own
   * corners and the stack takes the bubble's. Default false.
   */
  readonly inBubble?: boolean;
  /** A caption follows the stack (its bottom corners square off). */
  readonly captioned?: boolean;
  /**
   * The message's time and ticks, drawn at the end of a lone document's size
   * line. Ignored for any other shape.
   */
  readonly meta?: ReactNode;
}

/** Whether every attachment draws edge to edge: pictures, clips and map points. */
export function isMediaAttachment(attachment: Attachment): boolean {
  const medium = attachmentMedium(attachment);
  return medium === "image" || medium === "video" || medium === "location";
}

/**
 * Every attachment on one message, each by its own medium.
 *
 * Renders nothing at all for a message with none — including a TOMBSTONE,
 * whose `attachments` the server empties along with its body, so a deleted
 * message cannot leave its pictures behind.
 */
export function MessageAttachments(
  props: MessageAttachmentsProps
): ReactElement | null {
  const attachments = readAttachments(props.message);
  if (attachments.length === 0) return null;
  const maxWidth = props.maxWidth ?? ATTACHMENT_MAX_WIDTH_PX;
  const inBubble = props.inBubble === true;
  const allMedia = attachments.every(isMediaAttachment);
  return (
    <Flex
      vertical
      gap={allMedia ? CHAT_GEOMETRY.pictureGap : spacing[2]}
      className={inBubble ? chatClass.mediaStack : undefined}
      data-captioned={inBubble ? String(props.captioned === true) : undefined}
      data-testid="chat-attachments"
    >
      {attachments.map((attachment, index) => {
        // Keyed on the CDN reference: it is the identity of the thing being
        // drawn, and an index key would re-use a video's element for the
        // picture that took its place.
        const key = attachmentIdentity(attachment, index);
        switch (attachmentMedium(attachment)) {
          case "image":
            return <Picture key={key} attachment={attachment} maxWidth={maxWidth} inBubble={inBubble} />;
          case "video":
            return <Clip key={key} attachment={attachment} maxWidth={maxWidth} inBubble={inBubble} />;
          case "audio":
            return <Voice key={key} attachment={attachment} />;
          case "location": {
            const point = readLocation(attachment);
            return point === null ? null : <LocationTile key={key} point={point} />;
          }
          case "file":
            return (
              <Document
                key={key}
                attachment={attachment}
                maxWidth={maxWidth}
                {...(props.meta !== undefined && attachments.length === 1 ? { meta: props.meta } : {})}
              />
            );
        }
      })}
    </Flex>
  );
}
