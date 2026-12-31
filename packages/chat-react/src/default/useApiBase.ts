import { useContext } from "react";
import { ChatRuntimeContext } from "../model/context.js";

/**
 * The chat API base, when a runtime is mounted: a file address the server
 * wrote as a path is resolved against it. A skin rendered outside
 * `<ChatProvider>` (a catalogue frame) resolves against the page instead.
 */
export function useApiBase(): string | null {
  return useContext(ChatRuntimeContext)?.client.baseUrl ?? null;
}
