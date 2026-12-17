/** SHA-256 hex via WebCrypto — user ids are hashed before any provider sees them. */
export async function sha256Hex(input: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error(
      "[stapel analytics] crypto.subtle is unavailable; cannot hash user ids"
    );
  }
  const digest = await subtle.digest(
    "SHA-256",
    new TextEncoder().encode(input)
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * The pseudonymous user hash: SHA-256 hex of `salt + userId` (UTF-8, plain
 * concatenation), byte for byte the backend's `hash_user_id` with the same
 * `USER_HASH_SALT`. With `salt` `""` it is the hash of the bare id.
 */
export function userHashOf(userId: string, salt: string): Promise<string> {
  return sha256Hex(salt + userId);
}
