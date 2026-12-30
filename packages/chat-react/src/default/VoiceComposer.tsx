/**
 * THE VOICE GESTURES on the composer's mic.
 *
 * Touch / pen: pointer-down starts recording at once, release sends. Sliding
 * 96 toward the start edge cancels (sticky); sliding 80 up locks. While held
 * the mic is a solid accent disc at 2x, shrinking toward 1.5x as the finger
 * nears the cancel distance; it follows the finger and springs back. Locked,
 * the bar shows a Cancel control and the docked mic sends.
 *
 * Mouse: a click starts a LOCKED recording; a second click on the mic sends.
 * Keyboard: Space / Enter on the mic toggles a locked recording the same way,
 * Escape cancels.
 *
 * A take shorter than 300 ms is dropped. Hitting the length limit or leaving
 * the page mid-take yields a draft (play / delete / send), never an auto-send.
 * A sent take is a message from the release: the outbox uploads it as `audio`
 * and posts it — no second press.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  ReactElement,
  ReactNode,
} from "react";
import { Typography } from "antd";
import { useActionGate, useT } from "@stapel/core";
import type { ActionAvailability } from "@stapel/core";
import { CDN_I18N_KEYS, useMediaRecorder, voiceFileName } from "@stapel/cdn-react";
import type { RecordedClip, RecorderFailure } from "@stapel/cdn-react";
import type { MessageComposerBag } from "../headless/MessageComposer.js";
import type { AttachmentDraftBag } from "../headless/useAttachmentDraft.js";
import { CHAT_I18N_KEYS } from "../i18n/keys.js";
import { CHAT_GEOMETRY, VOICE_GESTURE, chatClass } from "./chatSkin.js";
import {
  ChevronStartIcon,
  DeleteIcon,
  LockIcon,
  MicIcon,
  PauseIcon,
  PlayIcon,
  SendIcon,
} from "./icons.js";

/** What the gesture is doing right now. */
export type VoiceMode = "idle" | "held" | "locked" | "draft";

const FAILURE_KEY: Readonly<Record<RecorderFailure, string>> = {
  insecure_context: CDN_I18N_KEYS.voiceFailedInsecureContext,
  unsupported: CDN_I18N_KEYS.voiceFailedUnsupported,
  no_codec: CDN_I18N_KEYS.voiceFailedNoCodec,
  denied: CDN_I18N_KEYS.voiceFailedDenied,
  no_device: CDN_I18N_KEYS.voiceFailedNoDevice,
  failed: CDN_I18N_KEYS.voiceFailedFailed,
};

/** `m:ss.cs` — minutes, seconds and hundredths. */
export function recordingClock(ms: number): string {
  const safe = Math.max(0, Math.floor(ms));
  const minutes = Math.floor(safe / 60_000);
  const seconds = Math.floor((safe % 60_000) / 1000);
  const hundredths = Math.floor((safe % 1000) / 10);
  const two = (value: number): string => (value < 10 ? `0${String(value)}` : String(value));
  return `${String(minutes)}:${two(seconds)}.${two(hundredths)}`;
}

export interface UseVoiceComposerOptions {
  readonly draft: AttachmentDraftBag;
  /** Post the composer's message (the staged take is all it carries). */
  readonly send: () => void;
  /**
   * `MessageComposerBag.sendFiles`: a sent take is a message of its own from
   * the release. Absent, or when it answers `false`, the take is staged on the
   * draft and `send` is called once it is stored.
   */
  readonly sendFiles?: MessageComposerBag["sendFiles"];
  /** Length limit; reaching it yields a draft. */
  readonly maxMs: number;
  /** Whether a take may start now, and why not (the draft is full). */
  readonly availability: ActionAvailability;
}

export interface VoiceComposerBag {
  readonly mode: VoiceMode;
  /** The mic control, for the composer's mic slot. */
  readonly mic: ReactNode;
  /** Replaces the pill while recording or holding a draft; null otherwise. */
  readonly bar: ReactNode;
  /** A line above the row (a failure, the gesture hint); null when none. */
  readonly hint: ReactNode;
}

function clipFile(clip: RecordedClip): File {
  return new File([clip.blob], voiceFileName(clip), {
    ...(clip.mimeType !== "" ? { type: clip.mimeType } : {}),
  });
}

