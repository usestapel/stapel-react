/**
 * The pair's error map (frontend-standard §4 checklist #7, frontend-core §2.5):
 * the generated `code → { status, params, remediation, en }` catalog plus a
 * tiny `explain()` lookup. Backs the manifest `errors` block and gives hosts a
 * mechanical UX branch beside `t(code, params)`. The map itself is generated
 * from the backend registry (`pnpm gen:errors`); this file only adds the
 * lookup helper and re-exports the public surface.
 */
import { CHAT_ERRORS } from "./generated/errors.gen.js";
import type { Remediation } from "./generated/errors.gen.js";

export {
  CHAT_ERRORS,
  CHAT_ERROR_CODES,
  chatErrorBundleEn,
} from "./generated/errors.gen.js";
export type {
  ChatErrorCode,
  ChatErrorSpec,
  Remediation,
} from "./generated/errors.gen.js";

/**
 * Resolve a backend error code to its remediation hint, or `undefined` for a
 * code this module doesn't know (e.g. a cross-cutting `stapel.http.*`
 * fallback). Zero guessing at runtime — a static lookup over the generated map.
 */
export function explainChatError(code: string): Remediation | undefined {
  return (CHAT_ERRORS as Record<string, { remediation: Remediation }>)[code]
    ?.remediation;
}

/** Socket refusals that have a REST twin, so a person can be told in words. */
const SOCKET_REFUSAL_KEYS: ReadonlyMap<string, string> = new Map([
  ["send_refused", "error.403.chat_send_refused"],
  ["workspace_boundary", "error.403.chat_workspace_boundary"],
  ["kind_disabled", "error.403.chat_kind_disabled"],
  // Its REST twin's sentence spends `{index}`, which the frame does not carry.
  ["attachment_not_owned", "chat.message.file_refused"],
  // "Messaging is temporarily unavailable": send, edit and delete alike.
  ["unavailable", "error.503.chat_workspaces_unavailable"],
]);

/**
 * The i18n key for an `error{code}` frame a socket write was refused with, or
 * `undefined` for a code with no sentence of its own. For hosts that write
 * over the socket (`createChatSocketWrites`); REST refusals carry their key.
 */
export function chatSocketRefusalKey(code: string): string | undefined {
  return SOCKET_REFUSAL_KEYS.get(code);
}
