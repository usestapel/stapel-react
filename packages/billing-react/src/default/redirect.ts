/** The default redirect of checkout and the customer portal. */
export function assignLocation(url: string): void {
  globalThis.location.assign(url);
}