/** The gesture machine over `@stapel/cdn-react`'s recorder. */
export function useVoiceComposer(options: UseVoiceComposerOptions): VoiceComposerBag {
  const t = useT();
  const recorder = useMediaRecorder({ maxMs: options.maxMs, tickMs: 30 });
  const gate = useActionGate(options.availability);
  const blocked = gate.disabled;
  const [mode, setMode] = useState<VoiceMode>("idle");
  const [drag, setDrag] = useState({ dx: 0, dy: 0 });
  const [cancelled, setCancelled] = useState(false);
  const [hintOn, setHintOn] = useState(false);
  const [armed, setArmed] = useState(false);
  const [draftClip, setDraftClip] = useState<RecordedClip | null>(null);
  const origin = useRef<{ x: number; y: number; id: number } | null>(null);
  const startedAt = useRef(0);
  const releasedEarly = useRef(false);
  const stopping = useRef(false);
  const { draft, send, sendFiles } = options;

  // A sent take is posted the moment its upload settles.
  useEffect(() => {
    if (!armed) return;
    if (!draft.hasAttachments) {
      setArmed(false);
      return;
    }
    if (draft.settled.available) {
      setArmed(false);
      send();
    }
  }, [armed, draft.hasAttachments, draft.settled.available, send]);

  const reset = useCallback((): void => {
    origin.current = null;
    setDrag({ dx: 0, dy: 0 });
    setCancelled(false);
    setMode("idle");
  }, []);

  const deliver = useCallback(
    (clip: RecordedClip): void => {
      const file = clipFile(clip);
      if (sendFiles?.([file], { type: "audio" }) === true) return;
      draft.add([file], { type: "audio" });
      setArmed(true);
    },
    [draft, sendFiles]
  );

  const finish = useCallback(
    async (outcome: "send" | "cancel" | "draft"): Promise<void> => {
      if (outcome === "cancel") {
        recorder.cancel();
        reset();
        return;
      }
      const short = Date.now() - startedAt.current < VOICE_GESTURE.minDurationMs;
      if (short && outcome === "send") {
        recorder.cancel();
        reset();
        setHintOn(true);
        return;
      }
      stopping.current = true;
      const clip = await recorder.stop();
      stopping.current = false;
      recorder.reset();
      if (clip === null) {
        reset();
        return;
      }
      if (outcome === "draft") {
        setDraftClip(clip);
        origin.current = null;
        setDrag({ dx: 0, dy: 0 });
        setMode("draft");
        return;
      }
      reset();
      deliver(clip);
    },
    [deliver, recorder, reset]
  );

  // Recording began: stamp the start; a release that came first drops it.
  const recorderState = recorder.state;
  const { cancel: cancelRecorder } = recorder;
  useEffect(() => {
    if (recorderState !== "recording") return;
    startedAt.current = Date.now();
    if (releasedEarly.current) {
      releasedEarly.current = false;
      cancelRecorder();
      reset();
    }
  }, [recorderState, cancelRecorder, reset]);

  // The limit (or anything else) stopped the take without us: a draft.
  useEffect(() => {
    if (recorder.state === "ready" && recorder.clip !== null && !stopping.current) {
      setDraftClip(recorder.clip);
      recorder.reset();
      origin.current = null;
      setDrag({ dx: 0, dy: 0 });
      setMode("draft");
    }
    if (recorder.state === "failed" && mode !== "idle" && mode !== "draft") reset();
  }, [recorder, recorder.state, recorder.clip, mode, reset]);

  // Leaving the page mid-take keeps what was said as a draft.
  useEffect(() => {
    if (mode !== "held" && mode !== "locked") return;
    const onHidden = (): void => {
      if (document.visibilityState === "hidden") void finish("draft");
    };
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
    };
  }, [mode, finish]);

  const begin = (next: "held" | "locked"): void => {
    releasedEarly.current = false;
    setHintOn(false);
    setMode(next);
    startedAt.current = Date.now();
    void recorder.start();
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    if (blocked || event.pointerType === "mouse") return;
    if (mode === "locked") return;
    if (mode !== "idle") return;
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // A synthetic pointer has nothing to capture; the gesture still works.
    }
    origin.current = { x: event.clientX, y: event.clientY, id: event.pointerId };
    setDrag({ dx: 0, dy: 0 });
    setCancelled(false);
    begin("held");
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    const start = origin.current;
    if (mode !== "held" || start === null || start.id !== event.pointerId) return;
    const dx = Math.min(0, event.clientX - start.x);
    const dy = Math.min(0, event.clientY - start.y);
    setDrag({ dx, dy });
    if (-dx >= VOICE_GESTURE.cancelDistance) {
      setCancelled(true);
      void finish("cancel");
      return;
    }
    if (-dy >= VOICE_GESTURE.lockDistance) {
      origin.current = null;
      setDrag({ dx: 0, dy: 0 });
      setMode("locked");
    }
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    const start = origin.current;
    if (mode !== "held" || start === null || start.id !== event.pointerId) return;
    origin.current = null;
    if (cancelled) return;
    if (recorder.state === "requesting" || recorder.state === "idle") {
      releasedEarly.current = true;
      reset();
      setHintOn(true);
      return;
    }
    void finish("send");
  };

  const toggleLocked = (): void => {
    if (blocked && mode === "idle") return;
    if (mode === "idle") {
      begin("locked");
      return;
    }
    if (mode === "locked") {
      void finish("send");
      return;
    }
    if (mode === "draft" && draftClip !== null) {
      deliver(draftClip);
      setDraftClip(null);
      reset();
    }
  };

  const onClick = (event: React.MouseEvent<HTMLButtonElement>): void => {
    // Touch and pen run the hold gesture; a click from them is its tail.
    const native = event.nativeEvent as PointerEvent;
    if (native.pointerType !== undefined && native.pointerType !== "mouse" && native.pointerType !== "") {
      return;
    }
    toggleLocked();
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>): void => {
    if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      toggleLocked();
      return;
    }
    if (event.key === "Escape" && (mode === "locked" || mode === "held")) {
      event.preventDefault();
      void finish("cancel");
    }
  };

  const progress = Math.min(1, -drag.dx / VOICE_GESTURE.cancelDistance);
  const scale =
    mode === "held"
      ? VOICE_GESTURE.heldScale - (VOICE_GESTURE.heldScale - VOICE_GESTURE.heldScaleAtCancel) * progress
      : 1;
  // How far the held disc reaches into the bar: its grown radius past the
  // slot, plus the slide; the hint lane ends that far plus some air before it.
  const discReach =
    mode === "held"
      ? Math.max(
          0,
          (CHAT_GEOMETRY.disc * scale) / 2 -
            CHAT_GEOMETRY.disc / 2 -
            CHAT_GEOMETRY.composerGap -
            Math.min(0, drag.dx) / 2
        ) + CHAT_GEOMETRY.hintClearance
      : null;
  const active = mode === "held" || mode === "locked";
  const sending = mode === "locked" || mode === "draft";
  const label = t(
    sending
      ? CHAT_I18N_KEYS.composerVoiceSend
      : CHAT_I18N_KEYS.composerRecord
  );

  const mic = (
    <span style={{ position: "relative", display: "inline-flex" }}>
      {mode === "held" ? (
        <span
          className={chatClass.lock}
          style={{ transform: `translateY(${String(Math.max(-24, drag.dy / 3))}px)` }}
          data-testid="chat-voice-lock"
          aria-hidden="true"
        >
          <LockIcon />
        </span>
      ) : null}
      <button
        type="button"
        className={`${chatClass.disc} ${chatClass.mic} ${chatClass.focusable}${active || sending ? ` ${chatClass.micHeld}` : ""}`}
        style={
          mode === "held"
            ? {
                transform: `translate(${String(drag.dx / 2)}px, ${String(drag.dy / 2)}px) scale(${String(scale)})`,
                transition: "none",
              }
            : undefined
        }
        disabled={gate.disabled && mode === "idle"}
        aria-label={label}
        aria-pressed={active}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          if (mode === "held") void finish("draft");
        }}
        onClick={onClick}
        onKeyDown={onKeyDown}
        onContextMenu={(event) => {
          event.preventDefault();
        }}
        data-testid="chat-voice-mic"
        data-mode={mode}
        data-analytics="none"
        data-analytics-reason="business action — host app wraps with its own tracked()"
      >
        {active || sending ? <SendIcon /> : <MicIcon />}
      </button>
    </span>
  );

  const bar = (() => {
    if (mode === "held" || mode === "locked") {
      return (
        <div
          className={chatClass.recordBar}
          role="status"
          aria-label={t(mode === "locked" ? CHAT_I18N_KEYS.composerVoiceLocked : CHAT_I18N_KEYS.composerVoiceTimer)}
          data-testid="chat-voice-bar"
          data-mode={mode}
          style={
            discReach === null
              ? undefined
              : { paddingInlineEnd: Math.max(CHAT_GEOMETRY.recordBarPadding, discReach) }
          }
        >
          <span className={chatClass.recordDot} aria-hidden="true" />
          <span data-testid="chat-voice-timer">{recordingClock(recorder.elapsedMs)}</span>
          {mode === "held" ? (
            <span
              className={chatClass.recordHint}
              data-testid="chat-voice-slide"
              data-sliding={String(drag.dx < 0)}
            >
              {/* The words slide inside a clipped lane, never over the timer. */}
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  transform: `translateX(${String(drag.dx / 2)}px)`,
                  opacity: String(1 - progress * 0.8),
                }}
              >
                <span style={{ display: "inline-flex", width: CHAT_GEOMETRY.ticks, height: CHAT_GEOMETRY.ticks }}>
                  <ChevronStartIcon />
                </span>
                {t(CHAT_I18N_KEYS.composerSlideCancel)}
              </span>
            </span>
          ) : (
            <span className={chatClass.recordHint}>
              <button
                type="button"
                className={`${chatClass.menuItem} ${chatClass.focusable}`}
                style={{ width: "auto", minHeight: 0, color: "var(--stapel-brand)" }}
                onClick={() => {
                  void finish("cancel");
                }}
                data-testid="chat-voice-cancel"
                data-analytics="none"
                data-analytics-reason="business action — host app wraps with its own tracked()"
              >
                {t(CHAT_I18N_KEYS.composerVoiceCancel)}
              </button>
            </span>
          )}
        </div>
      );
    }
    if (mode === "draft" && draftClip !== null) {
      return (
        <VoiceDraftBar
          clip={draftClip}
          onDelete={() => {
            setDraftClip(null);
            reset();
          }}
        />
      );
    }
    return null;
  })();

  const failure = recorder.failure;
  const hint =
    failure !== null && mode === "idle" ? (
      <Typography.Text type="danger" data-testid="chat-voice-failed">
        {t(FAILURE_KEY[failure])}
      </Typography.Text>
    ) : hintOn ? (
      <Typography.Text type="secondary" data-testid="chat-voice-hint">
        {t(CHAT_I18N_KEYS.composerVoiceHint)}
      </Typography.Text>
    ) : null;

  return { mode, mic, bar, hint };
}

