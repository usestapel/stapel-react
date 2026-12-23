/**
 * Whether the browser is refusing to play a room's remote audio, and the call
 * that lifts it. A page that has had no gesture — one that rejoined a call
 * after a reload — may connect and stay silent until a tap.
 */
import { useCallback, useEffect, useState } from "react";

/** The sliver of `livekit-client`'s `Room` this needs; structural, so the
 * headless entry imports no SDK. */
export interface AudioPlaybackRoom {
  readonly canPlaybackAudio?: boolean;
  startAudio?: () => Promise<unknown>;
  on?: (event: string, handler: (...args: unknown[]) => void) => unknown;
  off?: (event: string, handler: (...args: unknown[]) => void) => unknown;
}

export interface AudioPlayback {
  /** The browser is blocking the remote audio. */
  readonly blocked: boolean;
  /** Start playback. Call it from a click or a tap. */
  readonly start: () => Promise<void>;
}

/** `RoomEvent.AudioPlaybackStatusChanged` of the SDK. */
const AUDIO_PLAYBACK_EVENT = "audioPlaybackChanged";

export function useAudioPlayback(
  room: AudioPlaybackRoom | null | undefined
): AudioPlayback {
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    const read = (): void => {
      setBlocked(room?.canPlaybackAudio === false);
    };
    read();
    room?.on?.(AUDIO_PLAYBACK_EVENT, read);
    return () => {
      room?.off?.(AUDIO_PLAYBACK_EVENT, read);
    };
  }, [room]);

  const start = useCallback(async (): Promise<void> => {
    try {
      await room?.startAudio?.();
    } catch {
      /* still refused: `blocked` stays true and the tap can be repeated */
    }
    setBlocked(room?.canPlaybackAudio === false);
  }, [room]);

  return { blocked, start };
}
