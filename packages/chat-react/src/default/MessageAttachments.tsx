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
 * `meta_status` travels with every descriptor. What it means to a person is
 * one sentence (`attachmentNoticeKey`), drawn beside a voice note or a document
 * and inside the frame of a picture or a clip that has nothing to show. The
 * backend's `meta_reason` is a code: it goes to `data-reason` and never to the
 * screen. Ten attachments with one broken ref still render ten.
 */
import { useCallback, useRef, useState } from "react";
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
  attachmentClock,
  attachmentNoticeKey,
  attachmentSource,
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
import { useApiBase } from "./useApiBase.js";
import { useMediaRecovery } from "./useMediaRecovery.js";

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

/** What there is to say about an attachment, when there is something. */
function MetaNote(props: {
  attachment: Attachment;
  linked: boolean;
  /** Leave a line under it for the message's time. */
  roomForTime?: boolean;
}): ReactElement | null {
  const t = useT();
  const key = attachmentNoticeKey(props.attachment, props.linked);
  if (key === null) return null;
  return (
    <Typography.Text
      type="secondary"
      style={{ paddingBottom: props.roomForTime === true ? spacing[4] : 0 }}
      data-testid={props.linked ? "chat-attachment-meta" : "chat-attachment-no-link"}
      data-reason={props.attachment.meta_reason ?? undefined}
    >
      {t(key)}
    </Typography.Text>
  );
}

/**
 * A picture or a clip with nothing to open: its frame, the preview when there
 * is one, and the reason in words. One that is on its way out has no link to
 * miss, so it only says what it is, and only when there is nothing to see.
 */
