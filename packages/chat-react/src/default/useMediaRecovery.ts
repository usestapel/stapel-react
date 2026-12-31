/**
 * ONE RELOAD for a player whose file stopped loading.
 *
 * A file address can stop working (an expired signed link) and the permanent
 * `href` behind it answers with a fresh one, so the same address is asked
 * again, once, from the same second and at the same speed. The media element
 * cannot say which failure it met (code 4 is both a refused request and a
 * format it cannot read), so every failure but an abort gets that one try: a
 * stale link then plays, anything else fails again and is said in words.
 *
 * The try is given back once playback has moved a second past the failure (or
 * reached the end), so a file that breaks at one spot cannot loop; a new
 * address starts over. A person who paused is not reloaded until they press
 * play, and a local file (`blob:`, `data:`) is never reloaded.
 */
import { useRef, useState } from "react";

const LOCAL = /^(blob|data):/i;
/** `MediaError.MEDIA_ERR_ABORTED`: the fetch was stopped on purpose. */
const ABORTED = 1;

function fresh(source: string | null) {
  return { source, at: 0, failedAt: 0, rate: 1, wants: false, tried: false, resume: false };
}

export interface MediaRecovery {
  /** The current address failed for good. */
  readonly failed: boolean;
  /** A person asked for playback. */
  want(): void;
  /** Ask the same address again and continue from where it stopped. */
  reload(element: HTMLMediaElement): void;
  /**
   * `"reloading"`: already asked again. `"waiting"`: paused, the next press of
   * play asks. `"failed"`: nothing more to try.
   */
  error(element: HTMLMediaElement): "reloading" | "waiting" | "failed" | "ignored";
  pause(element: HTMLMediaElement): void;
  seeking(element: HTMLMediaElement): void;
  rateChange(element: HTMLMediaElement): void;
  loadedMetadata(element: HTMLMediaElement): void;
  /** False while a reload has not yet returned to its second. */
  timeUpdate(element: HTMLMediaElement): boolean;
  ended(): void;
}

export function useMediaRecovery(source: string | null): MediaRecovery {
  const ref = useRef(fresh(source));
  const [failedSource, setFailedSource] = useState<string | null>(null);

  const state = (): ReturnType<typeof fresh> => {
    if (ref.current.source !== source) ref.current = fresh(source);
    return ref.current;
  };
  const reload = (element: HTMLMediaElement): void => {
    const now = state();
    setFailedSource(null);
    now.resume = true;
    element.load();
    element.playbackRate = now.rate;
    // A refused play() leaves the player paused at the right second.
    void element.play().catch(() => undefined);
  };
  /** A position the element reports about the file, not about a reload of it. */
  const settled = (element: HTMLMediaElement): boolean => !state().resume && !element.error;

  return {
    failed: source !== null && failedSource === source,
    want: () => {
      state().wants = true;
    },
    reload,
    error: (element) => {
      const now = state();
      if (element.error?.code === ABORTED) return "ignored";
      if (element.currentTime > 0) now.at = element.currentTime;
      if (now.tried || LOCAL.test(source ?? "")) {
        setFailedSource(source);
        return "failed";
      }
      now.tried = true;
      now.failedAt = now.at;
      now.resume = true;
      if (!now.wants) return "waiting";
      reload(element);
      return "reloading";
    },
    pause: (element) => {
      // Not the pause that `load()` or a failure brings.
      if (!element.error && element.paused) state().wants = false;
    },
    seeking: (element) => {
      if (settled(element)) state().at = element.currentTime;
    },
    rateChange: (element) => {
      if (settled(element)) state().rate = element.playbackRate;
    },
    loadedMetadata: (element) => {
      const now = state();
      if (!now.resume) return;
      now.resume = false;
      if (now.at > 0) element.currentTime = now.at;
      element.playbackRate = now.rate;
    },
    timeUpdate: (element) => {
      if (!settled(element)) return false;
      const now = state();
      now.at = element.currentTime;
      if (!element.paused && now.at > now.failedAt + 1) now.tried = false;
      return true;
    },
    ended: () => {
      const now = state();
      now.tried = false;
      now.at = 0;
    },
  };
}
