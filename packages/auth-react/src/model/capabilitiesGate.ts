import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { StapelApiError } from "@stapel/core";
import type { Capabilities } from "../api/types.js";
import { retryCapabilities } from "./capabilities.js";
import { useAuthRuntime } from "./context.js";
import { useCapabilities } from "./queries.js";

/** What a form that needs the capabilities may draw. */
export type CapabilitiesGate =
  /** No answer yet: a placeholder of the form's height, no field and no method. */
  | { readonly state: "loading" }
  /** The read failed and is repeated by itself: a message, and `retry` at once. */
  | { readonly state: "failed"; readonly error: StapelApiError; retry(): Promise<void> }
  /** The server's answer. A later read that fails or runs changes nothing. */
  | { readonly state: "ready"; readonly document: Capabilities };

/**
 * What to draw before, instead of and once the server has said what it offers.
 * `failed` stays during a repeat, so that its button keeps the focus.
 */
export function useCapabilitiesGate(): CapabilitiesGate {
  const runtime = useAuthRuntime();
  const queryClient = useQueryClient();
  const { data, error } = useCapabilities();
  // An answer is kept when the host clears its cache under the form.
  const answer = useRef(data);
  if (data !== undefined) answer.current = data;
  // A failure from before this mount is repeated at once: not said yet.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const failure = useRef<StapelApiError | null>(null);
  if (mounted && error !== null) failure.current = error;

  if (answer.current !== undefined) return { state: "ready", document: answer.current };
  if (failure.current === null) return { state: "loading" };
  return {
    state: "failed",
    error: failure.current,
    retry: () => retryCapabilities(queryClient, runtime),
  };
}
