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
 * The pseudonymous user hash: SHA-256 hex of `<salt>\n<userId>`, or of the
 * bare id when `salt` is `""` (the unsalted hash of releases before 0.4).
 */
export function userHashOf(userId: string, salt: string): Promise<string> {
  return sha256Hex(salt === "" ? userId : `${salt}\n${userId}`);
}
