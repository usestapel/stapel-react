/** Sent with every request that changes something. */
export const MUTATING_HEADERS: Readonly<Record<string, string>> = {
  "X-Requested-With": "XMLHttpRequest",
};