function LinklessFrame(props: {
  attachment: Attachment;
  maxWidth: number | string;
  inBubble: boolean;
  unsent: boolean;
  testId: string;
  aspect: number | null;
  /** The preview or the poster, or null when there are no pixels at all. */
  children: ReactNode;
}): ReactElement {
  const t = useT();
  const { attachment, unsent } = props;
  const alt = ALT_KEY[attachment.type] ?? CHAT_I18N_KEYS.attachmentImageAlt;
  const key = unsent
    ? props.children === null
      ? alt
      : null
    : (attachmentNoticeKey(attachment, false) ?? CHAT_I18N_KEYS.attachmentNoLink);
  return (
    <div
      style={{
        ...frameStyle(props.maxWidth, props.inBubble),
        position: "relative",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        minHeight: CHAT_GEOMETRY.mapHeight,
        ...(props.aspect === null ? {} : { aspectRatio: String(props.aspect) }),
      }}
      data-testid={props.testId}
      data-linked="false"
    >
      {props.children === null ? null : (
        <div style={{ position: "absolute", inset: 0 }}>{props.children}</div>
      )}
      {key === null ? null : (
        <span
          style={{
            position: "relative",
            // Room under it for the time and the ticks.
            margin: `${String(spacing[6])}px ${String(spacing[3])}px`,
            padding: `${String(spacing[1])}px ${String(spacing[2])}px`,
            borderRadius: radii.sm,
            background: cssVar("surface-raised"),
            color: cssVar("text"),
            fontSize: "var(--stapel-font-size-sm)",
            textAlign: "center",
            overflowWrap: "anywhere",
          }}
          data-testid={unsent ? "chat-attachment-unsent" : "chat-attachment-no-link"}
          data-reason={attachment.meta_reason ?? undefined}
        >
          {t(key)}
        </span>
      )}
    </div>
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
  unsent: boolean;
}): ReactElement {
  const t = useT();
  const [open, setOpen] = useState(false);
  const image = attachmentToImage(props.attachment, useApiBase());
  const alt = t(ALT_KEY[props.attachment.type] ?? CHAT_I18N_KEYS.attachmentImageAlt);
  const aspect = tileAspect(props.attachment, null);

  // A picture read from the person's own disk has no measured shape, which
  // `<Image>` needs to choose a rung: the frame gives it one.
  const local = props.unsent && aspect === null && image.url !== "";
  if (image.url === "" || local) {
    return (
      <LinklessFrame {...props} aspect={aspect} testId="chat-attachment-image">
        {local ? (
          <img src={image.url} alt={alt} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
        ) : image.preview_b64 == null ? null : (
          <Image meta={image} alt={alt} fit="cover" style={{ width: "100%", height: "100%", display: "block" }} />
        )}
      </LinklessFrame>
    );
  }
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

/** A file the player gave up on, in words, with the file itself to take. */
function PlayFailed(props: { attachment: Attachment }): ReactElement {
  const t = useT();
  const href = attachmentUrl(props.attachment, useApiBase());
  return (
    <span data-testid="chat-attachment-play-failed" role="status">
      <Typography.Text type="secondary">{t(CHAT_I18N_KEYS.attachmentPlayFailed)}</Typography.Text>
      {href === null ? null : (
        <>
          {" "}
          <Typography.Link
            href={href}
            download={props.attachment.name ?? true}
            target="_blank"
            rel="noreferrer"
            data-testid="chat-attachment-play-failed-download"
            data-analytics="none"
            data-analytics-reason="business action — host app wraps with its own tracked()"
          >
            {t(CHAT_I18N_KEYS.attachmentDownload)}
          </Typography.Link>
        </>
      )}
    </span>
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
  unsent: boolean;
}): ReactElement {
  const t = useT();
  const { attachment } = props;
  const [playing, setPlaying] = useState(false);
  const base = useApiBase();
  const poster = attachmentToImage(attachment, base).poster_url || undefined;
  const source = attachmentSource(attachment, base);
  const media = useMediaRecovery(source);
  const aspect = tileAspect(attachment, 16 / 9) ?? 16 / 9;
  const clock = attachmentClock(attachment.duration_ms);
  const frame: CSSProperties = {
    ...frameStyle(props.maxWidth, props.inBubble),
    position: "relative",
    aspectRatio: String(aspect),
  };

  if (source === null) {
    const still = poster ?? attachment.preview_b64 ?? undefined;
    return (
      <LinklessFrame {...props} aspect={aspect} testId="chat-attachment-video">
        {still === undefined ? null : (
          <img
            src={still}
            alt={t(CHAT_I18N_KEYS.attachmentVideoAlt)}
            style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
            data-testid="chat-attachment-video-poster"
          />
        )}
      </LinklessFrame>
    );
  }
  if (playing && !media.failed) {
    // The player fills the tile's own frame. A `<video>` sized in percentages
    // of the bubble adds nothing to its min-content width, and a media bubble
    // is exactly that wide: the frame is what states the size.
    return (
      <div style={frame}>
        <video
          controls
          autoPlay
          playsInline
          preload="auto"
          {...(poster === undefined ? {} : { poster })}
          src={source}
          aria-label={t(CHAT_I18N_KEYS.attachmentVideoAlt)}
          style={{ display: "block", width: "100%", height: "100%" }}
          onPlay={media.want}
          onPause={(event) => {
            media.pause(event.currentTarget);
          }}
          onSeeking={(event) => {
            media.seeking(event.currentTarget);
          }}
          onRateChange={(event) => {
            media.rateChange(event.currentTarget);
          }}
          onLoadedMetadata={(event) => {
            media.loadedMetadata(event.currentTarget);
          }}
          onTimeUpdate={(event) => {
            media.timeUpdate(event.currentTarget);
          }}
          onEnded={media.ended}
          onError={(event) => {
            // Both put the tile back: paused, its play button is the next try.
            if (media.error(event.currentTarget) !== "reloading") setPlaying(false);
          }}
          data-testid="chat-attachment-video-player"
        />
      </div>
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
      {media.failed || clock === null ? null : (
        <span
          className={chatClass.badge}
          style={{ left: CHAT_GEOMETRY.mediaBadgeOffset, top: CHAT_GEOMETRY.mediaBadgeOffset }}
          data-testid="chat-attachment-video-duration"
        >
          {clock}
        </span>
      )}
      {media.failed ? (
        <div
          style={{
            position: "absolute",
            insetInline: spacing[3],
            top: spacing[3],
            padding: `${String(spacing[1])}px ${String(spacing[2])}px`,
            borderRadius: radii.sm,
            background: cssVar("surface-raised"),
            textAlign: "center",
          }}
        >
          <PlayFailed attachment={attachment} />
        </div>
      ) : (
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
            media.want();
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
function Voice(props: { attachment: Attachment; unsent: boolean }): ReactElement {
  const t = useT();
  const { attachment } = props;
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [positionMs, setPositionMs] = useState(0);
  const [decodedMs, setDecodedMs] = useState<number | null>(null);
  const source = attachmentSource(attachment, useApiBase());
  const media = useMediaRecovery(source);
  const measuredMs =
    typeof attachment.duration_ms === "number" && attachment.duration_ms > 0
      ? attachment.duration_ms
      : null;
  const totalMs = measuredMs ?? decodedMs;
  const clock = attachmentClock(measuredMs ?? attachment.duration_ms);
  const strip = attachment.preview_b64;
  const fraction =
    totalMs === null || totalMs <= 0 ? 0 : Math.min(1, Math.max(0, positionMs / totalMs));
  const percent = Math.round(fraction * 100);
  // No URL to play is a FACT about this deployment's CDN: the waveform and
  // the length still draw, and only the playing is refused, with its reason.
  const gate = useActionGate(
    source === null
      ? actionBlocked(attachmentNoticeKey(attachment, false) ?? CHAT_I18N_KEYS.attachmentNoLink)
      : actionAvailable()
  );

  const toggle = useCallback((): void => {
    const element = audio.current;
    if (element === null) return;
    if (element.paused || element.error) {
      media.want();
      // An element that failed plays nothing until it is loaded again.
      if (element.error) {
        media.reload(element);
        return;
      }
      void element.play().catch(() => {
        // Autoplay policy, a decode failure, a source that 404s: not playing.
        setPlaying(false);
      });
    } else {
      element.pause();
    }
  }, [media]);

  const elapsed = attachmentClock(positionMs) ?? "0:00";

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
              ? // Nobody was asked for the length of a clip that is on its way.
                props.unsent
                ? null
                : t(CHAT_I18N_KEYS.attachmentDurationUnmeasured)
              : playing || positionMs > 0
                ? `${elapsed} / ${clock}`
                : clock}
          </Typography.Text>
        </Flex>
      </Flex>
      {source === null ? null : (
        <audio
          ref={audio}
          src={source}
          preload="none"
          onPlay={() => {
            media.want();
            setPlaying(true);
          }}
          onPause={(event) => {
            media.pause(event.currentTarget);
            setPlaying(false);
          }}
          onEnded={() => {
            media.ended();
            setPlaying(false);
            setPositionMs(0);
          }}
          onSeeking={(event) => {
            media.seeking(event.currentTarget);
          }}
          onRateChange={(event) => {
            media.rateChange(event.currentTarget);
          }}
          onError={(event) => {
            if (media.error(event.currentTarget) !== "reloading") setPlaying(false);
          }}
          onTimeUpdate={(event) => {
            if (!media.timeUpdate(event.currentTarget)) return;
            setPositionMs(Math.round(event.currentTarget.currentTime * 1000));
          }}
          onLoadedMetadata={(event) => {
            media.loadedMetadata(event.currentTarget);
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
      {media.failed ? <PlayFailed attachment={attachment} /> : null}
      {props.unsent ? null : <MetaNote attachment={attachment} linked={source !== null} roomForTime />}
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
  unsent: boolean;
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
      style={{
        width: CHAT_GEOMETRY.mapWidth,
        // Never wider than the bubble a narrow phone leaves it.
        maxWidth: typeof props.maxWidth === "number" ? `min(${String(props.maxWidth)}px, 100%)` : props.maxWidth,
        minWidth: 0,
      }}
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
      {/* No address that can be a link: the absence is stated rather than a link
          built out of the opaque key. */}
      {props.unsent ? null : <MetaNote attachment={attachment} linked={href !== null} />}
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
  /**
   * The message is on its way or was refused, so its files have no links yet
   * and their absence is not news. Default false.
   */
  readonly unsent?: boolean;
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
  const unsent = props.unsent === true;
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
            return <Picture key={key} attachment={attachment} maxWidth={maxWidth} inBubble={inBubble} unsent={unsent} />;
          case "video":
            return <Clip key={key} attachment={attachment} maxWidth={maxWidth} inBubble={inBubble} unsent={unsent} />;
          case "audio":
            return <Voice key={key} attachment={attachment} unsent={unsent} />;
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
                unsent={unsent}
                {...(props.meta !== undefined && attachments.length === 1 ? { meta: props.meta } : {})}
              />
            );
        }
      })}
    </Flex>
  );
}
