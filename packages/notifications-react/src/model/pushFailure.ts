/** Why push cannot be turned on, when the reason is not an API error.
 * `needs_install`: iOS Safari in a tab — web push there needs the app added
 * to the home screen first (the install instructions were shown). */
export type PushBlockedReason = "denied" | "unsupported" | "token_unavailable" | "needs_install";

/** `DOMException: NotAllowedError` is what a refused permission prompt throws
 * in every browser that implements the Push API; `@stapel/pwa`'s
 * `pushFlowError` throws the same names for its flow's endings
 * (`PushNeedsInstallError` on iOS Safari in a tab, `AbortError` when the
 * person closed our rationale — not a refusal, so no sentence at all).
 * Anything else is a token we could not obtain for some other reason, and it
 * gets its own sentence. */
export function classifyPushFailure(thrown: unknown): PushBlockedReason | null {
  const name =
    typeof thrown === "object" && thrown !== null && "name" in thrown
      ? (thrown as { name?: unknown }).name
      : undefined;
  if (name === "NotAllowedError") return "denied";
  if (name === "PushNeedsInstallError") return "needs_install";
  if (name === "NotSupportedError") return "unsupported";
  if (name === "AbortError") return null;
  return "token_unavailable";
}