/** A take kept as a draft: listen, delete, or send with the mic. */
function VoiceDraftBar(props: { readonly clip: RecordedClip; readonly onDelete: () => void }): ReactElement {
  const t = useT();
  const audio = useRef<HTMLAudioElement | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (typeof URL.createObjectURL !== "function") return;
    const next = URL.createObjectURL(props.clip.blob);
    setUrl(next);
    return () => {
      URL.revokeObjectURL(next);
    };
  }, [props.clip.blob]);
  return (
    <div className={chatClass.recordBar} data-testid="chat-voice-draft" aria-label={t(CHAT_I18N_KEYS.composerVoiceDraft)} role="group">
      <button
        type="button"
        className={`${chatClass.playDisc} ${chatClass.focusable}`}
        style={{ width: CHAT_GEOMETRY.sendDisc - 4, height: CHAT_GEOMETRY.sendDisc - 4 }}
        aria-label={t(playing ? CHAT_I18N_KEYS.attachmentPause : CHAT_I18N_KEYS.attachmentPlay)}
        aria-pressed={playing}
        onClick={() => {
          const element = audio.current;
          if (element === null) return;
          if (element.paused) void element.play().catch(() => setPlaying(false));
          else element.pause();
        }}
        data-testid="chat-voice-draft-play"
        data-analytics="none"
        data-analytics-reason="previewing the draft is not a business action"
      >
        {playing ? <PauseIcon /> : <PlayIcon />}
      </button>
      <span style={{ flex: 1 }}>{recordingClock(props.clip.durationMs)}</span>
      <button
        type="button"
        className={`${chatClass.menuItem} ${chatClass.focusable}`}
        style={{ width: CHAT_GEOMETRY.stripClose, minHeight: CHAT_GEOMETRY.stripClose, padding: 0, justifyContent: "center", color: "var(--stapel-error)" }}
        aria-label={t(CHAT_I18N_KEYS.composerVoiceDelete)}
        onClick={props.onDelete}
        data-testid="chat-voice-draft-delete"
        data-analytics="none"
        data-analytics-reason="business action — host app wraps with its own tracked()"
      >
        <DeleteIcon />
      </button>
      {url === null ? null : (
        <audio
          ref={audio}
          src={url}
          preload="metadata"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
        />
      )}
    </div>
  );
}
