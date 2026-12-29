/** A microphone and an engine that stand where the browser's do. */
import { act, screen, waitFor } from "@testing-library/react";
import { expect, vi } from "vitest";

type Listener = ((event: unknown) => void) | null;

export interface Microphone {
  /** Every track handed out, and whether it has been released. */
  readonly tracks: { stopped: boolean }[];
  restore(): void;
}

export function installMicrophone(): Microphone {
  const tracks: { stopped: boolean }[] = [];
  class Recorder {
    static isTypeSupported(type: string): boolean {
      return type === "audio/webm;codecs=opus";
    }
    state: "inactive" | "recording" = "inactive";
    ondataavailable: Listener = null;
    onstop: Listener = null;
    onerror: Listener = null;
    readonly mimeType = "audio/webm;codecs=opus";
    start(): void {
      this.state = "recording";
    }
    // As a browser does it: the data and `stop` come after the call returned.
    stop(): void {
      this.state = "inactive";
      queueMicrotask(() => {
        this.ondataavailable?.({ data: new Blob(["opus"], { type: this.mimeType }) });
        this.onstop?.({});
      });
    }
  }
  Object.defineProperty(globalThis.navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: () => {
        const track = { stopped: false, stop: () => { track.stopped = true; } };
        tracks.push(track);
        return Promise.resolve({ getTracks: () => [track] });
      },
    },
  });
  (globalThis as { MediaRecorder?: unknown }).MediaRecorder = Recorder;
  vi.useFakeTimers({ toFake: ["Date"] });
  return {
    tracks,
    restore() {
      vi.useRealTimers();
      Reflect.deleteProperty(globalThis.navigator, "mediaDevices");
      Reflect.deleteProperty(globalThis as { MediaRecorder?: unknown }, "MediaRecorder");
    },
  };
}

/** Press the mic with a mouse and wait until the take is running. */
export async function startTake(): Promise<void> {
  const mic = await screen.findByTestId("chat-voice-mic");
  await act(async () => { mic.click(); });
  await waitFor(() => {
    vi.setSystemTime(Date.now() + 10);
    expect(screen.getByTestId("chat-voice-timer").textContent).not.toBe("0:00.00");
  });
  vi.setSystemTime(Date.now() + 400);
}

/** The second press: the take is sent. */
export async function sendTake(): Promise<void> {
  await act(async () => { screen.getByTestId("chat-voice-mic").click(); });
}
