import type { AuthTokens } from "../api/types.js";
import { base64UrlToArrayBuffer } from "../webauthn.js";

/**
 * Whether the access token says that the pair was issued to `userId`. A
 * consistency check, not authentication: the signature is not looked at. A token
 * that cannot be read says nothing, so the answer is `false`.
 */
export function pairBelongsTo(tokens: AuthTokens, userId: string): boolean {
  try {
    const payload = base64UrlToArrayBuffer(tokens.access.split(".")[1] as string);
    const { user_id: owner } = JSON.parse(new TextDecoder().decode(payload)) as { user_id?: unknown };
    return owner != null && String(owner) === String(userId);
  } catch {
    return false;
  }
}
